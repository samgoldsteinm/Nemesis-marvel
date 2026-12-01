// Bump the version (= commit count) before committing: node tools/version.cjs
// Writes version.json with the count the next commit will have (git's count + 1). vite.config.ts shows it in Settings.
const { execSync } = require('child_process');
const fs = require('fs'), path = require('path');
const n = Number(execSync('git rev-list --count HEAD').toString().trim()) + 1;
fs.writeFileSync(path.join(__dirname, '..', 'version.json'), JSON.stringify({ commits: n }) + '\n');
console.log('version', n);
