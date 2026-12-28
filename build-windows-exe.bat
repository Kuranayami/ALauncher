@echo off
setlocal enabledelayedexpansion
title Build ALauncher.exe (Windows 11)
cd /d "%~dp0"

echo ============================================================
echo   Building ALauncher.exe for Windows 11
echo ============================================================

tasklist /FI "IMAGENAME eq ALauncher.exe" 2>NUL | find /I /N "ALauncher.exe" >NUL
if "%ERRORLEVEL%"=="0" (
    echo [ERROR] ALauncher.exe is currently running!
    echo         Close ALauncher.exe first so dist\ALauncher.exe can be overwritten.
    pause
    exit /b 1
)

where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python 3.10+ is required on PATH.
    pause
    exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
    echo [1/4] Creating .venv...
    python -m venv .venv
)
set "VENV_PY=.venv\Scripts\python.exe"

echo [2/4] Installing desktop build dependencies...
"%VENV_PY%" -m pip install --upgrade pip >nul
"%VENV_PY%" -m pip install -r requirements-desktop.txt
if errorlevel 1 (
    echo [ERROR] Failed to install Python dependencies.
    pause
    exit /b 1
)

echo [3/4] Building frontend production bundle...
where npm >nul 2>&1
if errorlevel 1 (
    if exist "C:\Program Files\nodejs\npm.cmd" (
        set "PATH=C:\Program Files\nodejs;!PATH!"
    ) else (
        echo [ERROR] Node.js (npm) is required to build the frontend.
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

echo [4/4] Generating icon and compiling dist\ALauncher.exe...
"%VENV_PY%" desktop\generate_icon.py
"%VENV_PY%" -m PyInstaller --noconfirm --clean desktop\ALauncher.spec
if errorlevel 1 (
    echo [ERROR] PyInstaller build failed.
    pause
    exit /b 1
)

echo.
echo ============================================================
echo   SUCCESS! Built: dist\ALauncher.exe
echo   Double-click dist\ALauncher.exe to launch ALauncher!
echo ============================================================
pause
