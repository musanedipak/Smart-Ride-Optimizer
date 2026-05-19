@echo off
title SmartRide Optimizer — Setup
color 0A

echo.
echo  ╔══════════════════════════════════════╗
echo  ║   Smart Ride Sharing Optimizer       ║
echo  ║   DSAA Project — Pune Road Network   ║
echo  ╚══════════════════════════════════════╝
echo.

cd /d %~dp0

:: ─────────────────────────────────────────────
:: STEP 1: Check g++ compiler
:: ─────────────────────────────────────────────
echo [1/4] Checking g++ compiler...
g++ --version >nul 2>&1
IF ERRORLEVEL 1 (
    echo.
    echo  ERROR: g++ compiler not found!
    echo  Please install MinGW-w64 from:
    echo    https://winlibs.com
    echo  Then add it to your PATH and retry.
    echo.
    pause
    exit /b 1
)
echo       g++ found. OK.
echo.

:: ─────────────────────────────────────────────
:: Check required source files exist
:: ─────────────────────────────────────────────
IF NOT EXIST ride.cpp (
    echo  ERROR: ride.cpp not found in this directory!
    pause
    exit /b 1
)
IF NOT EXIST Server.js (
    echo  ERROR: Server.js not found in this directory!
    pause
    exit /b 1
)
IF NOT EXIST index.html (
    echo  ERROR: index.html not found in this directory!
    pause
    exit /b 1
)

:: ─────────────────────────────────────────────
:: STEP 2: Compile C++ backend
:: ─────────────────────────────────────────────
echo [2/4] Compiling ride.cpp...
echo.

g++ -O2 -std=c++17 -o ride.exe ride.cpp

IF ERRORLEVEL 1 (
    echo.
    echo  ERROR: Compilation failed!
    echo  Check ride.cpp for syntax errors.
    echo.
    pause
    exit /b 1
)

echo  ride.exe compiled successfully!
echo.

:: ─────────────────────────────────────────────
:: STEP 3: Check Node.js
:: ─────────────────────────────────────────────
echo [3/4] Checking Node.js...
node --version >nul 2>&1
IF ERRORLEVEL 1 (
    echo.
    echo  ERROR: Node.js not found!
    echo  Download from: https://nodejs.org
    echo.
    pause
    exit /b 1
)
echo       Node.js found. OK.
echo.

:: ─────────────────────────────────────────────
::  Kill any existing server on port 3000
:: ─────────────────────────────────────────────
echo       Freeing port 3000...
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":3000 " ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F >nul 2>&1
)
timeout /t 1 /nobreak >nul

:: ─────────────────────────────────────────────
:: STEP 4: Start server + open browser
:: ─────────────────────────────────────────────
echo [4/4] Starting Node.js server...
start "SmartRide Server" cmd /k "node Server.js"

:: Wait for server to initialize
timeout /t 2 /nobreak >nul

echo       Opening browser...
start http://localhost:3000

echo.
echo  ╔══════════════════════════════════════╗
echo  ║  Server running at localhost:3000    ║
echo  ║  Keep the server window open.        ║
echo  ║  Close it to stop the server.        ║
echo  ╚══════════════════════════════════════╝
echo.
pause
