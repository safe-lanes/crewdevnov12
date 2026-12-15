@echo off
REM ============================================================
REM SAIL Crewing - vessel setup (run once on the vessel PC)
REM Asks a few questions, makes the database (UTC), writes .env,
REM installs the packages (internet needed once).
REM ============================================================
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo.
    echo PROBLEM: Node.js is not installed. Install Node.js 22 ^(LTS^) from https://nodejs.org and run setup.bat again.
    pause
    exit /b 1
)

node setup.mjs %*
if errorlevel 1 (
    echo.
    echo Setup did not finish. Read the PROBLEM line above, fix it and run setup.bat again.
    pause
    exit /b 1
)
pause
