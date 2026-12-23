@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Installing packages...
  call npm install
)
echo Open http://127.0.0.1:3000
start "" http://127.0.0.1:3000
call npm run dev
