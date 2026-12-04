# Limitações Conhecidas — Konnexy Produção

> Registro transparente de limitações reais identificadas durante a auditoria pré-comercial.

| # | Limitação | Impacto | Classificação | Mitigação / Plano |
|---|---|---|---|---|
| 1 | **Banco Neon ainda não conectado na Vercel** | Sem `DATABASE_URL` PostgreSQL real, a aplicação em produção bloqueia inicialização intencionalmente (segurança contra perda de dados). | Dependente de configuração | Conectar Neon na Vercel e rodar `prisma migrate deploy`. |
| 2 | **Rate limiting em memória (`src/lib/rate-limit.ts`)** | Em ambientes serverless multi-instância (Vercel), contadores não são compartilhados entre lambdas distintas. | Implementada parcialmente | Migrar para Upstash Redis em produção comercial de alto volume. |
| 3 | **Anexos armazenados como Data URL no PostgreSQL (limite 2 MB)** | Aumenta tamanho do banco e limita vídeos/PDFs grandes. | Implementada parcialmente | Migrar para Vercel Blob ou AWS S3 com URLs assinadas. |
| 4 | **Scanner QR nativo usa Web `BarcodeDetector`** | Funciona nativamente em Chrome/Edge (Android/Desktop) em HTTPS; Safari iOS/Firefox exigem fallback ou biblioteca WASM (`html5-qrcode`/`zxing`). | Implementada parcialmente | Fallback imediato para leitor USB/Bluetooth e digitação; acoplar decoder WASM na v2. |
| 5 | **Canais externos sem credenciais provisionadas** | WhatsApp, E-mail, Web Push e Activepieces registram `SKIPPED_UNCONFIGURED` (nunca simulam envio). | Dependente de configuração | Provisionar credenciais reais conforme contratação do cliente. |
| 6 | **Web Push sem tabela de `PushSubscription` do navegador** | Adaptador preparado, mas falta fluxo de opt-in `PushManager.subscribe()` e biblioteca `web-push` no worker. | Implementada parcialmente | Concluir na fase de engajamento mobile. |
| 7 | **Revogação imediata de sessão JWT ativa** | Sessões JWT expiram por `exp`/`autoLogoutAt`, mas não há blacklist instantânea para logout remoto forçado. | Implementada parcialmente | Adicionar `tokenVersion` em `User` verificado nas rotas sensíveis. |
| 8 | **Planejamento semanal Gantt interativo** | `/supervisor` já oferece Kanban, prazos, capacidade por setor e calendário de entregas, mas não gráfico Gantt drag-and-drop. | Não implementada | Viável como módulo isolado em v2 (sem alterar schema base). |
| 9 | **Advisories `npm audit` em pacotes major (`vitest`, `zod`, `inngest`, `next`, `prisma`)** | 15 advisories reportados (2 críticos apenas em `devDependencies` Vitest/Tinypool). | Implementada parcialmente | Planejar sprint controlada de upgrade major com regressão Playwright + Vitest. |
