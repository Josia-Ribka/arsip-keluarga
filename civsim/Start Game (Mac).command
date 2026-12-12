#!/bin/bash
# Double-click this file to start Aldermoor.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  Node.js is not installed yet."
  echo "  Your browser will now open the Node.js download page."
  echo "  Install the \"LTS\" version, then double-click this file again."
  echo ""
  open "https://nodejs.org/"
  read -r -p "  Press Enter to close this window."
  exit 0
fi
if [ ! -d node_modules ]; then
  echo ""
  echo "  First start: downloading the game's parts. This takes a minute or two..."
  echo ""
  if ! npm install; then
    echo ""
    echo "  Something went wrong while downloading. Check your internet connection and try again."
    read -r -p "  Press Enter to close this window."
    exit 1
  fi
fi
echo ""
echo "  Starting Aldermoor... your browser will open in a moment."
echo "  Keep this window open while you play. Close it to stop the game."
echo ""
npm run dev -- --open
