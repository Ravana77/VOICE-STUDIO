# Voice Studio - hardware and software check (read-only)
#
# This script only READS information. It installs nothing, deletes nothing and
# changes no settings. It prints a report and saves it to hardware-report.txt
# next to this script.
#
# How to run (in PowerShell):
#   powershell -ExecutionPolicy Bypass -File .\scripts\check_hardware.ps1

$ErrorActionPreference = 'Continue'
$lines = New-Object System.Collections.Generic.List[string]
function Add-Line([string]$text) { $lines.Add($text); Write-Host $text }
function Find-Tool([string]$name) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { return $cmd.Source } else { return $null }
}

Add-Line "=== Voice Studio hardware check ==="
Add-Line ("Date: " + (Get-Date -Format 'yyyy-MM-dd HH:mm'))

# --- Operating system ---
try {
    $os = Get-CimInstance Win32_OperatingSystem
    Add-Line ("OS: " + $os.Caption + " (build " + $os.BuildNumber + ", " + $os.OSArchitecture + ")")
} catch { Add-Line "OS: could not read" }

# --- CPU and RAM ---
try {
    $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
    Add-Line ("CPU: " + $cpu.Name.Trim() + " | cores " + $cpu.NumberOfCores + " | threads " + $cpu.NumberOfLogicalProcessors)
} catch { Add-Line "CPU: could not read" }
try {
    $cs = Get-CimInstance Win32_ComputerSystem
    $ramGB = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1)
    $freeGB = [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1)
    Add-Line ("RAM: " + $ramGB + " GB total, " + $freeGB + " GB free right now")
    Add-Line ("Laptop model: " + $cs.Manufacturer + " " + $cs.Model)
} catch { Add-Line "RAM: could not read" }

# --- GPU ---
Add-Line ""
Add-Line "--- GPU ---"
$nvsmi = Find-Tool 'nvidia-smi'
if (-not $nvsmi) {
    $candidate = Join-Path $env:SystemRoot 'System32\nvidia-smi.exe'
    if (Test-Path $candidate) { $nvsmi = $candidate }
}
if ($nvsmi) {
    $q = & $nvsmi --query-gpu=name,memory.total,memory.used,driver_version --format=csv,noheader 2>&1
    Add-Line ("NVIDIA GPU (name, total VRAM, used VRAM, driver): " + ($q -join ' | '))
    $header = & $nvsmi 2>&1 | Select-String -Pattern 'CUDA Version' | Select-Object -First 1
    if ($header) { Add-Line ("Driver supports: " + ($header.ToString() -replace '\s+', ' ').Trim()) }
} else {
    Add-Line "nvidia-smi not found. NVIDIA driver may be missing or not on PATH."
    try {
        Get-CimInstance Win32_VideoController | ForEach-Object {
            Add-Line ("Display adapter: " + $_.Name + " (driver " + $_.DriverVersion + ")")
        }
    } catch {}
}

# --- Disks ---
Add-Line ""
Add-Line "--- Disk space ---"
try {
    Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {
        $free = [math]::Round($_.FreeSpace / 1GB, 1)
        $size = [math]::Round($_.Size / 1GB, 1)
        Add-Line ($_.DeviceID + " " + $free + " GB free of " + $size + " GB")
    }
} catch { Add-Line "Disks: could not read" }

# --- Software already installed (nothing is installed by this script) ---
Add-Line ""
Add-Line "--- Software found on PATH ---"
foreach ($tool in @('python', 'py', 'git', 'ffmpeg', 'node', 'npm', 'nvcc', 'conda', 'uv')) {
    $path = Find-Tool $tool
    if ($path) {
        $ver = ''
        try {
            switch ($tool) {
                'ffmpeg' { $ver = (& $path -version 2>&1 | Select-Object -First 1) }
                'nvcc'   { $ver = (& $path --version 2>&1 | Select-String 'release' | Select-Object -First 1) }
                'py'     { $ver = (& $path --list 2>&1) -join '; ' }
                default  { $ver = (& $path --version 2>&1 | Select-Object -First 1) }
            }
        } catch { $ver = '(version not readable)' }
        Add-Line ($tool + ": " + $ver)
    } else {
        Add-Line ($tool + ": not found")
    }
}

Add-Line ""
Add-Line "=== End of report ==="

$out = Join-Path $PSScriptRoot 'hardware-report.txt'
$lines | Out-File -FilePath $out -Encoding utf8
Write-Host ""
Write-Host ("Saved to: " + $out)
Write-Host "Copy the report above and paste it into the Voice Studio chat."
