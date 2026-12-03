# Builds the vaultnote Android debug APK (and optionally installs/runs it on the
# test device). Capacitor 9 / AGP 9 compile with Java 21, so JDK 21 is required
# even when the system JAVA_HOME points at 17.
#
#   .\scripts\build-debug.ps1                  # assembleDebug only
#   .\scripts\build-debug.ps1 -Install         # + adb install -r
#   .\scripts\build-debug.ps1 -Install -Run    # + am start
#
# Env overrides: VAULTNOTE_JDK, ANDROID_HOME, VAULTNOTE_DEVICE.

[CmdletBinding()]
param(
  [switch]$Install,
  [switch]$Run,
  [string]$Device = $env:VAULTNOTE_DEVICE
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$androidDir = Join-Path $root 'android'
$apk = Join-Path $androidDir 'app\build\outputs\apk\debug\app-debug.apk'
if (-not $Device) { $Device = 'R58NB3CSQNH' }

function Resolve-Jdk21 {
  $candidates = @()
  if ($env:VAULTNOTE_JDK) { $candidates += $env:VAULTNOTE_JDK }
  foreach ($base in @("$env:LOCALAPPDATA\jdks", 'C:\Program Files\Eclipse Adoptium', 'C:\Program Files\Java')) {
    if (Test-Path $base) {
      $candidates += (Get-ChildItem $base -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^(jdk|jdk-)?21' } | ForEach-Object { $_.FullName })
    }
  }
  foreach ($c in $candidates) {
    if (Test-Path (Join-Path $c 'bin\java.exe')) { return $c }
  }
  throw 'JDK 21 not found. Install Temurin 21 and set VAULTNOTE_JDK (or JAVA_HOME) to it.'
}

function Resolve-Sdk {
  $localProps = Join-Path $androidDir 'local.properties'
  if ($env:ANDROID_HOME -and (Test-Path $env:ANDROID_HOME)) { return $env:ANDROID_HOME }
  if (Test-Path $localProps) {
    $line = Select-String -Path $localProps -Pattern '^sdk\.dir=' | Select-Object -First 1
    if ($line) { return ($line.Line -replace '^sdk\.dir=', '' -replace '\\\\', '\') }
  }
  if (Test-Path 'C:\Android\Sdk') { return 'C:\Android\Sdk' }
  throw 'Android SDK not found. Set ANDROID_HOME or android/local.properties sdk.dir.'
}

$env:JAVA_HOME = Resolve-Jdk21
$env:ANDROID_HOME = Resolve-Sdk
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
Write-Host "JAVA_HOME    = $env:JAVA_HOME"
Write-Host "ANDROID_HOME = $env:ANDROID_HOME"

# Gradle writes javac notes to stderr; PowerShell 5.1 turns native stderr into a
# terminating error when $ErrorActionPreference is Stop, which kills the script
# while the daemon keeps building. Start-Process inherits the console instead of a
# pipe (a pipe stays open because the Gradle daemon inherits the handle), so the
# exit code is reliable and output still streams live.
function Invoke-Native {
  param([string]$FilePath, [string[]]$Arguments, [string]$WorkDir = (Get-Location).Path)
  $p = Start-Process -FilePath $FilePath -ArgumentList $Arguments -WorkingDirectory $WorkDir -NoNewWindow -Wait -PassThru
  return $p.ExitCode
}

$code = Invoke-Native -FilePath (Join-Path $androidDir 'gradlew.bat') -Arguments 'assembleDebug' -WorkDir $androidDir
if ($code -ne 0) { throw "gradlew assembleDebug failed (exit $code)" }

if (-not (Test-Path $apk)) { throw "APK missing at $apk" }
$apkInfo = Get-Item $apk
Write-Host ("APK          = {0} ({1:N1} MB)" -f $apkInfo.FullName, ($apkInfo.Length / 1MB))

if ($Install) {
  if ((Invoke-Native -FilePath 'adb' -Arguments @('-s', $Device, 'install', '-r', $apk)) -ne 0) {
    throw 'adb install failed'
  }
}
if ($Run) {
  if ((Invoke-Native -FilePath 'adb' -Arguments @('-s', $Device, 'shell', 'am', 'start', '-n', 'app.vaultnote/.MainActivity')) -ne 0) {
    throw 'adb am start failed'
  }
}
