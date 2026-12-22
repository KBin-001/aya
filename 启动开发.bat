@echo off
cd /d "%~dp0"
title AYA dev
npm run dev
echo.
echo [dev] exited with code %errorlevel%
pause
