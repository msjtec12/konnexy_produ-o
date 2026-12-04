# Auditoria e Arquitetura de Segurança — Konnexy Produção

> Documento atualizado na etapa de Auditoria e Homologação Pré-Comercial.

## 1. Controles de Segurança Implementados e Validados

| Controle | Implementação | Classificação |
|---|---|---|
| **Sessão JWT HttpOnly** | `jose` HS256, `HttpOnly`, `SameSite=Lax`, `Secure` em produção (`src/lib/auth.ts`) | Implementada e testada |
| **Proteção de `AUTH_SECRET` em Produção** | `getAuthSecretStrict()` (`src/lib/env.ts`) bloqueia inicialização se `AUTH_SECRET` < 32 chars ou valor padrão de dev | Implementada e testada |
| **Remoção de Credenciais Padrão na UI Comercial** | `LoginGate`, `/page.tsx`, `/admin`, `/supervisor`, `/master`, `/operacao` só exibem dicas demo se `NEXT_PUBLIC_DEMO_MODE=true` | Implementada e testada |
| **Senhas e PINs** | `bcryptjs` (custo 10); PIN exige cookie de `AuthorizedTerminal` previamente autorizado; auto-logout com contador | Implementada e testada |
| **Rate Limiting & Anti-Força Bruta** | `src/lib/rate-limit.ts` (sliding window por IP/alvo, HTTP `429` + `Retry-After`) aplicado em `/api/auth/login`, `/api/auth/pin`, `/api/auth/terminal`, `/api/portal/[token]/actions`, `/api/tv` | Implementada e testada |
| **Isolamento Multi-Tenant** | `tenantId` derivado exclusivamente da sessão JWT ou token validado em todas as rotas; validado por teste automatizado Tenant A vs Tenant B | Implementada e testada |
| **RBAC Estrito** | `assertRole` e `assertTenantSession` em 100% das rotas protegidas | Implementada e testada |
| **Segurança do Portal do Cliente** | Token aleatório armazenado apenas como hash SHA-256 (`tokenHash`), revogável e expirável; verificação de 4 dígitos em ações sensíveis | Implementada e testada |
| **Proteção de Token no Modo TV** | Suporte a header `x-tv-token` + remoção imediata de `?token=` via `history.replaceState` para evitar vazamento em histórico/URLs | Implementada e testada |
| **Headers HTTP de Segurança** | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Strict-Transport-Security` (`next.config.ts`) | Implementada e testada |
| **Validação de Anexos (Anti-XSS)** | Allowlist MIME (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`, `text/plain`), bloqueio de `image/svg+xml`/`text/html`, limite 2 MB, operador comum não publica ao cliente | Implementada e testada |
| **Segurança da Fila Offline** | `clientMutationId` único + `SyncMutationLog` idempotente + `expectedVersion`; conclusões nunca são confirmadas localmente antes do servidor | Implementada e testada |

## 2. Auditoria de Segredos e Versionamento Git

- Verificado `.gitignore`: `.env`, `.env.local`, `.data/`, `.vercel` não são versionados.
- Nenhum segredo real de produção (chaves Neon, Inngest, WhatsApp, SMTP) foi versionado no Git.
- Seed de demonstração (`prisma/seed.ts`) bloqueado automaticamente em `production` salvo flag explícita `KONNEXY_ALLOW_DEMO_SEED=true`.

## 3. Auditoria de Vulnerabilidades (`npm audit`) e Licenças

### Licenças das 33 Dependências Diretas
- **100% comercialmente permissivas**: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause e ISC. Nenhuma dependência GPL/AGPL.

### Vulnerabilidades Reportadas por `npm audit`
- Total: **15** (2 críticas, 6 altas, 7 moderadas) — detalhamento:
  - `vitest` / `tinypool` (**crítica**, `devDependency`, não entra no bundle de produção; correção requer Vitest 4 major).
  - `prisma` / `@prisma/config` / `effect` (**alta**, toolchain CLI/ORM; `npm audit` sugere downgrade major incompatível com Prisma 7).
  - `zod` (**alta**, correção em Zod v4 major).
  - `inngest` (**alta**, atualização disponível via `inngest` v4).
  - `next` / `postcss` (**moderada/alta**, Next 16 major).
- **Recomendação Pré-Comercial:** planejar janela dedicada de atualização controlada para `inngest@4`, `zod@4`, `vitest@4` e `next@16` com reexecução da suíte Playwright + Vitest.

## 4. Lacunas de Segurança para Produção em Escala

1. **Rate limit distribuído:** `src/lib/rate-limit.ts` atual usa memória do processo (efetivo por instância, mas em serverless multi-região deve ser migrado para **Upstash Redis**).
2. **Revogação imediata de JWT em perda de dispositivo:** sessões JWT expiram pelo `exp`/`autoLogoutAt`; para revogação instantânea de sessão ativa (ex.: demissão de funcionário), recomenda-se adicionar tabela `UserSession` ou campo `tokenVersion` verificado no middleware.
3. **Storage de anexos:** migrar Data URLs do PostgreSQL para **Vercel Blob / S3** com URLs pré-assinadas de curta duração.
