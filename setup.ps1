# Voice Studio - first-time setup for Windows.
#
# Creates a project-local Python environment (.venv) and builds the interface.
# Everything stays inside this folder. Nothing is installed system-wide and no
# speech model is downloaded by this script.
#
# Needs: Python 3.10-3.12 and Node.js 20+ already installed.
# Run:   powershell -ExecutionPolicy Bypass -File .\setup.ps1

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

Write-Host "Building the interface ..."
Push-Location frontend
npm ci
npm run build
Pop-Location

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
    Write-Host "Note: ffmpeg was not found. It's needed from the voice recording step onwards." -ForegroundColor Yellow
}
Write-Host "Setup finished. Start Voice Studio with: .\start.ps1" -ForegroundColor Green
