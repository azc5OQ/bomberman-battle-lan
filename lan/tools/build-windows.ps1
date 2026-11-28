param(
    [switch]$DesktopHost,
    [string]$Port = 'auto'
)

$ErrorActionPreference = 'Stop'
$env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
if ($DesktopHost -and $Port -cne 'auto' -and ($Port -notmatch '^[0-9]{1,5}$' -or [int]$Port -gt 65535))
{
    throw 'Choose a port from 0 to 65535. For example: host.bat 8090'
}
$project = Split-Path -Parent $PSScriptRoot
$projectRoot = Split-Path -Parent $project
$cache = $env:BOMBERMAN_TOOLS
if (!$cache)
{
    $cache = Join-Path $env:LOCALAPPDATA 'BombermanLAN\toolchain'
}
New-Item -ItemType Directory -Force -Path $cache | Out-Null

function Get-Archive($url, $name, $digest)
{
    $archive = Join-Path $cache $name
    if (!(Test-Path -LiteralPath $archive) -or (Get-FileHash $archive).Hash -ne $digest)
    {
        Write-Host "Downloading $name"
        $part = "$archive.part"
        & curl.exe --fail --location --retry 3 --output $part $url
        if ($LASTEXITCODE -ne 0 -or (Get-FileHash $part).Hash -ne $digest)
        {
            throw "Download or checksum failed for $name"
        }
        Move-Item -Force -LiteralPath $part -Destination $archive
    }
    return $archive
}

function Test-Jdk($location)
{
    if (!$location -or !(Test-Path -LiteralPath (Join-Path $location 'bin\javac.exe')) -or
        !(Test-Path -LiteralPath (Join-Path $location 'bin\java.exe')) -or
        !(Test-Path -LiteralPath (Join-Path $location 'release')))
    {
        return $false
    }
    $release = Get-Content -LiteralPath (Join-Path $location 'release') -Raw
    return $release -match '(?m)^JAVA_VERSION="(?:17|18|19|20|21|22|23)(?:\.|")'
}

if (!(Test-Jdk $env:JAVA_HOME))
{
    $env:JAVA_HOME = Join-Path $cache 'jdk-21.0.13.1+2'
    if (!(Test-Jdk $env:JAVA_HOME))
    {
        $name = 'OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip'
        $url = "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/$name"
        $zip = Get-Archive $url $name 'bbebea1469996b276683c9299c227b294f85c847039c82633218186a4ad4fbf2'
        Expand-Archive -LiteralPath $zip -DestinationPath $cache -Force
    }
}
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
if ($DesktopHost)
{
    $desktop = Join-Path $project 'desktop'
    & (Join-Path $project 'gradlew.bat') -p $desktop installDist --console=plain
    if ($LASTEXITCODE -ne 0)
    {
        throw 'The desktop host could not be built. See the Gradle output above.'
    }
    & (Join-Path $env:JAVA_HOME 'bin\java.exe') -cp "$desktop\build\install\desktop\lib\*" game.bomberman.lan.Desktop $Port "$project\assets" 2
    exit $LASTEXITCODE
}
if (!$env:ANDROID_HOME)
{
    $env:ANDROID_HOME = $env:ANDROID_SDK_ROOT
}
if (!$env:ANDROID_HOME)
{
    $env:ANDROID_HOME = Join-Path $cache 'android-sdk'
}
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$sdk = $env:ANDROID_HOME
if (!(Test-Path "$sdk\platforms\android-36\android.jar") -or !(Test-Path "$sdk\build-tools\35.0.0\aapt2.exe") -or !(Test-Path "$sdk\platform-tools\adb.exe"))
{
    $manager = Join-Path $sdk 'cmdline-tools\latest\bin\sdkmanager.bat'
    if (!(Test-Path $manager))
    {
        $name = 'commandlinetools-win-15859902_latest.zip'
        $zip = Get-Archive "https://dl.google.com/android/repository/$name" $name '90ae805d20434428bffcb699c290860f19bb5f66a67e6b330067e3de801fb04a'
        $stage = Join-Path $cache 'android-cli-15859902'
        $manager = Join-Path $stage 'cmdline-tools\bin\sdkmanager.bat'
        if (!(Test-Path $manager))
        {
            Expand-Archive -LiteralPath $zip -DestinationPath $stage -Force
        }
    }
    New-Item -ItemType Directory -Force -Path $sdk | Out-Null
    for ($attempt = 1; $attempt -le 3; $attempt++)
    {
        & $manager "--sdk_root=$sdk" 'platform-tools' 'platforms;android-36' 'build-tools;35.0.0'
        $ready = (Test-Path "$sdk\platforms\android-36\android.jar") -and (Test-Path "$sdk\build-tools\35.0.0\aapt2.exe") -and (Test-Path "$sdk\platform-tools\adb.exe")
        if ($ready)
        {
            break
        }
        Write-Host "SDK installation attempt $attempt did not complete."
    }
    if (!$ready)
    {
        throw 'Android SDK installation did not finish. Review the download and license messages above.'
    }
}
Push-Location $project
try
{
    & .\gradlew.bat :app:assembleDebug --console=plain
    if ($LASTEXITCODE -ne 0)
    {
        throw 'Android build failed.'
    }
    Copy-Item -LiteralPath 'app\build\outputs\apk\debug\app-debug.apk' -Destination "$projectRoot\bomberman-server.apk" -Force
    Write-Host "Built $projectRoot\bomberman-server.apk"
}
finally
{
    Pop-Location
}
