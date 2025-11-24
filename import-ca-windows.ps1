 # Run as Administrator: powershell -ExecutionPolicy Bypass -File .\import-ca-windows.ps1
$caPath = Join-Path $PSScriptRoot 'ca.crt'
if (-not (Test-Path $caPath)) {
    Write-Error "ca.crt not found at $caPath"
    exit 1
}
Write-Host "Importing $caPath into LocalMachine\Root (Trusted Root Certification Authorities)..."
# certutil is used to add to Local Machine store
$cmd = "certutil -addstore -f Root `"$caPath`""
$proc = Start-Process -FilePath cmd.exe -ArgumentList "/c $cmd" -Wait -NoNewWindow -PassThru
if ($proc.ExitCode -eq 0) {
    Write-Host "Imported successfully. Restart your browser."
} else {
    Write-Error "Import failed with exit code $($proc.ExitCode). Try running PowerShell as Administrator."
}
