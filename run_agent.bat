@echo off
title Social Media Agent v2
cd /d "%~dp0"

echo.
echo  ╔══════════════════════════════════════════╗
echo  ║     📱  Social Media Agent v2.0         ║
echo  ╚══════════════════════════════════════════╝
echo.

:: Node.js check
node --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js নেই! https://nodejs.org থেকে install করো
    pause & exit /b 1
)

:: .env check
if not exist ".env" (
    echo প্রথমবার setup — .env তৈরি করছি...
    copy ".env.example" ".env"
    echo.
    echo ⚠️  .env ফাইল খুলো এবং credentials দাও!
    notepad ".env"
    pause & exit /b 0
)

:: node_modules check
if not exist "node_modules" (
    echo 📦 Dependencies install করছি...
    call npm install
    echo.
    echo 🌐 Playwright browser install করছি...
    call npx playwright install chromium
)

:: Output folders
for /f "tokens=2 delims==" %%a in ('findstr "OUTPUT_DIR" .env 2^>nul') do set OUT=%%a
if "%OUT%"=="" set OUT=G:\Ai Employee\screenshots
mkdir "%OUT%" 2>nul
mkdir "%OUT%\..\logs" 2>nul

echo.
echo ▶  Agent চলছে...
echo    Output: %OUT%
echo.

call npx ts-node src/agent.ts --run-now

echo.
echo ════════════════════════════════════════════
echo  সম্পন্ন! Output folder খুলছি...
explorer "%OUT%"
pause
