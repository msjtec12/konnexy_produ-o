# Arquitetura — Konnexy Produção

## 1. Visão Geral

O Konnexy Produção utiliza uma arquitetura **monolito modular full-stack em Next.js App Router** projetada para deploy em **Vercel + Neon PostgreSQL + Inngest**, com seis interfaces independentes atendendo perfis distintos sobre o mesmo núcleo transacional.

```mermaid
flowchart TB
  subgraph Portais["6 Interfaces Independentes"]
    Admin["/admin (Administração)"]
    Sup["/supervisor (Torre de Controle)"]
    Op["/operacao (Chão de Fábrica PWA)"]
    Portal["/acompanhar/[token] (Cliente White-Label)"]
    TV["/tv (Painel 16:9 Read-Only)"]
    Master["/master (Plataforma Konnexy)"]
  end

  subgraph Core["Núcleo Backend (Next.js Route Handlers)"]
    Auth["Sessão JWT + PIN Terminal + Token Cliente"]
    Engine["Motor de Processos (workflow-engine.ts)"]
    Sync["Endpoint de Sincronização Idempotente (/api/operacao/sync)"]
    Metrics["Serviço de Métricas Reais (metrics.ts)"]
    Notif["Serviço de Notificações + Adaptadores"]
  end

  subgraph Data["Persistência e Durabilidade"]
    PG["PostgreSQL (Neon via @prisma/adapter-pg | Local/Testes via PGlite)"]
    Outbox["Transactional Outbox (OutboxEvent + EventProcessingLog)"]
    Inngest["Inngest Durable Functions (/api/inngest)"]
    AP["Activepieces Webhook (Opcional, não-autoritativo)"]
  end

  Portais --> Core
  Op -.->|"IndexedDB Queue"| Sync
  Core --> Engine
  Engine --> PG
  Engine --> Outbox
  Outbox --> Inngest
  Inngest --> Notif
  Inngest -.-> AP
```

## 2. Separação das 6 Interfaces

| Rota | Público | Princípio de UX | Acesso / Auth | Dados Ocultos |
|---|---|---|---|---|
| `/admin` | Gestor da empresa / Comercial | Configuração clara + editor visual React Flow | Sessão (`ADMIN`, `COMMERCIAL`) | Dados de outros tenants |
| `/supervisor` | Supervisor de produção | Decisão rápida (Kanban, bloqueios, prazos, qualidade) | Sessão (`SUPERVISOR`, `ADMIN`) | Gestão SaaS master |
| `/operacao` | Funcionário / Operador | Mobile-first, alto contraste, <= 3 toques, offline-first | Sessão ou Terminal Autorizado + PIN | Custos, preços, financeiro, admin |
| `/acompanhar/[token]` | Cliente final | Transparência estilo rastreio e-commerce, white-label | Token aleatório (hash SHA-256) + verificação adicional em ações sensíveis | Custos internos, ocorrências privadas, produtividade individual |
| `/tv` | Televisor de chão de fábrica | Leitura à distância 16:9, auto-refresh, alto contraste | Sessão TV/Empresa ou token de display do tenant | Dados pessoais, rankings individuais |
| `/master` | Equipe Konnexy | Governança multi-tenant, planos e auditoria | Sessão (`MASTER_ADMIN`) | — |

## 3. Modelo de Dados (PostgreSQL / Prisma 7)

Principais entidades e relacionamentos:

- **Multi-tenancy e Identidade**: `Tenant`, `User`, `Sector`, `AuthorizedTerminal`, `SessionAuditLog`
- **Fluxo Visual e Tradução Interno -> Público**:
  - `WorkflowTemplate` (versionado, publicado por tenant)
  - `PublicStage` (ex.: Pedido confirmado, Em preparação, Em fabricação, Preparando entrega, Instalação agendada, Finalizado)
  - `WorkflowStageNode` (etapas internas + posição X/Y React Flow + `publicStageId` + checklists padrão + `notifyCustomerOnEnter`, `exposeBlockersRule`, `exposeDelayRule`, `exposeReworkRule`)
  - `WorkflowStageEdge` (arestas direcionadas entre etapas internas no React Flow)
