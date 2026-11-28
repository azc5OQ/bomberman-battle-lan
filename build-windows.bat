@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0lan\tools\build-windows.ps1"
if errorlevel 1 (
    pause
    exit /b 1
)
exit /b 0
