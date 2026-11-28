#!/usr/bin/env bash
case "$(uname -s)" in
    Darwin) exec bash "$(dirname "$0")/build-mac.sh" ;;
    Linux) exec bash "$(dirname "$0")/build-linux.sh" ;;
    *) echo "Run build-windows.bat on Windows." >&2; exit 1 ;;
esac
