# Builds a standalone Windows executable for the GameAssist Python IPC backend
# so end users do NOT need Python installed when running the Electron installer.
#
# Usage:
#   npm run build:backend
# Output:
#   backend/bin/gameassist-backend.exe

$ErrorActionPreference = "Stop"

# Resolve paths relative to repository root so PyInstaller never mis-resolves
# --add-data relative to --specpath (build/pyinstaller-spec/).
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BackendDir = Join-Path $RepoRoot "backend"
$EntryPoint = Join-Path $BackendDir "main.py"
$DatabaseDir = Join-Path $BackendDir "database"
$GamesJson = Join-Path $DatabaseDir "games.json"
$DistDir = Join-Path $BackendDir "bin"
$OutputExe = Join-Path $DistDir "gameassist-backend.exe"
$WorkDir = [System.IO.Path]::GetFullPath((Join-Path $env:TEMP "gameassist-pyinstaller-work"))
$OldWorkDir = Join-Path $RepoRoot "build\pyinstaller-work"
$SpecDir = Join-Path $RepoRoot "build\pyinstaller-spec"
$BuildLog = Join-Path $RepoRoot "build\pyinstaller-build.log"

# Validate required source files and runtime assets before building.
if (-not (Test-Path -Path $EntryPoint -PathType Leaf)) {
    Write-Error "Backend entry point not found: $EntryPoint"
    exit 1
}
if (-not (Test-Path -Path $GamesJson -PathType Leaf)) {
    Write-Error "Required games database not found: $GamesJson"
    exit 1
}

Write-Host "Checking PyInstaller..."
python -c "import PyInstaller" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing PyInstaller..."
    python -m pip install pyinstaller --quiet
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to install PyInstaller (exit code $LASTEXITCODE)."
        exit $LASTEXITCODE
    }
}

# Ensure output and PyInstaller directories exist.
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null
New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
New-Item -ItemType Directory -Force -Path $SpecDir | Out-Null

# Safely clean up the old OneDrive-hosted work directory if present and unlocked.
if (Test-Path -Path $OldWorkDir) {
    try {
        Remove-Item -Path $OldWorkDir -Recurse -Force -ErrorAction Stop
        Write-Host "Removed old work directory: $OldWorkDir"
    } catch {
        Write-Host "Note: old work directory is still locked by OneDrive and was skipped: $OldWorkDir"
    }
}

# Remove any stale executable so verification only succeeds for the fresh build.
if (Test-Path -Path $OutputExe -PathType Leaf) {
    Remove-Item -Path $OutputExe -Force
}

Write-Host "Building standalone Python backend from $EntryPoint..."
Write-Host "Using PyInstaller workpath (outside OneDrive): $WorkDir"
Write-Host "Bundling runtime data: $DatabaseDir -> database"

$PyInstallerArgs = @(
    "-m", "PyInstaller",
    "--noconfirm",
    "--clean",
    "--onefile",
    "--console",
    "--name", "gameassist-backend",
    "--distpath", $DistDir,
    "--workpath", $WorkDir,
    "--specpath", $SpecDir,
    "--paths", $BackendDir,
    "--add-data", "${DatabaseDir};database",
    "--hidden-import", "wmi",
    "--hidden-import", "win32com.client",
    "--hidden-import", "pythoncom",
    "--hidden-import", "pywintypes",
    "--hidden-import", "psutil",
    "--hidden-import", "analyzer",
    "--hidden-import", "assistant",
    "--hidden-import", "compatibility",
    "--hidden-import", "hardware_detector",
    "--hidden-import", "performance_monitor",
    "--hidden-import", "process_monitor",
    "--hidden-import", "tiers",
    $EntryPoint
)

# Capture both stdout and stderr cleanly without PowerShell 5.1 NativeCommandError
# truncating or wrapping PyInstaller's original traceback.
$PyExit = 0
$OutputLines = @()
$PrevErrorAction = $ErrorActionPreference
$ErrorActionPreference = "Continue"
try {
    $RawOutput = & python @PyInstallerArgs 2>&1
    $PyExit = $LASTEXITCODE
    if ($null -ne $RawOutput) {
        $OutputLines = @($RawOutput | ForEach-Object { $_.ToString() })
    }
} finally {
    $ErrorActionPreference = $PrevErrorAction
}

$OutputLines | Set-Content -Path $BuildLog -Encoding UTF8

if ($PyExit -ne 0) {
    Write-Host ""
    Write-Host "=== PyInstaller Output (saved to $BuildLog) ===" -ForegroundColor Red
    $OutputLines | ForEach-Object { Write-Host $_ }
    Write-Host "=== End PyInstaller Output ===" -ForegroundColor Red
    Write-Error "PyInstaller failed with exit code $PyExit. backend/bin/gameassist-backend.exe was not built. Full log: $BuildLog"
    exit $PyExit
}

# Only report success if the freshly built executable exists and is non-empty.
if (-not (Test-Path -Path $OutputExe -PathType Leaf)) {
    Write-Error "Build verification failed: expected executable was not created at $OutputExe"
    exit 1
}

$ExeSize = (Get-Item -Path $OutputExe).Length
if ($ExeSize -le 0) {
    Write-Error "Build verification failed: $OutputExe is empty (0 bytes)."
    exit 1
}

$ExeSizeMB = [Math]::Round($ExeSize / 1MB, 2)
Write-Host "Built backend/bin/gameassist-backend.exe successfully! ($ExeSizeMB MB)"
