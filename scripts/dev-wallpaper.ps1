$ErrorActionPreference = 'Stop'
$entry = Join-Path $PSScriptRoot 'start-helper.ps1'
# A separate interactive console lets the developer close either process with Ctrl+C.
Start-Process -FilePath 'powershell.exe' -WorkingDirectory (Split-Path -Parent $PSScriptRoot) `
    -ArgumentList ('-NoProfile -ExecutionPolicy RemoteSigned -File "' + $entry + '"') -WindowStyle Normal
& "$PSScriptRoot\run-dev-local.ps1" @args
