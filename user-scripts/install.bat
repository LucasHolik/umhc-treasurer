@echo off
REM Install the development dependencies for the app.
cd /d "%~dp0.."
call npm install
exit /b %errorlevel%
