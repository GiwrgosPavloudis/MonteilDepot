@echo off
chcp 65001 >nul
title StockTracer
cd /d "%~dp0"
node scripts\start-local.mjs
echo.
pause
