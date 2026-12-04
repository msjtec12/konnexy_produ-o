param(
  [ValidateSet("connected", "demo")]
  [string]$Mode = "connected",
  [string]$ServerUrl = "https://konnexyproducao.vercel.app",
  [switch]$Rebuild,
  [int]$Port = 3040
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $env:LOCALAPPDATA "KonnexyProducao"
$LogsDir = Join-Path $DataDir "logs"

Write-Host "=== Instalador Windows — Konnexy Produção ===" -ForegroundColor Cyan
Write-Host "Modo selecionado: $Mode"
if ($Mode -eq "connected") {
  Write-Host "Backend compartilhado (Neon fonte de verdade): $ServerUrl" -ForegroundColor Green
} else {
  Write-Host "AVISO: Modo DEMO isolado (PGlite local). NÃO utilizar em produção multi-terminal." -ForegroundColor Yellow
}

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

# Salva configuração do cliente Windows
$ConfigPath = Join-Path $DataDir "client-config.json"
@{
  mode = $Mode
  serverUrl = $ServerUrl
  port = $Port
  installedAt = (Get-Date).ToString("o")
} | ConvertTo-Json | Set-Content -Path $ConfigPath -Encoding UTF8

if ($Mode -eq "demo") {
  $BuildIdPath = Join-Path $ProjectRoot ".next\BUILD_ID"
  if ($Rebuild -or -not (Test-Path $BuildIdPath)) {
    Write-Host "[1/3] Compilando build local..." -ForegroundColor Yellow
    Push-Location $ProjectRoot
    try {
      npm run build
      if ($LASTEXITCODE -ne 0) { throw "Falha no npm run build." }
    } finally {
      Pop-Location
    }
  }

  Write-Host "[2/3] Inicializando banco PGlite isolado de demonstração..." -ForegroundColor Yellow
  Push-Location $ProjectRoot
  try {
    $env:APP_ENV = "development"
    $env:KONNEXY_DATA_DIR = $DataDir
    $env:DATABASE_URL = "pglite://local"
    npm run db:seed
    if ($LASTEXITCODE -ne 0) { throw "Falha ao inicializar banco demo local." }
  } finally {
    Pop-Location
  }
}

Write-Host "[Final] Criando launcher silencioso e atalhos Windows..." -ForegroundColor Yellow
$VbsPath = Join-Path $DataDir "KonnexyProducaoLauncher.vbs"
$StartScript = Join-Path $ProjectRoot "scripts\start-local.ps1"
$VbsContent = @"
Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""$StartScript"" -Mode $Mode -ServerUrl ""$ServerUrl"" -Port $Port", 0, False
"@
Set-Content -Path $VbsPath -Value $VbsContent -Encoding ASCII

$WScriptShell = New-Object -ComObject WScript.Shell
$DesktopDir = [Environment]::GetFolderPath("Desktop")
$StartMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"

foreach ($lnkPath in @(
  (Join-Path $DesktopDir "Konnexy Produção.lnk"),
  (Join-Path $StartMenuDir "Konnexy Produção.lnk")
)) {
  $shortcut = $WScriptShell.CreateShortcut($lnkPath)
  $shortcut.TargetPath = "wscript.exe"
  $shortcut.Arguments = "`"$VbsPath`""
  $shortcut.WorkingDirectory = $ProjectRoot
  $shortcut.Description = "Konnexy Produção ($Mode)"
  $shortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,21"
  $shortcut.Save()
}

Write-Host "Instalação Windows concluída ($Mode)!" -ForegroundColor Green
