# Parecer de Prontidão Pré-Comercial — Konnexy Produção

> **VEREDITO ATUAL:** **PRONTO PARA HOMOLOGAÇÃO CONTROLADA — NÃO LIBERAR PARA PRODUÇÃO COMERCIAL ANTES DOS 3 BLOQUEIOS DE INFRAESTRUTURA ABAIXO.**

## 1. Resumo Executivo

A arquitetura, o motor de processos transacional, os 6 ambientes dedicados, o isolamento multi-tenant, a segurança de sessão/PIN/tokens, o controle atômico de concorrência e os testes automatizados (Vitest + Playwright em navegador real) foram auditados, endurecidos e validados localmente.

Entretanto, **o sistema NÃO deve ser declarado pronto para comercialização** enquanto os 3 itens críticos de infraestrutura abaixo permanecerem pendentes de provisionamento real:

| # | Bloqueio / Pendência | Severidade | Status | Ação Necessária |
|---|---|---|---|---|
| 1 | **Banco Neon PostgreSQL não conectado na Vercel** | **CRÍTICA** | Dependente de configuração | Conectar Neon na Vercel, aplicar `prisma migrate deploy` e remover modo temporário |
| 2 | **Inngest Cloud + Canais Externos (WhatsApp/E-mail/Web Push)** | **ALTA** | Dependente de configuração | Provisionar `INNGEST_*` e credenciais reais dos provedores desejados |
| 3 | **Storage externo de anexos + Rate limit distribuído (Redis)** | **MÉDIA** | Implementada parcialmente | Migrar anexos base64 (2 MB) para Vercel Blob/S3 e rate limit em memória para Upstash Redis |

## 2. Matriz de Classificação Geral

| Módulo / Requisito | Classificação |
|---|---|
| 6 Interfaces Independentes (`/admin`, `/supervisor`, `/operacao`, `/acompanhar/[token]`, `/tv`, `/master`) | **Implementada e testada** |
| Motor de Processos Atômico (concorrência, bloqueios, retrabalho, cancelamento, versionamento seguro de fluxos) | **Implementada e testada** |
| Editor Visual React Flow (interno → público + regras de visibilidade) | **Implementada e testada** |
| Isolamento Multi-Tenant + RBAC + Rate Limiting + Headers HTTP + Anti-XSS em anexos | **Implementada e testada** |
| PWA + IndexedDB + Sincronização Offline Idempotente + Resolução de Conflitos | **Implementada e testada** |
| Scanner QR Code por Câmera (`BarcodeDetector` + fallback leitor/manual) | **Implementada parcialmente** *(depende de HTTPS + suporte `BarcodeDetector` no navegador; fallback manual/USB sempre ativo)* |
| Guardas de Produção (bloqueio PGlite/`/tmp` e seed demo em `production`) | **Implementada e testada** |
| Aplicativo Windows Conectado (Neon como fonte única de verdade) | **Implementada e testada** |
| Persistência em Nuvem (Neon PostgreSQL conectado na Vercel) | **Dependente de configuração** |
| Execução Durável na Nuvem (Inngest Cloud) | **Dependente de configuração** *(outbox + consumidores idempotentes validados localmente)* |
| Disparo Externo WhatsApp / E-mail / Web Push / Activepieces | **Dependente de configuração** *(adaptadores implementados sem simulação)* |
| Storage Blob/S3 para Fotos de Alta Resolução | **Não implementada** *(atualmente Data URL até 2 MB no PostgreSQL)* |
| Cronograma Gantt Interativo Semanal no `/supervisor` | **Não implementada** *(viável para v2 sem impactar homologação atual)* |
| Atualização de dependências major (`vitest@4`, `zod@4`, `inngest@4`, `next@16`) | **Implementada parcialmente** *(advisories documentados em `docs/SECURITY.md`)* |

## 3. Roteiro Objetivo para Liberar Homologação Comercial

1. Conectar banco **Neon PostgreSQL** no projeto Vercel `konnexy_producao` e configurar `APP_ENV=production`, `DATABASE_URL`, `AUTH_SECRET` (>= 32 chars) e `NEXT_PUBLIC_DEMO_MODE=false`.
2. Executar `npx prisma migrate deploy` contra o Neon e criar o usuário `MASTER_ADMIN` real.
3. Configurar `INNGEST_EVENT_KEY` e `INNGEST_SIGNING_KEY` e validar o endpoint `/api/inngest` no dashboard Inngest.
4. Executar `git push -u origin main` e `vercel --prod`.
5. Validar persistência pós-redeploy na URL de produção e testar o cliente Windows no modo `-Mode connected`.
