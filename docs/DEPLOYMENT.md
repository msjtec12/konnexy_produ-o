# Guia de Deploy, Ambientes, Backup e Aplicativo Windows — Konnexy Produção

> Documento atualizado na etapa de Auditoria e Homologação Pré-Comercial.

## 1. Separação de Ambientes

| Ambiente | `APP_ENV` / `VERCEL_ENV` | Banco de Dados | Seed Demo | Fallback PGlite |
|---|---|---|---|---|
| **Development** | `development` | PGlite local (`pglite://local`) ou Postgres local | Permitido | Permitido |
| **Preview / Homologação** | `preview` | Neon Branch dedicada (`postgresql://...`) | Opcional (`KONNEXY_ALLOW_DEMO_SEED=true`) | Apenas se sem URL |
| **Production (Comercial)** | `production` | **Neon PostgreSQL obrigatório (`postgresql://...`)** | **PROIBIDO** | **PROIBIDO (falha rápida)** |

## 2. Variáveis Obrigatórias em Produção (Vercel)

```env
APP_ENV=production
DATABASE_URL=postgresql://USER:PASSWORD@HOST.neon.tech/neondb?sslmode=require
AUTH_SECRET=<segredo-aleatorio-minimo-32-caracteres>
NEXT_PUBLIC_APP_URL=https://konnexyproducao.vercel.app
NEXT_PUBLIC_DEMO_MODE=false
```

Variáveis opcionais de integrações externas (nunca simuladas quando ausentes):
- **Inngest Cloud:** `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`
- **WhatsApp Business Platform:** `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION`
- **E-mail Transacional:** `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_RELAY_WEBHOOK_URL`
- **Web Push:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
- **Activepieces (Opcional):** `ACTIVEPIECES_WEBHOOK_URL`, `ACTIVEPIECES_WEBHOOK_SECRET`

## 3. Procedimento de Deploy Seguro (Sem Seed Comercial)

1. Provisionar banco **Neon PostgreSQL** e vincular `DATABASE_URL` na Vercel (`Production`).
2. Aplicar migrations PostgreSQL versionadas:
   ```bash
   npx prisma migrate deploy
   ```
3. Criar o primeiro `MASTER_ADMIN` real via script administrativo seguro (sem rodar `db:seed` demo).
4. Executar build e validação:
   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run test:e2e
   npm run build
   ```
5. Publicar somente após aprovação de homologação:
   ```bash
   vercel --prod
   ```

## 4. Estratégia de Backup e Restauração (Neon PostgreSQL)

1. **Point-in-Time Recovery (PITR) Nativo do Neon:** habilitar histórico de branches/PITR (mínimo 7 dias no plano Launch/Scale) para restauração instantânea sem perda de transações.
2. **Backup Lógico Agendado (`pg_dump`):** rotina diária externa (GitHub Actions / cron seguro) gravando dump criptografado em storage S3/R2 com retenção mínima de 30 dias:
   ```bash
   pg_dump "$DATABASE_URL" --format=custom --no-owner --file="konnexy_$(date +%F).dump"
   ```
3. **Teste Mensal de Restauração:** restaurar o dump em uma branch Neon isolada e validar integridade das tabelas `Tenant`, `ProductionOrder`, `ProductionTask` e `OutboxEvent`.

## 5. Aplicativo Windows (Modo Conectado vs Modo Demo Isolado)

- **Modo Comercial Conectado (`-Mode connected`, padrão):**
  - Instala atalho na Área de Trabalho e Menu Iniciar (`Konnexy Produção`) que abre janela dedicada (`Edge/Chrome --app`) apontando para o backend compartilhado (`https://konnexyproducao.vercel.app` ou domínio próprio).
  - **Fonte única de verdade:** aplicativo Windows, tablets, celulares, supervisores e portal do cliente operam sobre o **mesmo backend e mesmo Neon PostgreSQL**.
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\install-local.ps1 -Mode connected -ServerUrl https://konnexyproducao.vercel.app
  ```
- **Modo Demonstração / Dev Isolado (`-Mode demo`):**
  - Usa PGlite local em `%LOCALAPPDATA%\KonnexyProducao\pglite`. **Proibido** para operação comercial multi-terminal, pois não sincroniza com outros dispositivos.
