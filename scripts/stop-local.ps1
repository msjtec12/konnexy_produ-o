$ErrorActionPreference = "SilentlyContinue"
$DataDir = Join-Path $env:LOCALAPPDATA "KonnexyProducao"
$PidFile = Join-Path $DataDir "server.pid"

if (Test-Path $PidFile) {
  $pidVal = (Get-Content -Path $PidFile -Raw).Trim()
  if ($pidVal) {
    Stop-Process -Id ([int]$pidVal) -Force
    Write-Host "Servidor local Konnexy Produção (PID $pidVal) encerrado." -ForegroundColor Green
  }
  Remove-Item -Path $PidFile -Force
} else {
  Write-Host "Nenhum servidor local registrado em $PidFile." -ForegroundColor Yellow
}
