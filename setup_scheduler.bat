@echo off
:: Run as Administrator
cd /d "%~dp0"
echo Task Scheduler এ যোগ করছি (প্রতিদিন সকাল ৮টায়)...

schtasks /create /tn "SocialMediaAgent" ^
  /tr "cmd /c cd /d \"%~dp0\" && npx ts-node src/agent.ts --run-now >> logs\scheduler.log 2>&1" ^
  /sc daily /st 08:00 /ru "%USERNAME%" /rl HIGHEST /f

if errorlevel 1 (
    echo [ERROR] Administrator হিসেবে run করো!
) else (
    echo ✓ প্রতিদিন সকাল ৮টায় automatically চলবে!
)
pause
