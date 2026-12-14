@echo off
cd /d "%~dp0"

start "AYA dev" cmd /k "npm run dev"

echo Waiting for http://localhost:8080 ...
set TRIES=0

:wait_renderer
set /a TRIES+=1
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8080/ -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if not errorlevel 1 goto start_app
if %TRIES% GEQ 45 goto start_app
timeout /t 2 /nobreak >nul
goto wait_renderer

:start_app
start "AYA" cmd /k "npm start"
