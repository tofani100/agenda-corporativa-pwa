# PRD COMPLETO — Agenda Corporativa de Gestão de Tarefas (PWA)

## 1. Visão Geral e Objetivos
Aplicação Web Progressiva (PWA) corporativa, Mobile-First (Android e iOS) com suporte total a Desktop (PC), desenhada para a operação da **Pernambucanas**. O sistema centraliza tarefas de equipe e individuais, integra Inteligência Artificial para criação e filtragem inteligente, garante controle rígido de acesso por whitelist e oferece abertura instantânea de anexos com consumo mínimo de banco de dados.

* **Frontend:** React 18+, TypeScript, Vite, Tailwind CSS, Lucide Icons, `vite-plugin-pwa`.
* **Backend / IA:** Node.js (Express) hospedado no Google Cloud Run atuando como proxy seguro para a API do Gemini e disparo de notificações agendadas.
* **Banco de Dados e Infra:** Firebase (Authentication, Cloud Firestore, Cloud Storage, Cloud Messaging/FCM) com bancos isolados para **DEV (`agenda-pernam-dev`)** e **PROD (`agenda-pernam-prod`)**.
* **Versionamento e CI/CD:** GitHub integrado ao Cloud Run / Firebase Hosting, com selo discreto de versão sequencial (`V-10`, `V-11`, `V-12`...) no rodapé.

---

## 2. Identidade Visual e Sistema de Temas

### 2.1. Modo Usuário (Padrão Pernambucanas)
* **Azul Corporativo (`#003399` / `#0044CC`):** Cabeçalho, aba ativa, botões primários.
* **Amarelo Destaque (`#FFCC00`):** Botão flutuante de IA/Nova Tarefa (FAB), badges de urgência, alertas de lembrete.
* **Branco (`#FFFFFF`) e Cinza Gelo (`#F4F6F9`):** Fundo da lista e cartões de tarefas para máxima leitura.
* **Cores Semânticas Auxiliares:** Verde (`#16A34A`) para concluído, Laranja (`#EA580C`) para reagendado/atrasado, Cinza (`#64748B`) para pendente.

### 2.2. Modo Administrador (Alerta Visual Obrigatório)
* Exclusivo para usuários com `role: "admin"` ou `role: "master"`.
* Ativado por um botão/switch no cabeçalho ("Modo Admin").
* Mudança imediata de tema: Cabeçalho passa para Vermelho Escuro (`#B91C1C`), fundo ganha leve tintura avermelhada (`#FEF2F2`), bordas de ação ficam vermelhas e uma faixa fixa no topo exibe:
  > **MODO ADMINISTRADOR ATIVO — Alterações impactam todo o grupo**

---

## 3. Controle de Acesso, Autenticação e Perfis (RBAC)

### 3.1. Acesso Fechado (Whitelist)
Nenhum usuário consegue criar conta livremente.
* O Gestor Master cadastra o e-mail na coleção `authorized_users` definindo `role`, `groupId` e `canPostToGroup`.
* No primeiro acesso, o usuário escolhe E-mail/Senha, Google ou Apple (iOS).
* O sistema valida se o e-mail existe em `authorized_users` com `active: true`. Caso contrário, desconecta imediatamente e exibe mensagem de acesso não autorizado.

### 3.2. Matriz de Permissões
| Ação | Gestor Master | Administrador (Modo Normal) | Administrador (Modo Admin) | Usuário Comum | Usuário c/ Privilégio (`canPostToGroup`) |
|---|---|---|---|---|---|
| Autorizar/bloquear usuários e definir perfis | Sim | Não | Não | Não | Não |
| Criar/editar/excluir tarefas do Grupo | Sim | Não | Sim | Não | Apenas criar |
| Concluir/reagendar tarefa do Grupo só para si | Sim | Sim | Não (edita global) | Sim | Sim |
| Criar/gerenciar tarefas Individuais | Sim | Sim | Sim | Sim | Sim |
| Enviar lembretes insistentes / exigir "Ciente" | Sim | Não | Sim | Não | Não |

---

## 4. Experiência do Usuário (UI/UX) e Navegação

### 4.1. Tela Principal de Alta Densidade
* Projetada para exibir o máximo de tarefas por tela no celular (altura compacta de ~52px por linha).
* Estrutura de cada linha: `[Checkbox] [Ícone da Atividade/Anexo] [Título truncado em 1 linha] [Horário/Prazo] [Indicador de Status/Anexo]`.
* Cabeçalho Fixo:
  * Seletor de data (Anterior / Data Atual / Próximo) + botão fixo **"Hoje"** (retorna instantaneamente para o dia atual).
  * Botão de Busca / IA.
  * Switch **Modo Admin** (visível apenas para `admin` e `master`).
* Detalhamento sob demanda: Clicar na tarefa abre uma tela/gaveta completa com descrição, anexos clicáveis, botão **"Li e estou ciente"** (quando obrigatório), opções Concluir, Reagendar, Voltar e Ir para Hoje.

### 4.2. Estrutura de 2 Abas
* **Aba GRUPO:** Tarefas e informes da instituição/loja. Conclusões e reagendamentos de usuários comuns (ou admins fora do Modo Admin) são gravados em `task_overrides` — nunca alteram a tarefa para o restante do grupo.
* **Aba INDIVIDUAL:** Agenda pessoal privada do colaborador.

