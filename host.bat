@echo off
setlocal
if not "%~2"=="" (
    echo Usage: host.bat [port]
    exit /b 1
)
set "roomPort=%~1"
if not defined roomPort set "roomPort=auto"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0lan\tools\build-windows.ps1" -DesktopHost -Port "%roomPort%"
if errorlevel 1 (
    if "%~1"=="" pause
    exit /b 1
)
exit /b 0
