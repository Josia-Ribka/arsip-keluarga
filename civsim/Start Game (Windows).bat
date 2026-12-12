@echo off
title Aldermoor - starting the game
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed yet.
  echo  Your browser will now open the Node.js download page.
  echo  Install the "LTS" version, then double-click this file again.
  echo.
  start https://nodejs.org/
  pause
  exit /b
)
if not exist node_modules (
  echo.
  echo  First start: downloading the game's parts. This takes a minute or two...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo  Something went wrong while downloading. Check your internet connection and try again.
    pause
    exit /b
  )
)
echo.
echo  Starting Aldermoor... your browser will open in a moment.
echo  Keep this window open while you play. Close it to stop the game.
echo.
call npm run dev -- --open
pause
