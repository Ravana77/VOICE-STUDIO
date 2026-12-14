# Voice Studio - first-time setup for Windows.
#
# Creates a project-local Python environment (.venv) and builds the interface.
# Everything stays inside this folder. Nothing is installed system-wide, except
# ffmpeg if it's missing and you agree when asked.
#
# Needs: Python 3.10 to 3.13. Node.js only when the interface isn't prebuilt.
# Run:   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -SpeechEngine
#
# -SpeechEngine  also installs PyTorch and F5-TTS (about 3 GB of packages)
# -Cuda cu126    CUDA build for NVIDIA cards (default cu126; cu128 also offered)
# -CpuOnly       PyTorch without CUDA, for computers without an NVIDIA card
# -Yes           answer yes to questions (used for automated tests)
# Speech models are fetched afterwards with .\download-model.ps1 or from Settings.

param(
    [switch]$SpeechEngine,
    [ValidateSet('cu126', 'cu128')][string]$Cuda = 'cu126',
    [switch]$CpuOnly,
    [switch]$Yes
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$venvPy = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'

function Fail($msg) { Write-Host "Setup stopped: $msg" -ForegroundColor Red; exit 1 }
function Step($msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }
function Quiet([scriptblock]$cmd) {
    # Run a probe whose error output doesn't matter (Windows PowerShell turns it into errors).
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { & $cmd 2>$null } catch { } finally { $ErrorActionPreference = $old }
}
function Run($what, [scriptblock]$cmd) {
    & $cmd
    if ($LASTEXITCODE -ne 0) { Fail "$what didn't finish. See the messages above." }
}

# --- Python 3.10 to 3.13 -----------------------------------------------------
Step "Looking for Python"
$python = $null; $pyArgs = @()
if (Get-Command py -ErrorAction SilentlyContinue) {
    foreach ($v in '3.11', '3.12', '3.10', '3.13') {
        $global:LASTEXITCODE = 1
        Quiet { & py "-$v" -c "import sys" }
        if ($LASTEXITCODE -eq 0) { $python = 'py'; $pyArgs = @("-$v"); break }
    }
}
if (-not $python -and (Get-Command python -ErrorAction SilentlyContinue)) {
    $ok = Quiet { & python -c "import sys; print(int((3, 10) <= sys.version_info[:2] <= (3, 13)))" }
    if ($ok -eq '1') { $python = 'python' }
}
if (-not $python) {
    Fail "Python 3.10 to 3.13 was not found. Install Python 3.11 (winget install Python.Python.3.11, or python.org), then run this again."
}
Write-Host ("Using " + (& $python @pyArgs --version))

# --- Python environment ------------------------------------------------------
if (-not (Test-Path $venvPy)) {
    Step "Creating the Python environment in .venv"
    Run "Creating .venv" { & $python @pyArgs -m venv .venv }
}
Step "Installing Voice Studio's Python packages"
Run "pip upgrade" { & $venvPy -m pip install --upgrade pip --quiet }
Run "Package install" { & $venvPy -m pip install -r backend\requirements.txt }

if ($SpeechEngine) {
    $hasNvidia = [bool](Get-Command nvidia-smi -ErrorAction SilentlyContinue)
    if (-not $CpuOnly -and -not $hasNvidia) {
        Write-Host "No NVIDIA graphics driver was found, so PyTorch is installed for the processor only." -ForegroundColor Yellow
        $CpuOnly = $true
    }
    if ($CpuOnly) {
        Step "Installing PyTorch (processor only)"
        Run "PyTorch install" { & $venvPy -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu }
    } else {
        Step "Installing PyTorch with CUDA ($Cuda). This is a large download"
        Run "PyTorch install" { & $venvPy -m pip install torch torchaudio --index-url "https://download.pytorch.org/whl/$Cuda" }
    }
    Step "Installing F5-TTS"
    Run "F5-TTS install" { & $venvPy -m pip install -r backend\requirements-engine.txt }
    Run "PyTorch check" { & $venvPy -c "import torch, f5_tts; ok = torch.cuda.is_available(); print('PyTorch', torch.__version__, '| graphics card:', torch.cuda.get_device_name(0) if ok else 'not used')" }
}

# --- Interface -------------------------------------------------------------------
if (Test-Path frontend\dist\index.html) {
    Write-Host "`nThe interface is already built."
} else {
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        Fail "Node.js was not found, and this copy has no prebuilt interface. Install Node.js LTS (winget install OpenJS.NodeJS.LTS), then run this again."
    }
    Step "Building the interface"
    Push-Location frontend
    try {
        Run "npm install" { npm ci }
        Run "Interface build" { npm run build }
    } finally { Pop-Location }
}

# --- ffmpeg ------------------------------------------------------------------------
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue) -or -not (Get-Command ffprobe -ErrorAction SilentlyContinue)) {
    Write-Host "`nffmpeg was not found. Voice Studio needs it to read recordings and make MP3 files." -ForegroundColor Yellow
    $answer = if ($Yes) { 'y' } else { Read-Host "Install it now with winget (Gyan.FFmpeg)? [y/N]" }
    if ($answer -match '^(y|yes)$' -and (Get-Command winget -ErrorAction SilentlyContinue)) {
        winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
        Write-Host "Close this window and open a new PowerShell window so ffmpeg is found." -ForegroundColor Yellow
    } else {
        Write-Host "You can install it later with: winget install Gyan.FFmpeg" -ForegroundColor Yellow
    }
}

Write-Host "`nSetup finished." -ForegroundColor Green
if ($SpeechEngine) { Write-Host "Next, fetch the English model once:  .\download-model.ps1" -ForegroundColor Green }
Write-Host "Start Voice Studio:  .\start.ps1   (or double-click 'Voice Studio.cmd')" -ForegroundColor Green
