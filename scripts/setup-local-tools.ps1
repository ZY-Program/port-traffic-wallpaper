# Explicit network step. Existing installations are never replaced.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\local-runtime.ps1"

$root = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root '.tools'

function Install-NetstatArchive {
    param(
        [string] $Destination, [string] $Uri, [string] $Digest,
        [string] $Algorithm, [string] $ArchiveFolder, [string[]] $Required
    )
    $target = Join-Path $tools $Destination
    $stage = Join-Path $tools ('stage-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $stage | Out-Null
    $archive = Join-Path $stage 'download.zip'
    $expanded = Join-Path $stage 'expanded'
    Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $archive
    if ((Get-FileHash -LiteralPath $archive -Algorithm $Algorithm).Hash -ne $Digest) {
        throw "Checksum mismatch for $Destination. Inspect $stage."
    }
    Expand-Archive -LiteralPath $archive -DestinationPath $expanded
    $source = if ($ArchiveFolder) { Join-Path $expanded $ArchiveFolder } else { $expanded }
    Assert-NetstatFiles $source $Required
    # A rename on the same volume fails if another process completed first.
    [IO.Directory]::Move($source, $target)
    Remove-Item -LiteralPath $archive
    if ($ArchiveFolder) { [IO.Directory]::Delete($expanded) }
    [IO.Directory]::Delete($stage)
}

function Assert-NetstatFiles([string] $Folder, [string[]] $Required) {
    foreach ($file in $Required) {
        if (!(Test-Path -LiteralPath (Join-Path $Folder $file) -PathType Leaf)) {
            throw "Incomplete installation in $Folder. Missing $file. Existing files preserved."
        }
    }
}

function Install-NetstatTools {
    $nodeFiles = @('node.exe', 'npm.cmd', 'node_modules\npm\bin\npm-cli.js')
    $sdkFiles = @('dotnet.exe')
    $node = Join-Path $tools 'node'
    $dotnet = Join-Path $tools 'dotnet'

    if (Test-Path -LiteralPath $node) {
        Assert-NetstatFiles $node $nodeFiles
    } else {
        $manifest = (Invoke-WebRequest -UseBasicParsing -Uri 'https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt').Content
        if ($manifest -is [byte[]]) { $manifest = [Text.Encoding]::UTF8.GetString($manifest) }
        if ($manifest -notmatch '(?m)^([0-9a-f]{64})\s+(node-(v24\.\d+\.\d+)-win-x64)\.zip\r?$') {
            throw 'Windows x64 Node package missing from checksum list.'
        }
        $folder = $Matches[2]
        $url = "https://nodejs.org/dist/$($Matches[3])/$folder.zip"
        Install-NetstatArchive 'node' $url $Matches[1] 'SHA256' $folder $nodeFiles
    }

    if (Test-Path -LiteralPath $dotnet) {
        Assert-NetstatFiles $dotnet $sdkFiles
    } else {
        $base = 'https://builds.dotnet.microsoft.com/dotnet'
        $metadata = Invoke-RestMethod -Uri "$base/release-metadata/8.0/releases.json"
        $version = $metadata.'latest-sdk'
        if ($version -notmatch '^8\.0\.\d+$') { throw 'Invalid SDK version in manifest.' }
        $sdk = $metadata.releases.sdks | Where-Object { $_.version -eq $version } | Select-Object -First 1
        $package = $sdk.files | Where-Object {
            $_.rid -eq 'win-x64' -and $_.name -like '*.zip'
        } | Select-Object -First 1
        if ($package.hash -notmatch '^[0-9a-f]{128}$') { throw 'SDK checksum missing.' }
        $url = "$base/Sdk/$version/dotnet-sdk-$version-win-x64.zip"
        Install-NetstatArchive 'dotnet' $url $package.hash 'SHA512' '' $sdkFiles
    }

    Invoke-NetstatTool npm @('--version')
    Invoke-NetstatTool dotnet @('--version')
    $modules = Join-Path $root 'node_modules'
    if (!(Test-Path -LiteralPath $modules)) {
        $stage = Join-Path $tools ('deps-' + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $stage | Out-Null
        Copy-Item -LiteralPath (Join-Path $root 'package.json'), (Join-Path $root 'package-lock.json') -Destination $stage
        Invoke-NetstatTool npm @('--prefix', $stage, 'ci', '--no-audit', '--no-fund')
        [IO.Directory]::Move((Join-Path $stage 'node_modules'), $modules)
        Remove-Item -LiteralPath (Join-Path $stage 'package.json'), (Join-Path $stage 'package-lock.json')
        [IO.Directory]::Delete($stage)
    }
    Assert-NetstatFiles $modules @('vite\bin\vite.js', 'typescript\bin\tsc')
    Invoke-NetstatTool dotnet @('restore', 'helper\Netstat.csproj')
}

$previousTls = [Net.ServicePointManager]::SecurityProtocol
try {
    [Net.ServicePointManager]::SecurityProtocol = $previousTls -bor [Net.SecurityProtocolType]::Tls12
    New-Item -ItemType Directory -Path $tools -Force | Out-Null
    Install-NetstatTools
} finally {
    [Net.ServicePointManager]::SecurityProtocol = $previousTls
}
