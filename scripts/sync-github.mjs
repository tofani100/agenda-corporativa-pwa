import { execSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

const msg = process.argv[2] || 'feat(V-10): Agenda Corporativa Pernambucanas PWA completa (DEV e PROD + Cloud Run Gemini)';

execSync('git add -A', { cwd: root, stdio: 'inherit' });
try {
  execSync(`git commit -m "${msg.replace(/"/g, "'")}"`, { cwd: root, stdio: 'inherit' });
} catch {
  console.log('Nada novo para commitar.');
}

const cred = spawnSync('git', ['credential', 'fill'], {
  input: 'protocol=https\nhost=github.com\n\n',
  encoding: 'utf8',
});

const lines = Object.fromEntries(
  (cred.stdout || '')
    .split(/\r?\n/)
    .filter((l) => l.includes('='))
    .map((l) => {
      const idx = l.indexOf('=');
      return [l.slice(0, idx), l.slice(idx + 1)];
    })
);

if (!lines.password) {
  console.log('Credencial GitHub não encontrada no wincred; repositório local commitado na branch dev.');
  process.exit(0);
}

const res = await fetch('https://api.github.com/user/repos', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${lines.password}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'antigravity-agent',
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    name: 'agenda-corporativa-pwa',
    description: 'Agenda Corporativa de Gestão de Tarefas (PWA) — Operação Pernambucanas',
    private: false,
  }),
});

const j = await res.json();
console.log('GitHub repo status:', res.status, j.html_url || j.message || '');

try {
  execSync('git remote remove origin', { cwd: root, stdio: 'ignore' });
} catch {
  // ignore
}

execSync('git remote add origin https://github.com/tofani100/agenda-corporativa-pwa.git', {
  cwd: root,
  stdio: 'inherit',
});
execSync('git push -u origin dev', { cwd: root, stdio: 'inherit' });
console.log('✅ Sincronizado no GitHub: https://github.com/tofani100/agenda-corporativa-pwa (branch dev)');
