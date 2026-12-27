@echo off
setlocal enabledelayedexpansion
title ALauncher - Setup
cd /d "%~dp0"

:: Fast silent launch path: if already set up, spawn windowless pythonw.exe and close CMD immediately!
if exist ".venv\Scripts\pythonw.exe" if exist ".venv\Lib\site-packages\uvicorn" if exist ".venv\Lib\site-packages\fastapi" if exist "frontend\dist\index.html" (
    start "" ".venv\Scripts\pythonw.exe" -m backend.web_launcher
    exit /b 0
)

echo ============================================================
echo   ALauncher - First-Time Setup
echo ============================================================

:: 1. Locate Python 3.10+
where.exe python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python 3.10+ was not found on your PATH.
    echo Download Python from https://www.python.org/downloads/ and check "Add Python to PATH".
    pause
    exit /b 1
)

:: 2. Create virtual environment on first launch
if not exist ".venv\Scripts\python.exe" (
    echo [Setup] Creating isolated Python virtual environment (.venv^)...
    python -m venv .venv
    if errorlevel 1 (
        echo [ERROR] Failed to create virtual environment.
        pause
        exit /b 1
    )
)

set "VENV_PY=.venv\Scripts\python.exe"
set "VENV_PYW=.venv\Scripts\pythonw.exe"

:: 3. Install/sync backend dependencies if needed
"%VENV_PY%" -c "import fastapi, uvicorn, psutil, httpx, tomlkit, yaml" >nul 2>&1
if errorlevel 1 (
    echo [Setup] Installing Python dependencies from requirements.txt...
    "%VENV_PY%" -m pip install --upgrade pip >nul
    "%VENV_PY%" -m pip install -r requirements.txt
    if errorlevel 1 (
        echo [ERROR] Failed to install Python dependencies.
        pause
        exit /b 1
    )
)

:: 4. Build frontend automatically if dist/index.html is missing
if not exist "frontend\dist\index.html" (
    echo [Setup] Building web UI (first-time setup^)...
    where.exe npm >nul 2>&1
    if errorlevel 1 (
        if exist "C:\Program Files\nodejs\npm.cmd" (
            set "PATH=C:\Program Files\nodejs;!PATH!"
        ) else (
            echo [ERROR] Node.js (npm^) is required to build the frontend on first run.
            echo Install Node.js LTS from https://nodejs.org/ and re-run start-alauncher.bat.
            pause
            exit /b 1
        )
    )
    pushd frontend
    call npm install
    if errorlevel 1 (
        popd
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
    call npm run build
    if errorlevel 1 (
        popd
        echo [ERROR] Frontend build failed.
        pause
        exit /b 1
    )
    popd
)

:: 5. Launch ALauncher silently in the background (no terminal window!) and open browser
if exist "%VENV_PYW%" (
    start "" "%VENV_PYW%" -m backend.web_launcher
    exit /b 0
)

where.exe pythonw >nul 2>&1
if not errorlevel 1 (
    start "" pythonw -m backend.web_launcher
    exit /b 0
)

:: Fallback if pythonw is unavailable: launch hidden via PowerShell
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -WindowStyle Hidden -FilePath '%CD%\%VENV_PY%' -ArgumentList '-m','backend.web_launcher'"
exit /b 0
