# Builds a standalone Windows executable for the GameAssist Python IPC backend
# so end users do NOT need Python installed when running the Electron installer.
#
# Usage:
#   npm run build:backend
# Output:
#   backend/bin/gameassist-backend.exe

$ErrorActionPreference = "Stop"

Write-Host "Checking PyInstaller..."
python -c "import PyInstaller" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing PyInstaller..."
    python -m pip install pyinstaller --quiet
}

New-Item -ItemType Directory -Force -Path "backend/bin" | Out-Null

python -m PyInstaller `
    --noconfirm `
    --clean `
    --onefile `
    --console `
    --name gameassist-backend `
    --distpath backend/bin `
    --workpath build/pyinstaller-work `
    --specpath build/pyinstaller-spec `
    --paths backend `
    --add-data "backend/database;database" `
    --hidden-import wmi `
    --hidden-import win32com.client `
    --hidden-import pythoncom `
    --hidden-import tiers `
    backend/main.py

Write-Host "Built backend/bin/gameassist-backend.exe successfully!"
