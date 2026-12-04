param(
  [switch]$PurgeData
)

$ErrorActionPreference = "SilentlyContinue"
& (Join-Path $PSScriptRoot "stop-local.ps1")

$DesktopLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "Konnexy Produção.lnk"
$StartMenuLnk = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Konnexy Produção.lnk"
$DataDir = Join-Path $env:LOCALAPPDATA "KonnexyProducao"

Remove-Item -Path $DesktopLnk -Force
Remove-Item -Path $StartMenuLnk -Force
Remove-Item -Path (Join-Path $DataDir "KonnexyProducaoLauncher.vbs") -Force

if ($PurgeData) {
  Remove-Item -Path $DataDir -Recurse -Force
  Write-Host "Atalhos e dados locais removidos completamente." -ForegroundColor Yellow
} else {
  Write-Host "Atalhos removidos. Dados preservados em $DataDir (use -PurgeData para apagar)." -ForegroundColor Green
}
