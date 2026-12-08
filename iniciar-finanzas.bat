@echo off
title Finanzas App - Servidor Local
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d "C:\Users\Admin\.gemini\antigravity\scratch\finanzas-app"

echo Iniciando Finanzas App...
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:5173"
call npm.cmd run dev -- --host
pause
