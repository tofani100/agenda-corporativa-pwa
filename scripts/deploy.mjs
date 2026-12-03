import path from 'node:path';
import { execSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const frontendDir = path.join(projectRoot, 'frontend');

const args = process.argv.slice(2);
const envTarget = args[0] === 'prod' ? 'prod' : 'dev';
const hasExpressApproval = args.includes('--express-user-approval');

if (envTarget === 'prod' && !hasExpressApproval) {
  console.error('\n================================================================');
  console.error('[BLOQUEIO DE SEGURANÇA] Deploy para PRODUÇÃO cancelado!');
  console.error('Regra obrigatória: Toda alteração deve ocorrer primeiro em DEV.');
  console.error('A promoção para PRODUÇÃO exige solicitação expressa do usuário.');
  console.error('Comando autorizado: npm run deploy:prod -- --express-user-approval');
  console.error('================================================================\n');
  process.exit(1);
}

const projectId = envTarget === 'prod' ? 'agenda-pernam-prod' : 'agenda-pernam-dev';

console.log(`\n=== 1. Gerando Build PWA Vite para o ambiente: ${envTarget.toUpperCase()} (${projectId}) ===`);
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const buildCmd = envTarget === 'prod' ? `${npmBin} run build:prod` : `${npmBin} run build:dev`;
execSync(buildCmd, { stdio: 'inherit', cwd: frontendDir });

console.log(`\n=== 2. Publicando Regras Firestore, Índices e Hosting em ${projectId} ===`);
const firebaseBin =
  'C:/Users/Samsung/AppData/Local/npm-cache/_npx/7750544ccf494d8b/node_modules/firebase-tools/lib/bin/firebase.js';

execFileSync(
  process.execPath,
  [
    firebaseBin,
    'deploy',
    '--only',
    'firestore:rules,firestore:indexes,hosting',
    '--project',
    projectId,
    '--config',
    path.join(projectRoot, 'firebase.json'),
    '--non-interactive',
  ],
  { stdio: 'inherit', cwd: projectRoot }
);

const liveUrl = `https://${projectId}.web.app`;
console.log(`\n✅ Deploy ${envTarget.toUpperCase()} concluído com sucesso! Link: ${liveUrl}\n`);
