#!/usr/bin/env bash
set -euo pipefail
platform=$1
action=${2:-apk}
port=${3:-auto}
if [[ "$action" == host && "$port" != auto ]]
then
    if [[ ! "$port" =~ ^[0-9]{1,5}$ ]] || (( 10#$port > 65535 ))
    then
        echo "Choose a port from 0 to 65535. For example: ./host.sh 8090" >&2
        exit 1
    fi
fi
project=$(cd "$(dirname "$0")/.." && pwd)
root=$(dirname "$project")
cache=${BOMBERMAN_TOOLS:-"${XDG_CACHE_HOME:-$HOME/.cache}/bomberman-lan"}
mkdir -p "$cache"

checksum()
{
    if command -v sha256sum >/dev/null
    then
        sha256sum "$1" | cut -d ' ' -f 1
    else
        shasum -a 256 "$1" | cut -d ' ' -f 1
    fi
}

download()
{
    local url=$1 path=$2 sha=$3
    if [[ ! -f "$path" || "$(checksum "$path")" != "$sha" ]]
    then
        curl --fail --location --retry 3 --output "$path.part" "$url"
        if [[ "$(checksum "$path.part")" != "$sha" ]]
        then
            echo "Checksum failed for $path" >&2
            exit 1
        fi
        mv -f "$path.part" "$path"
    fi
}

case "$platform/$(uname -m)" in
    linux/x86_64)
        arch=x64
        jdk_sha=bb8a93f9ae6e7a693b2b721e85dbeff26ae1a77447985a8d7afcdd9c7cf6222e
        sdk_os=linux
        sdk_sha=4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583
        ;;
    linux/aarch64|linux/arm64)
        if [[ "$action" != host ]]
        then
            echo "Building an Android APK on Linux requires an x86_64 machine." >&2
            exit 1
        fi
        arch=aarch64
        jdk_sha=8c72816a6b308842d5ed1f13e5826b69c567da4784f7238d7e800efa71fe54b1
        ;;
    mac/x86_64)
        arch=x64
        jdk_sha=1b5eff1741bb83d32e2e19aade71452bb42e40f047c01d3e178d438304c9a26d
        sdk_os=mac_x86_64
        sdk_sha=c5a6378ab5cf7e0d5701921405115befff13e9ff7417fb588389338f8bd050f3
        ;;
    mac/arm64)
        arch=aarch64
        jdk_sha=48067f2b7c958ed104a9d8a5749be7d25220b0a356b4d2d1bcfaab3e16ad0b14
        sdk_os=mac_arm64
        sdk_sha=835b62a26162b229b441d1f6d4680383815a270809eb33522c0d480fa5002c4e
        ;;
    *)
        echo "Supported systems are 64-bit Linux and Intel or Apple Silicon macOS." >&2
        exit 1
        ;;
esac

if [[ ! -x "${JAVA_HOME:-/nonexistent}/bin/javac" ]] || ! grep -Eq '^JAVA_VERSION="(17|18|19|20|21|22|23)(\.|")' "$JAVA_HOME/release"
then
    jdk="$cache/jdk-21.0.13.1+2"
    export JAVA_HOME="$jdk"
    if [[ "$platform" == mac ]]
    then
        export JAVA_HOME="$jdk/Contents/Home"
    fi
    if [[ ! -x "$JAVA_HOME/bin/javac" ]]
    then
        name="OpenJDK21U-jdk_${arch}_${platform}_hotspot_21.0.13.1_2.tar.gz"
        download "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/$name" "$cache/$name" "$jdk_sha"
        mkdir -p "$jdk"
        tar -xzf "$cache/$name" -C "$jdk" --strip-components=1
    fi
fi
export PATH="$JAVA_HOME/bin:$PATH"
if [[ "$action" == host ]]
then
    desktop="$project/desktop"
    bash "$project/gradlew" -p "$desktop" installDist --console=plain
    exec "$JAVA_HOME/bin/java" -cp "$desktop/build/install/desktop/lib/*" game.bomberman.lan.Desktop "$port" "$project/assets" 2
fi
export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$cache/android-sdk}}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
if [[ ! -f "$ANDROID_HOME/platforms/android-36/android.jar" || ! -x "$ANDROID_HOME/build-tools/35.0.0/aapt2" || ! -x "$ANDROID_HOME/platform-tools/adb" ]]
then
    manager="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
    if [[ ! -x "$manager" ]]
    then
        name="commandlinetools-${sdk_os}-15859902_latest.zip"
        download "https://dl.google.com/android/repository/$name" "$cache/$name" "$sdk_sha"
        manager="$cache/cli-$sdk_os/cmdline-tools/bin/sdkmanager"
        if [[ ! -x "$manager" ]]
        then
            mkdir -p "$cache/cli-$sdk_os"
            if command -v unzip >/dev/null
            then
                unzip -oq "$cache/$name" -d "$cache/cli-$sdk_os"
            else
                (cd "$cache/cli-$sdk_os" && "$JAVA_HOME/bin/jar" xf "$cache/$name")
                chmod +x "$cache/cli-$sdk_os"/cmdline-tools/bin/*
            fi
            chmod +x "$manager"
        fi
    fi
    mkdir -p "$ANDROID_HOME"
    for attempt in 1 2 3
    do
        "$manager" "--sdk_root=$ANDROID_HOME" platform-tools 'platforms;android-36' 'build-tools;35.0.0' || true
        if [[ -f "$ANDROID_HOME/platforms/android-36/android.jar" && -x "$ANDROID_HOME/build-tools/35.0.0/aapt2" && -x "$ANDROID_HOME/platform-tools/adb" ]]
        then
            break
        fi
        echo "SDK installation attempt $attempt did not complete."
    done
    if [[ ! -f "$ANDROID_HOME/platforms/android-36/android.jar" || ! -x "$ANDROID_HOME/build-tools/35.0.0/aapt2" || ! -x "$ANDROID_HOME/platform-tools/adb" ]]
    then
        echo "The Android SDK installation did not finish. Review the download and license messages above." >&2
        exit 1
    fi
fi
cd "$project"
bash ./gradlew :app:assembleDebug --console=plain
cp app/build/outputs/apk/debug/app-debug.apk "$root/bomberman-server.apk"
echo "Built $root/bomberman-server.apk"
