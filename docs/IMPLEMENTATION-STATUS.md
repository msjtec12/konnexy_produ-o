# Status de Implementação — Konnexy Produção

> Atualizado após implementação completa do fluxo vertical multi-perfil, motor transacional, Inngest + Transactional Outbox, PWA/IndexedDB e validação automatizada (Vitest, ESLint, TypeScript e Next.js Build).

## 1. Resumo de Entregas por Módulo

| Módulo | Rota / Escopo | Status | Evidência / Observações |
|---|---|---|---|
| Documentação & Arquitetura | `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION-STATUS.md` | Concluído | Documentação alinhada com o código real |
| Banco PostgreSQL + Multi-tenancy | `prisma/schema.prisma`, `prisma/migrations/0001_init/migration.sql`, `src/lib/db.ts` | Concluído | Prisma 7 + `@prisma/adapter-pg` (Neon/Postgres) + PGlite para dev/testes sem Docker |
| Autenticação, RBAC, PIN e Terminal | `src/lib/auth.ts`, `/api/auth/*` | Concluído | Sessão JWT HttpOnly, terminal autorizado, PIN de operador, troca rápida e auto-logout |
| Motor de Processos + Mapeamento | `src/lib/workflow-engine.ts` | Concluído | Validação server-side, liberação automática de etapas, tradução interno → público, prazo prometido transparente |
| Outbox + Inngest (12 eventos) | `src/inngest/*`, `src/lib/outbox.ts`, `/api/inngest` | Concluído | Todos os 12 eventos + cron de prazos + `EventProcessingLog` idempotente |
| Notificações + Adaptadores | `src/lib/notifications/*`, `/api/notifications` | Concluído | Internas funcionais; adaptadores WhatsApp, E-mail, Web Push e Activepieces honestos (`SKIPPED_UNCONFIGURED` sem credenciais) |
| `/admin` + React Flow | `src/app/admin/page.tsx`, `src/components/admin/WorkflowFlowEditor.tsx` | Concluído | Pedidos comerciais, clientes/consentimentos, terminais, white-label e editor visual React Flow |
| `/supervisor` | `src/app/supervisor/page.tsx`, `/api/supervisor/*` | Concluído | Kanban, KPIs reais do PostgreSQL, capacidade por setor, bloqueios, qualidade/retrabalho, entregas, polling inteligente (8s) |
| `/operacao` + PWA + IndexedDB | `src/app/operacao/page.tsx`, `src/lib/offline-queue.ts`, `public/sw.js`, `public/manifest.webmanifest` | Concluído | Mobile-first alto contraste, PIN/QR, <=3 toques, checklists obrigatórios, fotos, fila IndexedDB com idempotência e detecção de conflito |
| `/acompanhar/[token]` | `src/app/acompanhar/[token]/page.tsx`, `/api/portal/[token]/*` | Concluído | White-label, progresso por etapas públicas com aviso explícito, token com hash SHA-256 revogável/expirável, verificação 4 dígitos, pesquisa |
| `/tv` | `src/app/tv/page.tsx`, `/api/tv` | Concluído | Layout 16:9 alto contraste, auto-refresh 10s, sem rankings individuais ou dados pessoais |
| `/master` | `src/app/master/page.tsx`, `/api/master/tenants` | Concluído | Governança multi-tenant, provisionamento de empresas e monitoramento Outbox |
| Teste E2E 15 Passos + Confiabilidade | `tests/e2e-flow.test.ts` | Concluído | 3 suítes cobrindo todos os 15 passos, isolamento multi-tenant, RBAC, idempotência de eventos, sync offline/conflito e retrabalho |

## 2. Cenário Obrigatório de 15 Passos — Validação

