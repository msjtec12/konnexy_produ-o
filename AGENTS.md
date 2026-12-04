# AGENTS.md — Konnexy Produção

Diretrizes operacionais e arquiteturais para qualquer agente de IA ou engenheiro atuando neste repositório.

## 1. Visão do Produto

O **Konnexy Produção** é uma plataforma multi-tenant de gestão e operação de produção industrial/sob encomenda. Ele **não** é um dashboard administrativo genérico: cada perfil utiliza um ambiente dedicado compartilhando o mesmo backend, banco PostgreSQL e motor de processos:

- `/admin` — Administração da empresa (pedidos comerciais, cadastro de clientes, setores, funcionários/PIN, terminais autorizados, branding white-label, editor visual de fluxos e mapeamento interno -> público com React Flow, regras de comunicação).
- `/supervisor` — Torre de controle operacional (Kanban, timeline, planejamento, distribuição/reatribuição, capacidade por setor, bloqueios/ocorrências, aprovações, qualidade/retrabalho, calendário de entregas e indicadores reais com polling inteligente).
- `/operacao` — Ambiente mobile-first dos funcionários (botões grandes, alto contraste, PIN em terminal autorizado, troca rápida de operador, auto-logout, leitura de QR Code, tarefas em até 3 interações, checklists obrigatórios, fotos, ocorrências, PWA + IndexedDB + fila de sincronização idempotente).
- `/acompanhar/[token]` — Portal white-label do cliente final (rastreamento estilo e-commerce com etapas públicas reais, aviso explícito de que o progresso reflete etapas concluídas e não percentual físico, documentos/fotos autorizadas, aprovação de projeto, solicitação de alterações, confirmação de agendamento, confirmação de recebimento e pesquisa de satisfação).
- `/tv` — Painel read-only 16:9 para televisores de fábrica (tipografia grande, alto contraste, auto-refresh, sem rankings individuais ou dados pessoais desnecessários).
- `/master` — Administração da plataforma Konnexy (gestão multi-tenant de empresas, planos, auditoria e saúde operacional).

## 2. Invariantes Obrigatórias

1. **Multi-tenancy rigoroso**: toda consulta e mutação de negócio deve filtrar por `tenantId` derivado da sessão autenticada ou do token público verificado. Nunca confiar em `tenantId` vindo livremente do corpo da requisição para usuários de empresa.
2. **Servidor como fonte de verdade**: toda transição de tarefa, ordem, ocorrência, qualidade, agendamento e aprovação é validada no servidor e persistida em PostgreSQL dentro de transação antes de ser considerada efetiva.
3. **Transactional Outbox + Idempotência**: toda mudança relevante grava um registro em `OutboxEvent` (com `idempotencyKey` determinística) na mesma transação do domínio. Consumidores Inngest verificam `EventProcessingLog` para evitar duplicidade.
4. **Sem dados mockados em produção**: métricas do `/supervisor` e `/tv` são calculadas com queries reais no PostgreSQL. Progresso no portal do cliente reflete exclusivamente etapas públicas concluídas (nunca percentuais fictícios).
5. **Sem simulação de integrações externas**: adaptadores de WhatsApp, E-mail, Web Push e Activepieces registram `SKIPPED_UNCONFIGURED` quando não possuem credenciais reais configuradas.
6. **Segurança no Portal do Cliente**:
   - Tokens aleatórios armazenados apenas como hash SHA-256 (`tokenHash`), revogáveis e com expiração configurável.
   - Ações sensíveis (aprovar projeto, solicitar alteração, confirmar agendamento, confirmar recebimento, enviar pesquisa) exigem verificação adicional (`verificationCode` / últimos 4 dígitos do documento ou telefone cadastrado).
   - Nunca expor custos internos, ocorrências confidenciais (`isCustomerVisible = false`), produtividade individual ou dados de outros clientes/tenants.
7. **Modo Operacional (`/operacao`)**:
   - Nunca exibir dados financeiros ou administrativos.
   - Operações que exigem validação online (ex.: conclusão com checklist pendente ou transição crítica bloqueada) não são confirmadas como concluídas localmente até resposta `2xx` do servidor — ficam explicitamente marcadas como `Pendente de sincronização` ou `Conflito`.

## 3. Stack e Convenções

- **Framework**: Next.js 15 (App Router) + React 19 + TypeScript (`strict: true`)
- **Estilização**: Tailwind CSS v4 + design system compartilhado em `src/components/ui/`
- **Banco de Dados**: PostgreSQL via Prisma 7 (`@prisma/adapter-pg` para Neon/Postgres em produção; `@electric-sql/pglite` + `pglite-prisma-adapter` para desenvolvimento local e testes E2E sem dependência de Docker)
- **Fluxo Visual**: `@xyflow/react` (React Flow)
- **Eventos Duráveis**: Inngest (`src/inngest/`) com rota `/api/inngest`
- **Offline / PWA**: `manifest.webmanifest`, `public/sw.js`, IndexedDB (`idb`) em `src/lib/offline-queue.ts`
- **Validação**: `zod` em todas as rotas de API
- **Testes**: Vitest (`tests/`) validando fluxo E2E completo de 15 passos, isolamento multi-tenant, RBAC, idempotência de eventos e sincronização offline/conflito.

## 4. Comandos Essenciais

```bash
npm run db:generate   # Gera o Prisma Client
npm run db:seed       # Popula dados iniciais multi-tenant (demo)
npm run typecheck     # tsc --noEmit
npm run lint          # eslint .
npm test              # Vitest (E2E 15 passos + isolamento + idempotência + sync)
npm run build         # prisma generate && next build
```

## 5. Regra de Evolução

- Preserve sempre as funcionalidades e testes existentes.
- Atualize `docs/ARCHITECTURE.md` e `docs/IMPLEMENTATION-STATUS.md` sempre que adicionar rotas, eventos, adaptadores ou alterar critérios de aceite.
- Documente com transparência limitações reais e integrações ainda não configuradas.
