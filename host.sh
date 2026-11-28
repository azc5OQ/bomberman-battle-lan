#!/usr/bin/env bash
set -eu
if (( $# > 1 ))
then
    echo "Usage: ./host.sh [port]" >&2
    exit 1
fi
case "$(uname -s)" in
    Linux) platform=linux ;;
    Darwin) platform=mac ;;
    *) echo "On Windows, run host.bat." >&2; exit 1 ;;
esac
exec bash "$(dirname "$0")/lan/tools/build-unix.sh" "$platform" host "${1:-auto}"
