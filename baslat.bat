@echo off
title PalanTelex - The Eye of Flight Ops
color 0B
cd /d "%~dp0"

echo ======================================================================
echo       PalanTelex (v1.0)
echo       The Eye of Flight Ops
echo ======================================================================
echo.

set "PYTHON_CMD="

if exist "%LOCALAPPDATA%\Python\pythoncore-3.14-64\python.exe" (
    set "PYTHON_CMD=%LOCALAPPDATA%\Python\pythoncore-3.14-64\python.exe"
    goto :RUN_APP
)

where py >nul 2>&1
if %ERRORLEVEL% equ 0 (
    set "PYTHON_CMD=py -3"
    goto :RUN_APP
)

where python >nul 2>&1
if %ERRORLEVEL% equ 0 (
    set "PYTHON_CMD=python"
    goto :RUN_APP
)

echo [ERROR] Python was not found!
echo Please ensure Python 3.10+ is installed on your system.
pause
exit /b 1

:RUN_APP
echo [OK] Python detected: %PYTHON_CMD%
echo [OK] Starting PalanTelex server and opening web browser...
echo.

"%PYTHON_CMD%" run.py

if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERROR] Application terminated unexpectedly.
    pause
)
