$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\local-runtime.ps1"
Invoke-NetstatTool dotnet (@('run', '--project', 'helper\Netstat.csproj', '--') + $args)
