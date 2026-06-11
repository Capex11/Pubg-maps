@echo off
title PUBG Interactive Map

set "ERRLOG=%TEMP%\pubgmap_server_err.log"

echo ============================================
echo   PUBG Interactive Map - Starting Server
echo ============================================
echo.

REM Check if Node.js is available
where node >nul 2>nul
if %errorlevel% equ 0 goto run_node

REM Check if Python is available
where python >nul 2>nul
if %errorlevel% equ 0 goto run_python

goto run_fallback


:run_node
echo [INFO] Starting development server with API proxy...
echo [INFO] Open http://localhost:8080 in your browser
echo [INFO] API proxy: /api/* -^> api-v3.pubgmap.io/*
echo [INFO] Press Ctrl+C to stop the server
echo.
REM Capture stderr so we can tell a port conflict from a normal Ctrl+C exit
node server.js 2>"%ERRLOG%"
if exist "%ERRLOG%" type "%ERRLOG%"
findstr /C:"EADDRINUSE" "%ERRLOG%" >nul 2>nul
if %errorlevel% neq 0 goto node_done
echo.
echo [WARN] Port 8080 is in use, retrying on port 3000...
echo [INFO] Open http://localhost:3000 in your browser
echo.
set PORT=3000
node server.js
:node_done
del "%ERRLOG%" >nul 2>nul
pause
exit /b


:run_python
echo [INFO] Python detected. Starting development server...
echo [INFO] Open http://localhost:8000 in your browser
echo [INFO] NOTE: Python server has no API proxy. Layers may not load.
echo [INFO] For full functionality, install Node.js and use node server.js
echo.
python -m http.server 8000
pause
exit /b


:run_fallback
echo [INFO] No Node.js or Python found. Opening index.html directly...
echo [INFO] NOTE: Opening directly has no API proxy. Layers may not load.
echo [INFO] For full functionality, install Node.js and run: node server.js
start "" "index.html"
pause