- **Comercial e Produção**:
  - `Customer` (com preferências/consentimentos `consentEmail`, `consentWhatsapp`, `consentWebPush` e `verificationSecret` / telefone ou documento para verificação adicional)
  - `CommercialOrder` (valor comercial restrito ao `/admin`, itens contratados, prazo prometido)
  - `ProductionOrder` (código legível + `qrCodePayload`, status, prioridade, previsão de conclusão, status público atual, referência à versão do fluxo)
  - `ProductionTask` (instância por etapa interna, status `LOCKED | READY | IN_PROGRESS | PAUSED | BLOCKED | COMPLETED | REJECTED`, quantidade prevista/realizada, conclusão parcial, atribuição, `version` para controle otimista de conflitos)
  - `TaskChecklistItem`, `TaskAttachment` (projetos, documentos e fotos com flag `isCustomerVisible`), `TaskMovementLog`
- **Ocorrências, Qualidade, Aprovações e Entrega**:
  - `ProductionIssue` (ocorrência bloqueante ou informativa, resolução pelo supervisor, visibilidade pública controlada)
  - `QualityInspection` (aprovação/reprovação com geração automática de tarefa de retrabalho)
  - `DeliverySchedule` (agendamento, confirmação do cliente, confirmação de recebimento)
  - `CustomerPortalToken` (`tokenHash` SHA-256, `expiresAt`, `revokedAt`)
  - `CustomerProjectApproval` (aprovação de projeto ou solicitação de alteração)
  - `CustomerSatisfactionSurvey` (nota 1-5 + comentário pós-entrega)
  - `CustomerSupportMessage` (canal de atendimento do portal)
- **Eventos, Confiabilidade e Comunicação**:
  - `OutboxEvent` (`idempotencyKey` único, `eventName`, `payload`, `status`, `attempts`, `lastError`)
  - `EventProcessingLog` (`eventId` + `consumerName` únicos para garantia idempotente de consumidores)
  - `Notification` (notificações internas funcionais + log de entrega de adaptadores externos com status `SENT | SKIPPED_UNCONFIGURED | SKIPPED_NO_CONSENT | FAILED`)

## 4. Motor de Processos e Mapeamento Interno -> Público

O motor (`src/lib/workflow-engine.ts`) garante:

1. **Concorrência Atômica e Transações ACID**: toda transição de tarefa executa `tx.productionTask.updateMany` condicionado a `(id, tenantId, version, status)` dentro de `db.$transaction`, impedindo conclusão duplicada ou condição de corrida entre dois operadores simultâneos (`CONCURRENT_MODIFICATION` / HTTP 409).
2. **Imutabilidade de Fluxos em Ordens Ativas**: ao editar um `WorkflowTemplate` no editor visual React Flow (`/api/admin/workflows`) que já possua `ProductionOrder`s vinculadas, o backend cria automaticamente uma nova versão do template (`version + 1`) preservando intacto o grafo das ordens em andamento.
3. **Cancelamento Atômico**: `cancelProductionOrder` encerra a ordem de produção e o pedido comercial na mesma transação e bloqueia quaisquer movimentações futuras de tarefas ou checklists.
4. **Separação Estrita de Ambientes (`src/lib/env.ts`)**: em `production`, o sistema exige `DATABASE_URL` PostgreSQL real (Neon) e `AUTH_SECRET` forte (>= 32 chars), proibindo fallback PGlite/`/tmp` e bloqueando seed de demonstração. O aplicativo Windows em modo comercial (`-Mode connected`) aponta para o backend compartilhado com Neon como fonte única de verdade.

1. Ao criar uma `ProductionOrder` a partir de um `CommercialOrder` e de um `WorkflowTemplate` publicado:
   - Instancia todas as `ProductionTask` correspondentes aos nós do grafo.
   - Etapas sem predecessoras entram como `READY`; demais entram como `LOCKED`.
   - Atribui operadores iniciais do setor conforme capacidade/disponibilidade configurada.
   - Grava a entrada inicial na timeline pública (`PublicTimelineEntry`) usando a etapa pública da etapa inicial.
   - Emite `production/order.created` e `production/task.assigned` via Transactional Outbox.