Validado de ponta a ponta em PostgreSQL real (PGlite) via `npm test`:
1. Comercial registra pedido (`PED-E2E-2026-9001`).
2. Supervisor cria ordem de produção.
3. Motor instancia 7 tarefas e atribui automaticamente conforme o fluxo publicado (raiz `READY`, demais `LOCKED`).
4. Funcionário autentica via terminal autorizado + PIN e acessa sua tarefa sem exposição financeira.
5. Funcionário registra início (`START`).
6. Supervisor visualiza mudança com métricas reais.
7. Funcionário registra ocorrência bloqueante → ordem/tarefa entram em `BLOCKED` e notificação interna chega ao supervisor.
8. Supervisor resolve o bloqueio → ordem e tarefa retornam ao fluxo.
9. Tentativa de concluir sem checklist obrigatório é rejeitada (`CHECKLIST_INCOMPLETE`); após checklist, conclusão é aceita.
10. Motor libera automaticamente a etapa seguinte (`Separação de materiais` → `READY`).
11. Portal do cliente atualiza o status público correspondente (`Em preparação`).
12. Empresa agenda entrega.
13. Cliente confirma agendamento (rejeitado com código errado; aceito com código de verificação válido).
14. Ordem e entrega são concluídas (`COMPLETED` / `Finalizado`).
15. Cliente confirma recebimento e registra pesquisa de satisfação (nota 5), refletida nas métricas do supervisor.

## 3. Integrações Externas Pendentes de Provisionamento (Ambiente)

Os adaptadores reais estão implementados e **nunca simulam envio** quando não configurados:
- **Neon PostgreSQL**: requer `DATABASE_URL="postgresql://..."` e `npx prisma migrate deploy` no deploy em Vercel/Neon.
- **Inngest Cloud**: requer `INNGEST_EVENT_KEY` e `INNGEST_SIGNING_KEY` apontando para `/api/inngest`. Sem essas chaves, o Transactional Outbox executa os mesmos consumidores idempotentes localmente como fallback seguro.
- **WhatsApp Business Platform**: requer `WHATSAPP_ACCESS_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID`. Sem eles, registra `SKIPPED_UNCONFIGURED`.
- **E-mail Transacional**: requer `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` e `EMAIL_RELAY_WEBHOOK_URL` (compatível com serverless). Sem eles, registra `SKIPPED_UNCONFIGURED`.
- **Web Push (VAPID)**: requer `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` e armazenamento de subscriptions push do navegador + biblioteca `web-push` no worker.
- **Activepieces (Opcional)**: requer `ACTIVEPIECES_WEBHOOK_URL` (e opcionalmente `ACTIVEPIECES_WEBHOOK_SECRET`).

## 4. Limitações Reais Conhecidas e Critérios Pendentes para Produção Plena

1. **Armazenamento de anexos/fotos**: o upload em `/api/operacao/tasks/[id]/attachments` aceita Data URLs (até 2 MB) diretamente no PostgreSQL para viabilizar o fluxo vertical sem dependência externa; em produção recomenda-se substituir por Vercel Blob / S3 com URLs assinadas.
2. **Leitura de QR Code por câmera nativa**: `/operacao` suporta entrada direta por leitor de código/QR USB/Bluetooth ou digitação do código/payload; para leitura pela câmera do celular no navegador sem leitor externo, recomenda-se acoplar `BarcodeDetector` / `html5-qrcode`.
3. **Testes de navegador automatizados (Playwright)**: a validação E2E atual valida toda a camada de domínio, PostgreSQL, autorização, isolamento multi-tenant, idempotência e sincronização offline via Vitest; testes visuais mobile/touch em navegador real (Playwright) ainda não foram adicionados.
4. **Tempo real push (SSE/WebSockets)**: `/supervisor` e `/tv` usam polling inteligente compatível com Neon e Vercel (8s / 10s, pausando em aba oculta), conforme planejado; push sub-segundo via Ably/Pusher fica como evolução futura.
5. **Planejamento semanal visual (Gantt/drag-and-drop)**: `/supervisor` já exibe prazos, capacidade planejada por setor, Kanban e calendário de entregas; um cronograma Gantt interativo semanal pode ser adicionado em iteração posterior.
