import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const backendDir = path.join(projectRoot, 'backend-cloud-run');
const require = createRequire(import.meta.url);

const fbBase = 'C:/Users/Samsung/AppData/Local/npm-cache/_npx/7750544ccf494d8b/node_modules/firebase-tools/lib';
const cfgPath = 'C:/Users/Samsung/.config/configstore/firebase-tools.json';

const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const logger = require(`${fbBase}/logger.js`);
logger.useConsoleLoggers();

const reqAuth = require(`${fbBase}/requireAuth.js`);
const gcs = require(`${fbBase}/gcp/storage.js`);
const runv2 = require(`${fbBase}/gcp/runv2.js`);
const appHostingUtil = require(`${fbBase}/deploy/apphosting/util.js`);

const gcpProjectId = process.env.CLOUD_RUN_GCP_PROJECT || 'golden-formula-bv7sv';
const gcpProjectNumber = '96570691372';
const region = process.env.CLOUD_RUN_REGION || 'us-east1';
const serviceId = process.env.CLOUD_RUN_SERVICE_ID || 'agenda-pernam-api';

await reqAuth.requireAuth({ user: cfg.user, tokens: cfg.tokens });

console.log(`\n=== 1. Compilando TypeScript em backend-cloud-run ===`);
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
execSync(`${npmBin} run build`, { stdio: 'inherit', cwd: backendDir });

// Prioriza chave dedicada do Gemini em .env.vapid.json (não versionada no Git)
const vapidPath = path.join(backendDir, '.env.vapid.json');
const vapidCfg = fs.existsSync(vapidPath)
  ? JSON.parse(fs.readFileSync(vapidPath, 'utf8'))
  : {};

let geminiKey = process.env.GEMINI_API_KEY || vapidCfg.geminiApiKey || '';
if (!geminiKey) {
  try {
    const refSvc = await runv2.getService(gcpProjectId, region, 'pdv-ultra-r-pido');
    const found = refSvc?.template?.containers?.[0]?.env?.find((e) => e.name === 'GEMINI_API_KEY');
    if (found?.value) geminiKey = found.value;
  } catch {
    // Segue com fallback caso indisponível
  }
}

console.log(`\n=== 2. Empacotando artefato Node.js 22 (.tar.gz) para Cloud Run Gen2 ===`);
const tarPath = await appHostingUtil.createLocalBuildTarArchive(
  { backendId: serviceId, rootDir: '', localBuild: true },
  backendDir,
  ['dist', 'package.json', 'package-lock.json', 'node_modules']
);

const sourceBucketName = await gcs.upsertBucket({
  product: 'run',
  createMessage: `Garantindo bucket Cloud Run ${region}...`,
  projectId: gcpProjectId,
  req: {
    baseName: `firebase-run-src-${gcpProjectNumber}-${region.toLowerCase()}`,
    purposeLabel: `run-source-${region.toLowerCase()}`,
    location: region,
    lifecycle: { rule: [{ action: { type: 'Delete' }, condition: { age: 30 } }] },
  },
});

const builtApp = await appHostingUtil.uploadArchive(tarPath, sourceBucketName, true);
console.log('✓ Artefato enviado ao Cloud Storage:', builtApp.bucket);

console.log(`\n=== 3. Publicando serviço ${serviceId} no Google Cloud Run (${region}) ===`);
const envVars = [
  { name: 'NODE_ENV', value: 'production' },
  { name: 'ALLOWED_FIREBASE_PROJECTS', value: 'agenda-pernam-dev,agenda-pernam-prod' },
  { name: 'GCP_PROJECT_ID', value: gcpProjectId },
  { name: 'GCP_VERTEX_LOCATION', value: 'us-central1' },
  { name: 'GCS_ATTACHMENTS_BUCKET', value: `agenda-pernam-media-${gcpProjectNumber}` },
];
if (geminiKey) {
  envVars.push({ name: 'GEMINI_API_KEY', value: geminiKey });
}

// Injeta chaves VAPID locais (não versionadas no Git) para envio real de Web Push
if (vapidCfg) {
  if (vapidCfg.publicKey && vapidCfg.privateKey) {
    envVars.push({ name: 'VAPID_PUBLIC_KEY', value: vapidCfg.publicKey });
    envVars.push({ name: 'VAPID_PRIVATE_KEY', value: vapidCfg.privateKey });
    envVars.push({ name: 'VAPID_SUBJECT', value: vapidCfg.subject || 'mailto:tofani100@gmail.com' });
  }
  if (vapidCfg.cronSecret) {
    envVars.push({ name: 'CRON_SECRET', value: vapidCfg.cronSecret });
  }
}

const templateSpec = {
  scaling: { maxInstanceCount: 4 },
  timeout: '120s',
  executionEnvironment: 'EXECUTION_ENVIRONMENT_GEN2',
  containers: [
    {
      name: serviceId,
      image: 'scratch',
      baseImageUri: 'us-central1-docker.pkg.dev/serverless-runtimes/google-22/runtimes/nodejs22',
      sourceCode: {
        cloudStorageSource: builtApp,
      },
      command: ['node', 'dist/index.js'],
      ports: [{ name: 'http1', containerPort: 8080 }],
      env: envVars,
      resources: {
        limits: {
          cpu: '1',
          memory: '1Gi',
        },
        cpuIdle: true,
      },
    },
  ],
};

let deployedSvc;
const existing = await runv2.getService(gcpProjectId, region, serviceId).catch(() => null);
if (existing) {
  deployedSvc = await runv2.updateService(
    {
      name: existing.name,
      ingress: 'INGRESS_TRAFFIC_ALL',
      invokerIamDisabled: true,
      template: templateSpec,
      traffic: [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST', percent: 100 }],
    },
    {
      updateMask: ['template', 'traffic', 'ingress', 'invokerIamDisabled'],
      pollTimeoutMs: 10 * 60 * 1000,
    }
  );
} else {
  deployedSvc = await runv2.createService(
    gcpProjectId,
    region,
    serviceId,
    {
      name: `projects/${gcpProjectId}/locations/${region}/services/${serviceId}`,
      client: 'cli-firebase',
      invokerIamDisabled: true,
      ingress: 'INGRESS_TRAFFIC_ALL',
      template: templateSpec,
    },
    { pollTimeoutMs: 10 * 60 * 1000 }
  );
}

console.log(`\n✅ Cloud Run publicado com sucesso! URL: ${deployedSvc.uri}\n`);
fs.writeFileSync(
  path.join(projectRoot, 'backend-cloud-run', 'cloud-run-url.txt'),
  String(deployedSvc.uri || '').trim(),
  'utf8'
);
