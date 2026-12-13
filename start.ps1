# Voice Studio - start the app and open it in your browser.
# Run: powershell -ExecutionPolicy Bypass -File .\start.ps1
Set-Location $PSScriptRoot
if (-not (Test-Path .\.venv\Scripts\python.exe)) {
    Write-Host "Voice Studio isn't set up yet. Run .\setup.ps1 first." -ForegroundColor Yellow
    exit 1
}
$env:PYTHONPATH = Join-Path $PSScriptRoot 'backend'
& .\.venv\Scripts\python.exe -m voice_studio
