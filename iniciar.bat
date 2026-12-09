@echo off
chcp 65001 >nul
title Banco Cabeção
cd /d "%~dp0"
echo.
echo   ============ BANCO CABEÇÃO ============
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [!] O Node.js não está instalado neste PC.
  echo       Baixe a versão LTS em https://nodejs.org, instale e abra este arquivo de novo.
  start "" "https://nodejs.org/pt"
  pause
  exit /b 1
)

if not exist "node_modules\socket.io\package.json" (
  echo   Instalando o jogo. Isso só acontece na primeira vez...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo   [!] A instalação falhou. Confira a internet e tente de novo.
    pause
    exit /b 1
  )
)

where cloudflared >nul 2>nul
if errorlevel 1 if not exist "cloudflared.exe" (
  echo   Baixando o cloudflared para o link pela internet. Só na primeira vez...
  curl -L --fail -o cloudflared.exe "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
  if errorlevel 1 (
    del cloudflared.exe 2>nul
    echo   [!] Não deu para baixar o cloudflared. O jogo vai funcionar só na mesma rede Wi-Fi.
  )
)

echo.
node server.js
echo.
echo   O servidor foi desligado.
pause
