# Instruções do Repositório — Agenda Corporativa Pernambucanas (PWA)

Este guia orienta agentes (inclusive em sessões **Antigravity Remote**) sobre as regras obrigatórias deste projeto.

## 1. Ambientes e Branches
- **DEV (Homologação):**
  - Branch: `dev`
  - URL: https://agenda-pernam-dev.web.app
  - Projeto Firebase: `agenda-pernam-dev`
  - **Deploy automático:** Ao fazer `git push origin dev`, o GitHub Actions (`.github/workflows/deploy-dev.yml`) compila e publica automaticamente no Firebase DEV (`hosting` + `firestore:rules`) e no Cloud Run (caso `backend-cloud-run/` tenha sido alterado).
- **PROD (Produção Oficial):**
  - Branch: `main`
  - URL: https://agenda.playcomunique.com.br (ou https://agenda-pernam-prod.web.app)
  - Projeto Firebase: `agenda-pernam-prod`
  - **REGRA DE OURO:** **NUNCA** fazer merge/push em `main` nem deploy em PROD sem aprovação expressa do usuário. Toda alteração nasce e é validada primeiro na branch `dev`.
  - **Deploy automático:** Quando o usuário aprovar subir para produção, faça merge `dev` → `main` (`--ff-only`) e `git push origin main` — o GitHub Actions (`.github/workflows/deploy-prod.yml`) publica automaticamente em PROD.
- **Backend API (Cloud Run compartilhado):**
  - URL: https://agenda-pernam-api-u22jefgfyq-ue.a.run.app
  - Projeto GCP: `golden-formula-bv7sv` (`us-east1`, serviço `agenda-pernam-api`)

## 2. Versionamento Obrigatório
- Definido em `frontend/src/version.ts` (`APP_VERSION` e `APP_RELEASE_DATE`).
- A cada nova entrega em DEV, incrementar sequencialmente (`V-75` → `V-76` → `V-77`...).

## 3. Segurança & Firestore Rules
- Qualquer alteração em `firestore.rules` deve respeitar os limites de expressões do Firestore e manter isolamento estrito por `groupId`, `storeCode` e `uid`.
- Sempre validar compilação do frontend (`cd frontend && npm run build`) e do backend (`cd backend-cloud-run && npm run build`, se alterado) antes de fazer push.

## 4. Padrão de Entrega
- Responder sempre em **Português do Brasil**, de forma concisa, informando:
  1. Código da versão (`V-XX`);
  2. Links clicáveis de **DEV**, **PROD** e **GitHub**;
  3. Aguardar validação do usuário em DEV antes de promover para `main` (PROD).
