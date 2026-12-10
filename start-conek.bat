@echo off
REM Double-click to run Conek on this Windows computer. Needs Node.js 22.13+ from https://nodejs.org
title Conek
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Conek needs Node.js. Download the LTS version from https://nodejs.org, install it, then double-click this file again.
  echo.
  pause
  exit /b 1
)
node scripts\start-local.mjs %*
pause
