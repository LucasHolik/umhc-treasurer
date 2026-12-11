@echo off
REM Run the full test suite.
cd /d "%~dp0.."
call npm test
exit /b %errorlevel%
