# Voice Studio - download speech models into .\models (run once per model, with internet).
#   powershell -ExecutionPolicy Bypass -File .\download-model.ps1            # English (F5-TTS, about 1.4 GB)
#   powershell -ExecutionPolicy Bypass -File .\download-model.ps1 indicf5    # Tamil and Hindi (about 1.5 GB)
#   powershell -ExecutionPolicy Bypass -File .\download-model.ps1 dilu-si    # Sinhala standard voice, no cloning (about 65 MB)
# IndicF5 needs a free Hugging Face account and a read token; you'll be asked for it
# and it isn't saved. Generating speech afterwards works offline.
# The same downloads are also available from Settings inside the app.

param([ValidateSet('f5-en', 'indicf5', 'dilu-si')][string]$Engine = 'f5-en')

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path .\.venv\Scripts\python.exe)) {
    Write-Host "Run .\setup.ps1 -SpeechEngine first." -ForegroundColor Red; exit 1
}
$env:PYTHONPATH = "backend"
& .\.venv\Scripts\python.exe -m voice_studio.models download $Engine
exit $LASTEXITCODE
