# Voice Studio - start the app and open it in your browser.
# Run: powershell -ExecutionPolicy Bypass -File .\start.ps1 [-NoBrowser]
param([switch]$NoBrowser)

Set-Location $PSScriptRoot
$venvPy = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy)) {
    Write-Host "Voice Studio isn't set up yet. Run .\setup.ps1 -SpeechEngine first." -ForegroundColor Yellow
    exit 1
}
$port = if ($env:VOICE_STUDIO_PORT) { [int]$env:VOICE_STUDIO_PORT } else { 8750 }
$url = "http://127.0.0.1:$port"

# Already running? Just open it.
try {
    $health = Invoke-RestMethod "$url/api/health" -TimeoutSec 2
    if ($health.status -eq 'ok') {
        Write-Host "Voice Studio is already running at $url"
        if (-not $NoBrowser) { Start-Process $url }
        exit 0
    }
} catch { }

$env:PYTHONPATH = Join-Path $PSScriptRoot 'backend'
$env:PYTHONIOENCODING = 'utf-8'
$env:PYTHONUTF8 = '1'
$extra = @()
if ($NoBrowser) { $extra += '--no-browser' }
Write-Host "Starting Voice Studio at $url  (close this window, or press Ctrl+C, to stop it)"
& $venvPy -m voice_studio @extra
