# PalanTelex — The Eye of Flight Ops: PowerShell Launcher
Set-Location -Path $PSScriptRoot

$pythonExe = "$env:LOCALAPPDATA\Python\pythoncore-3.14-64\python.exe"
if (-not (Test-Path $pythonExe)) {
    $cmd = Get-Command python -ErrorAction SilentlyContinue
    if ($cmd) {
        $pythonExe = $cmd.Source
    } else {
        $pythonExe = "python"
    }
}

Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "      PalanTelex (v1.0)" -ForegroundColor Yellow
Write-Host "      The Eye of Flight Ops" -ForegroundColor White
Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "`n[OK] Python: $pythonExe" -ForegroundColor Green
Write-Host "[OK] Starting server and opening web browser...`n" -ForegroundColor Green

& "$pythonExe" run.py
