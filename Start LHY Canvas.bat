@echo off
chcp 65001 >nul
setlocal
title LHY Canvas
cd /d "%~dp0"

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Start-LHYCanvas.ps1"
if errorlevel 1 (
  echo.
  echo [LHY Canvas] Startup did not complete. Review the error above.
  pause
)
