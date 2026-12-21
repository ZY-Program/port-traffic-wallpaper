param([string] $LegacyRoot)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\local-runtime.ps1"
$root = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $root
try {
    $revision = git rev-parse --short=12 HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Expected a Git checkout.' }
    $work = git status --porcelain --untracked-files=normal
    if ($LASTEXITCODE -ne 0) { throw 'Cannot identify source state.' }
    if ($work) { $revision += '-dirty' }
    $name = "Netstat-win-x64-$revision"
    $id = [Guid]::NewGuid().ToString('N')
    $stage = Join-Path $root "artifacts\candidates\$id"
    $bundle = Join-Path $stage 'bundle'
    $ready = Join-Path $stage 'ready'
    $checked = Join-Path $stage 'unpacked release'
    $archive = Join-Path $ready "$name.zip"
    $releases = Join-Path $root 'artifacts\releases'
    New-Item -ItemType Directory -Path $bundle, $ready -Force | Out-Null

    Invoke-NetstatTool npm @('test')
    Invoke-NetstatTool dotnet @('restore', 'helper', '--locked-mode')
    Invoke-NetstatTool dotnet @('run', '--project', 'tests/Sampling', '-c', 'Release')
    Invoke-NetstatTool dotnet @('run', '--project', 'tests/Etw', '-c', 'Release', '-p:RestoreLockedMode=true')
    if ($LegacyRoot) {
        Invoke-NetstatTool node @('--experimental-strip-types', 'tests/differential/compare.mjs', $LegacyRoot)
    }
    Invoke-NetstatTool npm @('run', 'build')
    Copy-Item -LiteralPath 'dist\wallpaper' -Destination $bundle -Recurse
    Invoke-NetstatTool dotnet @('publish', 'helper', '-c', 'Release', '-r', 'win-x64',
        '--no-restore', '--self-contained', 'true', '-o', "$bundle\helper")
    Copy-Item -LiteralPath "$PSScriptRoot\release\start-helper.bat", "$PSScriptRoot\release\README.txt" -Destination $bundle

    . "$PSScriptRoot\runtime-notices.ps1"
    Copy-NetstatRuntimeNotices $bundle
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::CreateFromDirectory($bundle, $archive)
    [IO.Compression.ZipFile]::ExtractToDirectory($archive, $checked)
    $exe = Join-Path $checked 'start-helper.bat'
    & $exe --self-test-etw-normalization
    if ($LASTEXITCODE -ne 0) { throw 'Packaged helper self-test failed.' }
    Invoke-NetstatTool node @('tests/package.mjs', "$checked\wallpaper")
    Invoke-NetstatTool node @('tests/browser/accept.mjs', "$checked\wallpaper")
    Invoke-NetstatTool node @('tests/live.mjs', "$checked\helper", "$checked\wallpaper")

    $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content -LiteralPath "$archive.sha256" -Value "$hash  $name.zip" -Encoding Ascii
    New-Item -ItemType Directory -Path $releases -Force | Out-Null
    $output = Join-Path $releases "$revision-$id"
    [IO.Directory]::Move($ready, $output)
    Write-Host "PASS | $output\$name.zip"
    Write-Host "SHA256 | $hash"
} finally {
    Pop-Location
}
