# Status de Implementação — Konnexy Produção

> Atualizado na etapa de **Auditoria e Homologação Pré-Comercial**. Classificação padronizada conforme critérios de homologação.

## Matriz de Funcionalidades por Módulo

| Módulo / Funcionalidade | Rota / Arquivos | Classificação | Observações |
|---|---|---|---|
| **6 Interfaces Independentes** | `/admin`, `/supervisor`, `/operacao`, `/acompanhar/[token]`, `/tv`, `/master` | Implementada e testada | Validadas em Vitest + Playwright (mobile, tablet, desktop, TV) |
| **PostgreSQL Multi-Tenant (Prisma 7)** | `prisma/schema.prisma`, `prisma/migrations/0001_init/migration.sql`, `src/lib/db.ts` | Implementada e testada | Bloqueio estrito em produção sem `DATABASE_URL` PostgreSQL válida |
| **Conexão Definitiva Neon na Vercel** | Projeto Vercel `konnexy_producao` | Dependente de configuração | Aguardando conexão do banco Neon no painel Vercel + `prisma migrate deploy` |
| **Aplicativo Windows Conectado** | `scripts/install-local.ps1`, `scripts/start-local.ps1` | Implementada e testada | Modo padrão `connected` usa backend/Neon compartilhado; modo `demo` isolado para testes |
| **Autenticação JWT, PIN, Terminal & RBAC** | `src/lib/auth.ts`, `/api/auth/*`, `src/lib/rate-limit.ts` | Implementada e testada | Rate limit, segredo estrito em produção, sem credenciais padrão na UI comercial |
| **Motor de Processos Atômico** | `src/lib/workflow-engine.ts` | Implementada e testada | Concorrência atômica (`updateMany` com versão), bloqueio, retrabalho, cancelamento |
| **Editor Visual React Flow & Versionamento** | `src/components/admin/WorkflowFlowEditor.tsx`, `/api/admin/workflows` | Implementada e testada | Clona nova versão quando já existem OPs vinculadas (não corrompe ordens ativas) |
| **Transactional Outbox + Inngest (12 eventos + cron)** | `src/inngest/*`, `src/lib/outbox.ts`, `/api/inngest` | Implementada e testada | Idempotência via `EventProcessingLog`; Inngest Cloud depende de `INNGEST_*` |
| **Notificações Internas** | `src/lib/notifications/service.ts`, `/api/notifications` | Implementada e testada | Persistidas em PostgreSQL e exibidas no `/supervisor` e `/admin` |
| **WhatsApp / E-mail / Web Push / Activepieces** | `src/lib/notifications/adapters.ts` | Dependente de configuração | Adaptadores prontos, nunca simulam envio (`SKIPPED_UNCONFIGURED`) |
| **PWA + IndexedDB + Sync Offline** | `public/sw.js`, `src/lib/offline-queue.ts`, `src/lib/sync-service.ts` | Implementada e testada | Idempotência (`clientMutationId`) + detecção e resolução visual de `CONFLICT` |
| **Scanner QR Code por Câmera** | `src/components/operacao/QrScannerModal.tsx` | Implementada parcialmente | Usa `BarcodeDetector` nativo + câmera traseira (fallback USB/manual em navegadores sem API) |
| **Upload de Evidências Fotográficas** | `/api/operacao/tasks/[id]/attachments` | Implementada parcialmente | Allowlist anti-XSS e limite 2 MB em DB; migrar para Vercel Blob/S3 em produção comercial |
| **Cronograma Gantt Interativo Semanal** | `/supervisor` | Não implementada | Roadmap v2; schema atual já suporta datas e horas estimadas |
| **Testes Automatizados (Vitest + Playwright)** | `tests/e2e-flow.test.ts`, `tests/security-and-concurrency.test.ts`, `tests/browser-e2e.spec.ts` | Implementada e testada | Ver evidências completas em `docs/TEST-REPORT.md` |
