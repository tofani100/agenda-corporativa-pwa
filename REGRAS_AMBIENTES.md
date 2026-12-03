# REGRAS MANDATÓRIAS — AGENDA CORPORATIVA PERNAMBUCANAS (PWA)

## 🛡️ DIRETRIZES DE AMBIENTES, BANCOS DE DADOS E VERSIONAMENTO (DEV & PROD)

### 1. SEPARAÇÃO TOTAL DE AMBIENTES E BANCOS DE DADOS
* **DEV (Desenvolvimento / Homologação):**
  * **URL Web App DEV:** `https://agenda-pernam-dev.web.app`
  * **Projeto Firebase & Firestore Isolado:** `agenda-pernam-dev`
  * **Branch Git:** `dev`
  * **Comando de Deploy DEV:** `npm run deploy:dev`
  * **Regra:** Todas as novas funcionalidades, melhorias de UI, testes de IA e ajustes acontecem **EXCLUSIVAMENTE em DEV**.

* **PROD (Produção Oficial):**
  * **URL Web App PROD:** `https://agenda-pernam-prod.web.app`
  * **Projeto Firebase & Firestore Isolado:** `agenda-pernam-prod`
  * **Branch Git:** `main`
  * **Comando de Deploy PROD:** `npm run deploy:prod -- --express-user-approval`
  * **Regra:** Banco de dados 100% independente de DEV. Bloqueado por trava de segurança em `scripts/deploy.mjs`.

---

### 2. REGRA DE OURO DE DEPLOY (PRODUÇÃO BLOQUEADA)
* **PRODUÇÃO NUNCA RECEBE DEPLOY AUTÔNOMO.**
* Toda melhoria nasce, é testada e validada em **DEV** (`https://agenda-pernam-dev.web.app`).
* A promoção para **PROD** (`https://agenda-pernam-prod.web.app`) só ocorre mediante **solicitação expressa do usuário**.

---

### 3. SISTEMA DE VERSIONAMENTO DISCRETO (`V-10`, `V-11`, `V-12`...)
* Definido em `frontend/src/version.ts` iniciando em **`V-10`**.
* Exibido de forma discreta no canto inferior da tela (sem roubar espaço da lista de alta densidade nem poluir os cartões).
* **Incremento Obrigatório:** A cada atualização no sistema, o código de versão avança sequencialmente (`V-10` → `V-11` → `V-12`...).

---

### 4. ENTREGA OBRIGATÓRIA AO FINAL DE TODA ATUALIZAÇÃO
Ao concluir qualquer alteração, informar sempre ao usuário:
1. O **código da nova versão** (ex.: `V-10`).
2. Os **links clicáveis de acesso** (Web App DEV, Backend Cloud Run, GitHub e status de PROD).
