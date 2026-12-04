param(
  [ValidateSet("connected", "demo")]
  [string]$Mode = "connected",
  [string]$ServerUrl = "https://konnexyproducao.vercel.app",
  [string]$Route = "/",
  [int]$Port = 3040
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $env:LOCALAPPDATA "KonnexyProducao"
$ConfigFile = Join-Path $DataDir "client-config.json"

if (Test-Path $ConfigFile) {
  try {
    $cfg = Get-Content -Path $ConfigFile -Raw | ConvertFrom-Json
    if (-not $PSBoundParameters.ContainsKey("Mode") -and $cfg.mode) {
      $Mode = $cfg.mode
    }
    if (-not $PSBoundParameters.ContainsKey("ServerUrl") -and $cfg.serverUrl) {
      $ServerUrl = $cfg.serverUrl
    }
  } catch {}
}

function Open-AppWindow([string]$Url) {
  $EdgePaths = @(
    "$env:ProgramFiles (x86)\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
  )
  $ChromePaths = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "$env:ProgramFiles (x86)\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  )
  $BrowserExe = ($EdgePaths + $ChromePaths) | Where-Object { Test-Path $_ } | Select-Object -First 1

  if ($BrowserExe) {
    Start-Process -FilePath $BrowserExe -ArgumentList "--app=$Url --new-window"
  } else {
    Start-Process $Url
  }
}

# MODO COMERCIAL CONECTADO (Padrão):
# Aplicativo Windows, tablets, celulares, supervisores e portal do cliente
# compartilham o MESMO backend e o MESMO banco Neon PostgreSQL (fonte única de verdade).
if ($Mode -eq "connected") {
  $cleanBase = $ServerUrl.TrimEnd("/")
  $targetUrl = "$cleanBase$Route"
  Open-AppWindow $targetUrl
  exit 0
}

# MODO DEMONSTRAÇÃO / DEV ISOLADO (PGlite local — NÃO usar em produção multi-terminal):
$LogsDir = Join-Path $DataDir "logs"
$PidFile = Join-Path $DataDir "server.pid"
$SecretFile = Join-Path $DataDir "auth-secret.key"

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

if (-not (Test-Path $SecretFile)) {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = [Convert]::ToBase64String($bytes)
  Set-Content -Path $SecretFile -Value $secret -NoNewline -Encoding UTF8
}

$AuthSecret = (Get-Content -Path $SecretFile -Raw).Trim()
$BaseUrl = "http://127.0.0.1:$Port"
$TargetUrl = "$BaseUrl$Route"

function Test-ServerReady {
  try {
    $resp = Invoke-WebRequest -Uri $BaseUrl -UseBasicParsing -TimeoutSec 2
    return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500)
  } catch {
    return $false
  }
}

if (-not (Test-ServerReady)) {
  $env:APP_ENV = "development"
  $env:KONNEXY_DATA_DIR = $DataDir
  $env:DATABASE_URL = "pglite://local"
  $env:AUTH_SECRET = $AuthSecret
  $env:NEXT_PUBLIC_APP_URL = $BaseUrl
  $env:NEXT_PUBLIC_DEMO_MODE = "true"

  $NextCli = Join-Path $ProjectRoot "node_modules\next\dist\bin\next"
  $StdOut = Join-Path $LogsDir "server-stdout.log"
  $StdErr = Join-Path $LogsDir "server-stderr.log"

  $proc = Start-Process -FilePath "node" `
    -ArgumentList "`"$NextCli`" start -p $Port -H 127.0.0.1" `
    -WorkingDirectory $ProjectRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $StdOut `
    -RedirectStandardError $StdErr `
    -PassThru

  Set-Content -Path $PidFile -Value $proc.Id -Encoding UTF8

  $ready = $false
  for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-ServerReady) {
      $ready = $true
      break
    }
  }

  if (-not $ready) {
    Write-Error "Servidor demo local não respondeu em $BaseUrl. Consulte $StdErr"
    exit 1
  }
}

Open-AppWindow $TargetUrl
