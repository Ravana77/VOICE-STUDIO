# Voice Studio - download the F5-TTS speech model (about 1.4 GB) into .\models.
# Run once, with internet:  powershell -ExecutionPolicy Bypass -File .\download-model.ps1
# Generating speech afterwards works offline.

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path .\.venv\Scripts\python.exe)) {
    Write-Host "Run .\setup.ps1 -SpeechEngine first." -ForegroundColor Red; exit 1
}
$env:PYTHONPATH = "backend"
& .\.venv\Scripts\python.exe -m voice_studio.models download f5-en
exit $LASTEXITCODE
