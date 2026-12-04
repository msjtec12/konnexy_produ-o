# Relatório de Testes e Evidências — Konnexy Produção

> **Data da Execução:** 04/12/2026  
> **Ambiente:** Local Windows (`Node v20.19.0`, `Next.js 15.5.29`, `Prisma 7.10.1`, `PostgreSQL via PGlite 0.6.1`, `Vitest 3.2.7`, `Playwright Chromium`)

## 1. Resumo Consolidado das Execuções

| Suíte / Gate | Comando Executado | Resultado | Duração |
|---|---|---|---|
| **TypeScript Strict** | `npm run typecheck` (`tsc --noEmit`) | **PASS (0 erros)** | < 5s |
| **ESLint** | `npm run lint` (`eslint .`) | **PASS (0 erros, 0 warnings)** | < 5s |
| **Vitest (E2E 15 Passos + Segurança + Concorrência + Persistência)** | `npm test` | **PASS (2 arquivos, 7/7 testes)** | 49.45s |
| **Build de Produção** | `npm run build` (`prisma generate && next build`) | **PASS (31/31 rotas compiladas)** | 31.9s |
| **Playwright (Navegador Real Chromium)** | `npm run test:e2e` | **PASS (1/1 fluxo completo multi-viewport)** | 37.4s |

---

## 2. Cobertura Detalhada dos Cenários Exigidos

| Cenário Obrigatório | Arquivo de Teste | Evidência / Status |
|---|---|---|
| **Fluxo vertical 15 passos** (Comercial → Supervisor → Operador PIN → Início → Visão Supervisor → Bloqueio → Resolução → Checklist + Conclusão → Liberação Próxima Etapa → Portal Público → Agendamento → Confirmação 4 dígitos → Conclusão → Avaliação) | [e2e-flow.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/e2e-flow.test.ts) | **PASS** (3.28s) |
| **Dois tenants diferentes (Isolamento Multi-Tenant)** | [e2e-flow.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/e2e-flow.test.ts) | **PASS** — Tenant B (`horizonte-esquadrias`) rejeitado ao tentar alterar tarefa do Tenant A (`aurora-moveis`) |
| **Dois funcionários alterando a mesma tarefa (Concorrência / Conclusão Duplicada)** | [security-and-concurrency.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/security-and-concurrency.test.ts) | **PASS** — `Promise.allSettled` de 2 conclusões simultâneas: exatamente **1 aceita** e **1 rejeitada** (`CONCURRENT_MODIFICATION` / 409) |
| **Perda de conexão + Fila Offline + Deduplicação + Conflito de Versão** | [e2e-flow.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/e2e-flow.test.ts) + [browser-e2e.spec.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/browser-e2e.spec.ts) | **PASS** — Reenvio de `clientMutationId` retorna `deduplicated: true`; versão obsoleta retorna `CONFLICT`; UI mobile exibe badge `Offline` |
| **Reenvio de eventos duplicados (Idempotência Inngest/Outbox)** | [e2e-flow.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/e2e-flow.test.ts) | **PASS** — 2ª execução do mesmo `eventId` retorna `skipped: true` e gera exatamente 1 notificação |
| **Reinicialização do backend/banco (Persistência em disco)** | [security-and-concurrency.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/security-and-concurrency.test.ts) | **PASS** — Encerramento completo da instância 1 e reabertura da instância 2 preserva registros |
| **Sessão JWT expirada** | [security-and-concurrency.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/security-and-concurrency.test.ts) | **PASS** — `verifySessionToken` retorna `null` quando `autoLogoutAt` expirou |
| **Token do cliente revogado** | [security-and-concurrency.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/security-and-concurrency.test.ts) | **PASS** — `verifyPortalToken` rejeita com `TOKEN_REVOKED` (HTTP 403) |
| **Cancelamento de ordem** | [security-and-concurrency.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/security-and-concurrency.test.ts) | **PASS** — `cancelProductionOrder` impede transições futuras nas tarefas |
| **Alteração de prazo prometido** | [e2e-flow.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/e2e-flow.test.ts) | **PASS** — Grava entrada `DELAY_NOTICE` obrigatória na timeline pública |
| **Guarda de produção sem `DATABASE_URL` / `AUTH_SECRET`** | [security-and-concurrency.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/security-and-concurrency.test.ts) | **PASS** — Bloqueia `pglite://` e segredo padrão em `production` |
| **Rate limiting em login/PIN/portal** | [security-and-concurrency.test.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/security-and-concurrency.test.ts) | **PASS** — Bloqueia após limite configurado |
| **Acesso não autorizado + Fluxo multi-viewport em navegador real** (Desktop `/admin` + React Flow → Tablet `/supervisor` → Mobile `/operacao` + PIN + Câmera QR + Offline → Portal White-Label → TV 16:9 com scrub de token) | [browser-e2e.spec.ts](file:///c:/Users/massa/Desktop/konnexy_producao/tests/browser-e2e.spec.ts) | **PASS** (23.1s em Chromium headless) |
| **Persistência após deploy em Neon (Vercel)** | — | **Dependente de configuração** — Aguardando conexão do banco Neon no projeto Vercel para validação pós-redeploy em nuvem |
