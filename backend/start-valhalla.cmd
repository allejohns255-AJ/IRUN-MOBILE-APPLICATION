@echo off
echo Starting Valhalla (tanzania build)...
docker compose -f docker-compose.yml up -d --build
if errorlevel 1 goto :failed
echo Valhalla starting. First run builds tiles from the PBF (can take a while).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0verify-valhalla.ps1"
goto :eof

:failed
echo Docker failed. Ensure Docker Desktop is running (may need admin/WSL2).
exit /b 1