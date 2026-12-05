param(
  [string]$Serial = $env:VAULTNOTE_DEVICE,
  [string]$Out = 'qa/android.png',
  [string]$Eval = $env:CDP_EVAL
)

$ErrorActionPreference = 'Stop'

if (-not $Serial) {
  $line = adb devices | Select-String '\sdevice$' | Select-Object -First 1
  if (-not $line) { throw 'No adb device in state=device' }
  $Serial = ($line.ToString() -split '\s+')[0]
}

$pidText = (adb -s $Serial shell pidof app.vaultnote) -join ''
$pidText = $pidText.Trim()
if (-not $pidText) { throw 'app.vaultnote is not running on the device' }

adb -s $Serial forward tcp:9223 "localabstract:webview_devtools_remote_$pidText" | Out-Null
Write-Host "forwarded $Serial pid=$pidText -> tcp:9223"

$env:CDP_PORT = '9223'
if ($Eval) { $env:CDP_EVAL = $Eval }

node scripts/qa-cdp.mjs $Out
