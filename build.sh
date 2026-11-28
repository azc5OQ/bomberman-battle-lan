#!/usr/bin/env bash
case "$(uname -s)" in
    Darwin) exec bash "$(dirname "$0")/build-android-apk-on-mac.sh" ;;
    Linux) exec bash "$(dirname "$0")/build-android-apk-on-linux.sh" ;;
    *) echo "Run build-android-apk-on-windows.bat on Windows." >&2; exit 1 ;;
esac
