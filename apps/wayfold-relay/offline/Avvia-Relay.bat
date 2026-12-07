@echo off
chcp 65001 >nul
setlocal
set "relay=%~dp0runtime"
if not exist "%relay%\node.exe" goto incomplete
if not exist "%relay%\dist\index.html" goto incomplete
"%relay%\node.exe" --experimental-strip-types "%relay%\offline\serve.mjs" "%relay%\dist" --open
if not errorlevel 1 exit /b 0
pause
exit /b 1

:incomplete
echo Pacchetto incompleto. Estrai l'intero ZIP prima di avviare WayFold.
pause
exit /b 1
