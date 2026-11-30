import { defineConfig, type Plugin } from 'vite';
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
export default defineConfig({ base: './', server: { host: true, port: 5173 }, build: { target: 'es2020', chunkSizeWarningLimit: 1200 }, plugins: [rankedDev()] });
