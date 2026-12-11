@echo off
REM Write Prettier formatting. Use "npm run format:check" to check only.
cd /d "%~dp0.."
call npm run format
exit /b %errorlevel%
