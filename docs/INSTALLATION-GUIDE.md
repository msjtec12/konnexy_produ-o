# Guia de Instalação Local (Windows) e Publicação na Nuvem (Vercel + Neon)

## 1. Instalação Local no Windows (Igual ao Konnexy PDV)

A instalação local executa o **Konnexy Produção** em modo de produção (`next start`) na porta `3040`, com:
- **Banco PostgreSQL local embarcado (PGlite)** persistido fora da pasta do código, em `%LOCALAPPDATA%\KonnexyProducao\pglite` (preservado entre atualizações).
- **Segredo de sessão (`AUTH_SECRET`)** gerado automaticamente em `%LOCALAPPDATA%\KonnexyProducao\auth-secret.key`.
- **Atalho na Área de Trabalho e no Menu Iniciar (`Konnexy Produção`)** que inicia o servidor silenciosamente e abre o sistema em **janela dedicada de aplicativo** (Edge/Chrome `--app`).

### Instalar ou Atualizar Localmente
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-local.ps1
```
*(Use `-Rebuild` após alterar o código para recompilar antes de atualizar.)*

### Encerrar Servidor Local
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stop-local.ps1
```

### Desinstalar Atalhos (Preservando Dados)
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall-local.ps1
```
*(Adicione `-PurgeData` somente se desejar apagar o banco local.)*

---

## 2. Publicação em Produção na Vercel + Neon PostgreSQL

1. Configure as variáveis de ambiente no projeto Vercel:
   - `DATABASE_URL` = string PostgreSQL do Neon (`postgresql://...`)
   - `AUTH_SECRET` = chave aleatória forte (mínimo 32 caracteres)
   - `NEXT_PUBLIC_APP_URL` = URL pública do deploy (`https://seu-projeto.vercel.app`)
   - *(Opcional)* `INNGEST_EVENT_KEY` e `INNGEST_SIGNING_KEY` para execução durável na nuvem.
2. Aplique as migrations no banco Neon:
   ```bash
   npx prisma migrate deploy
   ```
3. *(Opcional — dados demo iniciais)*:
   ```bash
   npm run db:seed
   ```
4. Publique na Vercel:
   ```bash
   vercel --prod
   ```
