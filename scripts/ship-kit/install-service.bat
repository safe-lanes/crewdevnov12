@echo off
REM ============================================================
REM SAIL Crewing - keep the vessel server running with PM2 and start it with Windows
REM Run setup.bat and check start.bat works BEFORE this. Run once.
REM ============================================================
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo PROBLEM: Node.js is not installed.
    pause
    exit /b 1
)

node setup.mjs --check
if errorlevel 1 (
    echo.
    echo Not installed. Fix the problem above first ^(setup.bat sets most of it up^).
    pause
    exit /b 1
)

where pm2 >nul 2>&1
if errorlevel 1 (
    echo Installing PM2 ^(needs internet once^)...
    call npm install -g pm2 pm2-windows-startup
    if errorlevel 1 (
        echo PROBLEM: could not install PM2. Check the internet connection and run this again.
        pause
        exit /b 1
    )
)

if not exist logs mkdir logs

pm2 delete SAIL-CREWING-SHIP >nul 2>&1
echo Starting the vessel server under PM2...
call pm2 start ecosystem.config.cjs
if errorlevel 1 (
    echo PROBLEM: PM2 could not start the server. Run start.bat to see the error.
    pause
    exit /b 1
)
call pm2 save

echo.
echo Making it start with Windows...
call pm2-startup install >nul 2>&1
if errorlevel 1 (
    echo NOTE: start-with-Windows was not set up. Run:  npm install -g pm2-windows-startup   then:  pm2-startup install
    echo       Until then the server must be started by hand after a reboot ^(start.bat or: pm2 resurrect^).
)

echo.
echo Done. Open http://localhost:PORT/crewing/ ^(PORT is in .env^).
echo Commands:  pm2 status   pm2 logs SAIL-CREWING-SHIP   pm2 restart SAIL-CREWING-SHIP   pm2 stop SAIL-CREWING-SHIP
pause
