param(
  [switch]$Rebuild,
  [int]$Port = 3040
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $env:LOCALAPPDATA "KonnexyProducao"
$LogsDir = Join-Path $DataDir "logs"

Write-Host "=== Instalador Local — Konnexy Produção ===" -ForegroundColor Cyan
Write-Host "Diretório do projeto: $ProjectRoot"
Write-Host "Dados persistentes (%LOCALAPPDATA%): $DataDir"

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

# 1. Garante build de produção atualizado
$BuildIdPath = Join-Path $ProjectRoot ".next\BUILD_ID"
if ($Rebuild -or -not (Test-Path $BuildIdPath)) {
  Write-Host "[1/4] Compilando build de produção (npm run build)..." -ForegroundColor Yellow
  Push-Location $ProjectRoot
  try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Falha no npm run build." }
  } finally {
    Pop-Location
  }
} else {
  Write-Host "[1/4] Build de produção já presente (.next/BUILD_ID)." -ForegroundColor Green
}

# 2. Inicializa banco PostgreSQL local persistente em %LOCALAPPDATA%\KonnexyProducao\pglite
Write-Host "[2/4] Inicializando banco PostgreSQL local persistente..." -ForegroundColor Yellow
Push-Location $ProjectRoot
try {
  $env:KONNEXY_DATA_DIR = $DataDir
  $env:DATABASE_URL = "pglite://local"
  npm run db:seed
  if ($LASTEXITCODE -ne 0) { throw "Falha ao inicializar banco local." }
} finally {
  Pop-Location
}

# 3. Cria launcher VBS silencioso (evita abrir janela preta do PowerShell)
Write-Host "[3/4] Gerando launcher silencioso..." -ForegroundColor Yellow
$VbsPath = Join-Path $DataDir "KonnexyProducaoLauncher.vbs"
$StartScript = Join-Path $ProjectRoot "scripts\start-local.ps1"
$VbsContent = @"
Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""$StartScript"" -Port $Port", 0, False
"@
Set-Content -Path $VbsPath -Value $VbsContent -Encoding ASCII

# 4. Cria atalhos na Área de Trabalho e no Menu Iniciar
Write-Host "[4/4] Criando atalhos na Área de Trabalho e Menu Iniciar..." -ForegroundColor Yellow
$WScriptShell = New-Object -ComObject WScript.Shell
$DesktopDir = [Environment]::GetFolderPath("Desktop")
$StartMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"

$ShortcutLocations = @(
  (Join-Path $DesktopDir "Konnexy Produção.lnk"),
  (Join-Path $StartMenuDir "Konnexy Produção.lnk")
)

foreach ($lnkPath in $ShortcutLocations) {
  $shortcut = $WScriptShell.CreateShortcut($lnkPath)
  $shortcut.TargetPath = "wscript.exe"
  $shortcut.Arguments = "`"$VbsPath`""
  $shortcut.WorkingDirectory = $ProjectRoot
  $shortcut.Description = "Konnexy Produção — Plataforma Operacional Multi-Perfil (Instalação Local)"
  $shortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,21"
  $shortcut.Save()
}

Write-Host ""
Write-Host "Instalação local concluída com sucesso!" -ForegroundColor Green
Write-Host "Atalho criado: $(Join-Path $DesktopDir 'Konnexy Produção.lnk')"
Write-Host "Banco PostgreSQL local: $(Join-Path $DataDir 'pglite')"
Write-Host "Para encerrar o servidor local: powershell -ExecutionPolicy Bypass -File scripts\stop-local.ps1"
