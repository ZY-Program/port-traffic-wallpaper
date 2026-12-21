$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\local-runtime.ps1"
Invoke-NetstatTool npm @('run', 'build')
Invoke-NetstatTool dotnet @('build', 'helper\Netstat.csproj', '--configuration', 'Release')
