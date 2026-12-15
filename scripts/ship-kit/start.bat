@echo off
REM ============================================================
REM SAIL Crewing - start the vessel server in this window
REM (to keep it running by itself and start with Windows, use install-service.bat instead)
REM ============================================================
cd /d "%~dp0"
title SAIL Crewing - vessel server

where node >nul 2>&1
if errorlevel 1 (
    echo PROBLEM: Node.js is not installed. Install Node.js 22 and try again.
    pause
    exit /b 1
)

REM Checks .env, the ship id, the login secret, dist, migrations and packages. Changes nothing.
node setup.mjs --check
if errorlevel 1 (
    echo.
    echo The server was NOT started. Fix the problem above ^(setup.bat sets most of it up^).
    pause
    exit /b 1
)

REM Sync refuses to run unless Node is on UTC (and the database too: setup.bat sets that). Always force it here.
set "TZ=UTC"
set "NODE_ENV=production"

for /f "delims=" %%P in ('node setup.mjs --port') do set "APP_PORT=%%P"
echo.
echo SAIL Crewing vessel server starting.
echo   Open:  http://localhost:%APP_PORT%/crewing/
echo   Wait for the lines "serving on port" and "[Sync] Clock OK". The first start builds the database (about a minute).
echo   Press Ctrl+C to stop.
echo.

node --env-file=.env dist\index.js
echo.
echo The server stopped. Read the last lines above.
pause
