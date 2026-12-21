$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\local-runtime.ps1"
Invoke-NetstatTool npm (@('run', 'dev', '--') + $args)
