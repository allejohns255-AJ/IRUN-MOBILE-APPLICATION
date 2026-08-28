@echo off
REM Start the iRUN realtime API (Express + Socket.IO + SQLite) on port 3001
cd /d "%~dp0api"
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
echo iRUN API starting at http://localhost:3001  (Ctrl+C to stop)
node server.js