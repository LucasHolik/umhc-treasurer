@echo off
REM Serve the repository root at http://localhost:8000.
cd /d "%~dp0.."
where python >nul 2>nul
if not errorlevel 1 (
  python -m http.server 8000
  exit /b %errorlevel%
)
where py >nul 2>nul
if not errorlevel 1 (
  py -3 -m http.server 8000
  exit /b %errorlevel%
)
call npx -y serve . -l 8000
exit /b %errorlevel%
