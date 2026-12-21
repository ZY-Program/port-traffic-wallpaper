# Shared by the local entry points. Keep environment changes scoped to one command.
function Invoke-NetstatTool {
    param(
        [ValidateSet('npm','node','dotnet')] [string] $Tool,
        [string[]] $Arguments
    )

    $root = Split-Path -Parent $PSScriptRoot
    $tools = Join-Path $root '.tools'
    $changes = @{}
    $previous = @{}
    $entry = if ($Tool -eq 'npm') { 'npm.cmd' } elseif ($Tool -eq 'node') { 'node.exe' } else { 'dotnet.exe' }
    $folder = if ($Tool -ne 'dotnet') { 'node' } else { 'dotnet' }
    $directory = Join-Path $tools $folder
    $command = Join-Path $directory $entry
    if (Test-Path -LiteralPath $command -PathType Leaf) {
        $changes.Path = "$directory;$env:Path"
        if ($Tool -ne 'dotnet') {
            if (!(Test-Path -LiteralPath (Join-Path $directory 'node.exe') -PathType Leaf)) {
                throw 'Incomplete local Node installation. Check .tools\node.'
            }
            $changes.npm_config_cache = Join-Path $tools 'npm-cache'
        } else {
            $changes.DOTNET_ROOT = $directory
            $changes.DOTNET_CLI_HOME = Join-Path $tools 'home'
            $changes.DOTNET_CLI_TELEMETRY_OPTOUT = '1'
            $changes.DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
            $changes.NUGET_PACKAGES = Join-Path $tools 'nuget-packages'
        }
    } else {
        $installed = Get-Command $entry -CommandType Application -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if (!$installed) {
            throw "$entry not found. Install the tool or run scripts\setup-local-tools.ps1."
        }
        $command = $installed.Source
    }

    Push-Location -LiteralPath $root
    try {
        foreach ($key in $changes.Keys) {
            $previous[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
            [Environment]::SetEnvironmentVariable($key, $changes[$key], 'Process')
        }
        & $command @Arguments
        if ($LASTEXITCODE -ne 0) { throw "$entry failed (exit $LASTEXITCODE)." }
    } finally {
        foreach ($key in $previous.Keys) {
            [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process')
        }
        Pop-Location
    }
}