2. Ao iniciar/pausar/retomar/registrar parcial/concluir tarefa:
   - Valida autorização do ator, tenant, checklist obrigatório (na conclusão), estado válido e `expectedVersion` (detecção de conflito).
   - Ao concluir uma tarefa, verifica no grafo (`WorkflowStageEdge`) todas as etapas sucessoras cujas predecessoras foram concluídas e promove-as de `LOCKED` para `READY`.
   - Recalcula a etapa pública atual a partir do mapeamento (`WorkflowStageNode.publicStageId`). Somente cria atualização pública e dispara `customer/status.updated` quando a etapa pública muda ou quando uma regra configurada autoriza a comunicação (ex.: alteração de prazo prometido nunca é ocultada).
3. Ao registrar ocorrência bloqueante:
   - Marca tarefa e ordem como `BLOCKED`, emite `production/order.blocked`, notifica supervisores e respeita a regra de visibilidade externa.
4. Ao supervisor resolver bloqueio:
   - Restaura a ordem/tarefa para prosseguimento e registra histórico auditável.
5. Ao concluir entrega e ordem:
   - Emite `delivery/scheduled`, `delivery/completed` e `production/order.completed`, habilitando confirmação de recebimento e pesquisa de satisfação no portal do cliente.

## 5. Offline-First no `/operacao` (PWA + IndexedDB + Sync)

- **PWA**: `public/manifest.webmanifest` e `public/sw.js` com cache de shell da aplicação e fallback seguro offline.
- **Armazenamento Local**: `src/lib/offline-queue.ts` usa IndexedDB (`idb`) para enfileirar ações autorizadas (iniciar, pausar, retomar, atualizar quantidade parcial, marcar item de checklist, registrar ocorrência).
- **Idempotência e Conflitos**:
  - Cada item da fila gera `clientMutationId` (UUID) e carrega `expectedTaskVersion`.
  - O endpoint `/api/operacao/sync` verifica `clientMutationId` na tabela `SyncMutationLog`: reenvios retornam o resultado original sem duplicar registros.
  - Se a tarefa foi alterada no servidor (`version` divergente) ou bloqueada/reatribuída, retorna status `CONFLICT` com o estado atual do servidor para resolução explícita.
  - A UI exibe badge claro de **"Pendente de sincronização (N)"** e nunca marca como confirmada uma conclusão que dependa de validação online antes da confirmação `200 OK` do servidor.

## 6. Atualização Automática Compatível com Neon + Vercel

Como Vercel Serverless + Neon HTTP/pooled não sustentam WebSockets persistentes sem infraestrutura dedicada externa, a estratégia adotada é:
- **Polling inteligente com backoff e pausa em aba inativa (`visibilitychange`)** em `/supervisor` (intervalo padrão 8s) e `/tv` (intervalo padrão 10s), com cabeçalhos `Cache-Control: no-store`.
- Preparado para evolução futura para SSE/Ably/Pusher caso o volume simultâneo de supervisores exija push sub-segundo.

## 7. Automação Durável com Inngest e Outbox

Todos os 12 eventos exigidos possuem tipos fortemente tipados em `src/inngest/events.ts` e funções duráveis em `src/inngest/functions.ts` servidas em `/api/inngest`:
- `production/order.created`
- `production/task.assigned`
- `production/task.started`
- `production/task.paused`
- `production/task.completed`
- `production/order.blocked`
- `production/quality.rejected`
- `production/order.completed`
- `customer/project.approved`
- `customer/status.updated`
- `delivery/scheduled`
- `delivery/completed`

Além disso, existe uma função agendada (`cron`) de varredura de prazos próximos do vencimento e drenagem de `OutboxEvent` pendentes. Todo consumidor grava `EventProcessingLog` dentro de `step.run` usando chave `(eventId, consumerName)` para idempotência real.
