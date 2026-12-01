import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
// Version shown in Settings = the number of commits. `version.json` holds it (tools/version.cjs bumps it before each
// commit), because a deploy may build from a shallow clone where git can't count; a full local clone uses git's count
// when that is higher. The commit hash comes from Vercel's VERCEL_GIT_COMMIT_SHA, or git.
const sh = (c: string) => { try { return execSync(c, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
const fileCount = Number(JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf-8')).commits) || 0;
const gitCount = sh('git rev-parse --is-shallow-repository') === 'false' ? Number(sh('git rev-list --count HEAD')) || 0 : 0;
const VERSION = String(Math.max(fileCount, gitCount));
const BUILD = (process.env.VERCEL_GIT_COMMIT_SHA ?? '').slice(0, 7) || sh('git rev-parse --short HEAD') || 'dev';
// Dev only: /api/ranked answered from memory with the same rules as the deployed function (api/ranked.js).
function rankedDev(): Plugin {
  return {
    name: 'ranked-dev',
    configureServer(server) {
      let core: any = null, store: any = null;
      server.middlewares.use('/api/ranked', async (req, res) => {
        core ??= await server.ssrLoadModule('/api/_rankcore.js');
        store ??= core.memoryStore();
        const send = (code: number, j: unknown) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(j)); };
        const u = new URL(req.url ?? '', 'http://x');
        if (req.method === 'POST') {
          let b = ''; req.on('data', (c) => { b += c; });
          req.on('end', async () => { try { const r = await core.report(store, JSON.parse(b || '{}')); send(r.code ?? 200, r); } catch { send(400, { error: 'bad json' }); } });
          return;
        }
        const r = u.searchParams.get('top') ? await core.top(store) : await core.lookup(store, u.searchParams.get('id') ?? '');
        send(r.code ?? 200, r);
      });
    },
  };
}
export default defineConfig({ define: { __APP_VERSION__: JSON.stringify(VERSION), __APP_BUILD__: JSON.stringify(BUILD) }, base: './', server: { host: true, port: 5173 }, build: { target: 'es2020', chunkSizeWarningLimit: 1200 }, plugins: [rankedDev()] });
