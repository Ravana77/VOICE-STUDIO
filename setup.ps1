# Voice Studio - first-time setup for Windows.
#
# Creates a project-local Python environment (.venv) and builds the interface.
# Everything stays inside this folder. Nothing is installed system-wide.
#
# Needs: Python 3.10-3.12 and Node.js 20+ already installed.
# Run:   powershell -ExecutionPolicy Bypass -File .\setup.ps1
#
# Add the speech engine (PyTorch with CUDA plus F5-TTS, about 3 GB of packages):
#        powershell -ExecutionPolicy Bypass -File .\setup.ps1 -SpeechEngine
# Options: -Cuda cu126 (default) or cu128, or -CpuOnly for computers without an
# NVIDIA graphics card. The model itself is fetched by .\download-model.ps1.

param(
    [switch]$SpeechEngine,
    [ValidateSet('cu126', 'cu128')][string]$Cuda = 'cu126',
    [switch]$CpuOnly
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Fail($msg) { Write-Host "Setup stopped: $msg" -ForegroundColor Red; exit 1 }

$py = Get-Command py -ErrorAction SilentlyContinue
if ($py) { $python = 'py'; $pyArgs = @('-3') } else {
    $p = Get-Command python -ErrorAction SilentlyContinue
    if (-not $p) { Fail "Python was not found. Install Python 3.11 from python.org, then run this again." }
    $python = 'python'; $pyArgs = @()
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Fail "Node.js was not found. Install Node.js LTS from nodejs.org, then run this again." }

if (-not (Test-Path .venv)) {
    Write-Host "Creating Python environment in .venv ..."
    & $python @pyArgs -m venv .venv
}
Write-Host "Installing Python packages into .venv ..."
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt

if ($SpeechEngine) {
    if ($CpuOnly) {
        Write-Host "Installing PyTorch (processor only) into .venv ..."
        & .\.venv\Scripts\python.exe -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
    } else {
        Write-Host "Installing PyTorch with CUDA ($Cuda) into .venv. This is a large download ..."
        & .\.venv\Scripts\python.exe -m pip install torch torchaudio --index-url "https://download.pytorch.org/whl/$Cuda"
    }
    if ($LASTEXITCODE -ne 0) { Fail "PyTorch didn't install. See the messages above." }
    Write-Host "Installing F5-TTS into .venv ..."
    & .\.venv\Scripts\python.exe -m pip install -r backend\requirements-engine.txt
    if ($LASTEXITCODE -ne 0) { Fail "F5-TTS didn't install. See the messages above." }
    & .\.venv\Scripts\python.exe -c "import torch; print('PyTorch', torch.__version__, '| CUDA available:', torch.cuda.is_available(), '|', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'no GPU')"
}

Write-Host "Building the interface ..."
Push-Location frontend
npm ci
npm run build
Pop-Location

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
    Write-Host "Note: ffmpeg was not found. Voice Studio needs it to read recordings and make MP3 files." -ForegroundColor Yellow
    Write-Host "      Install it with: winget install Gyan.FFmpeg   (then open a new PowerShell window)" -ForegroundColor Yellow
}
if ($SpeechEngine) { Write-Host "Next, fetch the speech model once with: .\download-model.ps1" -ForegroundColor Green }
Write-Host "Setup finished. Start Voice Studio with: .\start.ps1" -ForegroundColor Green