---

## 5. Anexos Leves e Abertura Instantânea
Cada tarefa permite anexar PDFs, imagens, vídeos, planilhas (XLSX/CSV) e documentos, acessíveis pelo ícone da atividade.
* **Proibido salvar arquivos no Firestore:** Apenas metadados leves (`url`, `thumbUrl`, `type`, `name`, `size`).
* **Otimização Client-Side antes do upload (Firebase Storage):**
  * **Imagens:** Compressão automática no navegador para WebP (máx. 1280px, qualidade 75%) + geração de thumbnail (~20KB) para prévia instantânea.
  * **Vídeos:** Limite de 25MB por vídeo, streaming progressivo via URL do Storage sem pré-download completo.
  * **PDFs e Planilhas:** Limite de 10MB por arquivo.
* **Visualização Instantânea:**
  * Imagens abrem em Lightbox nativo com pinch-to-zoom.
  * PDFs abrem em visualizador embutido leve (`pdf.js` carregado sob demanda).
  * Service Worker do PWA faz cache inteligente dos anexos recém-abertos para reabertura instantânea mesmo em conexão 4G instável.

---

## 6. Inteligência Artificial Integrada (Gemini via Cloud Run)
Acessível via botão flutuante (FAB) com digitação e entrada por voz (Web Speech API) para agilidade no chão de loja.
* **Criação por Linguagem Natural:**
  * Entrada: *"Amanhã às 8h30 conferir precificação do setor de Lar e avisar todo o grupo com prioridade alta"*.
  * Saída JSON do Cloud Run: `{ title, description, dueDate, priority, targetTab: "group" | "individual", suggestedIcon }`.
  * O app preenche o formulário automaticamente para confirmação em 1 toque.
* **Listagem e Priorização Inteligente:**
  * Entrada: *"Mostre só o que é urgente hoje do grupo que ainda não fiz"*.
  * A IA traduz o pedido em filtros estruturados e exibe a lista ordenada clicável.

---

## 7. Lembretes e Garantia de Execução
* **Notificações Push (FCM):** Suporte a Android, Desktop e iOS (PWA instalado na tela inicial).
* **Lembretes Insistentes:** Administradores podem definir múltiplos gatilhos (ex.: 1h antes, no horário, e alerta de atraso).
* **Confirmação de Leitura (`forceRead: true`):** Exibe banner amarelo fixo no topo da tela até que o colaborador abra a tarefa e clique em **"Li e estou ciente"**, gravando `readAt` para auditoria do gestor.

---

## 8. Modelo de Dados (Cloud Firestore)

```
/authorized_users/{email_lowercase}
  - role: "master" | "admin" | "user"
  - canPostToGroup: boolean
  - groupId: string              // ex: "pernambucanas_loja_01"
  - active: boolean
  - createdAt: timestamp

/users/{uid}
  - name: string
  - email: string
  - photoURL: string | null
  - role: "master" | "admin" | "user"
  - canPostToGroup: boolean
  - groupId: string
  - fcmTokens: array<string>
  - updatedAt: timestamp

/group_tasks/{taskId}
  - groupId: string
  - title: string
  - description: string
  - icon: string                 // nome do ícone Lucide
  - dueDate: timestamp
  - priority: "alta" | "media" | "baixa"
  - forceRead: boolean
  - reminders: array<timestamp>
  - attachments: array<{ name, type, url, thumbUrl, size }>
  - createdBy: string (uid)
  - createdAt: timestamp
  - updatedAt: timestamp

/users/{uid}/task_overrides/{groupTaskId}
  - status: "pending" | "done" | "rescheduled"
  - customDueDate: timestamp | null
  - readAt: timestamp | null
  - completedAt: timestamp | null

/users/{uid}/individual_tasks/{taskId}
  - title: string
  - description: string
  - icon: string
  - dueDate: timestamp
  - priority: "alta" | "media" | "baixa"
  - status: "pending" | "done" | "rescheduled"
  - attachments: array<{ name, type, url, thumbUrl, size }>
  - createdAt: timestamp
```

### Índices Compostos Necessários (`firestore.indexes.json`)
* `group_tasks`: `groupId` (ASC) + `dueDate` (ASC)
* `individual_tasks`: `dueDate` (ASC) + `status` (ASC)

---

## 9. Governança de Ambientes (DEV & PROD) e Versionamento
* **Ambiente DEV:** Projeto Firebase `agenda-pernam-dev` (`https://agenda-pernam-dev.web.app`). Todas as evoluções, correções e testes iniciam exclusivamente em DEV.
* **Ambiente PROD:** Projeto Firebase `agenda-pernam-prod` (`https://agenda-pernam-prod.web.app`). Bloqueado contra deploy automático; atualizado apenas após ordem expressa do usuário.
* **Versionamento Discreto:** Rodapé minimalista exibindo `V-10` (incrementado sequencialmente a cada entrega: `V-10` → `V-11` → `V-12`...) e ambiente ativo sem interferir na alta densidade de visualização das tarefas.
