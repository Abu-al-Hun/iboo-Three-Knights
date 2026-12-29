@echo off
setlocal EnableExtensions
title Three Knights - Project Manager v2.0

set "PROJECT_NAME=Three Knights"
set "PROJECT_VERSION=2.0"
set "PROJECT_DESCRIPTION=Product Showcase and Management System"
set "PROJECT_STACK=Node.js, Express, EJS, HTML, CSS, JavaScript"
set "PROJECT_AUTHOR=Three Knights Team"

net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator privileges...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -ArgumentList '/admin' -Verb RunAs"
    exit /b
)

if /i "%~1"=="/admin" shift

:MENU
cls
echo ==================================================
echo                  %PROJECT_NAME%
echo                  PROJECT MANAGER
echo ==================================================
echo.
echo  Project       : %PROJECT_NAME%
echo  Version       : %PROJECT_VERSION%
echo  Description   : %PROJECT_DESCRIPTION%
echo  Technology    : %PROJECT_STACK%
echo  Project Path  : %~dp0
echo.
echo ==================================================
echo.
echo  [1] Full Installation and Run
echo  [2] Install Packages and Run
echo  [3] Run Project
echo  [4] Exit
echo.
echo ==================================================

choice /c 1234 /n /m "Select option: "

if errorlevel 4 exit /b 0
if errorlevel 3 goto RUN
if errorlevel 2 goto PACKAGES
if errorlevel 1 goto FULL

:FULL
cls
cd /d "%~dp0"

echo.
echo [%PROJECT_NAME% - Version %PROJECT_VERSION%]
echo.
echo [1/4] Checking Git...

where git >nul 2>&1
if errorlevel 1 (
    echo Installing Git...
    winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements --silent
    if errorlevel 1 goto ERROR
)

if exist "%ProgramFiles%\Git\cmd" set "PATH=%ProgramFiles%\Git\cmd;%PATH%"

git --version
if errorlevel 1 goto ERROR

echo.
echo [2/4] Checking Node.js...

where node >nul 2>&1
if errorlevel 1 (
    echo Installing Node.js LTS...
    winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements --silent
    if errorlevel 1 goto ERROR
)

if exist "%ProgramFiles%\nodejs" set "PATH=%ProgramFiles%\nodejs;%PATH%"

node --version
if errorlevel 1 goto ERROR

npm --version
if errorlevel 1 goto ERROR

echo.
echo [3/4] Installing packages...

if not exist "package.json" goto NO_PACKAGE

call npm install
if errorlevel 1 goto ERROR

echo.
echo [4/4] Starting %PROJECT_NAME%...

call npm start
goto END

:PACKAGES
cls
cd /d "%~dp0"

echo.
echo Installing project dependencies...

if not exist "package.json" goto NO_PACKAGE

call npm install
if errorlevel 1 goto ERROR

echo.
echo Starting %PROJECT_NAME%...

call npm start
goto END

:RUN
cls
cd /d "%~dp0"

echo.
echo Starting %PROJECT_NAME% directly...

if not exist "package.json" goto NO_PACKAGE

call npm start
goto END

:NO_PACKAGE
echo.
echo ERROR: package.json not found!
goto END

:ERROR
echo.
echo ==================================================
echo ERROR: An operation failed!
echo Check the error messages above.
echo ==================================================

:END
echo.
echo ==================================================
echo Project  : %PROJECT_NAME%
echo Version  : %PROJECT_VERSION%
echo ==================================================
echo.
echo Process finished.
echo.
pause
goto MENU