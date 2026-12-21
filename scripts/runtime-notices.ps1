# Use the exact runtime selected by the SDK. Do not pick the newest package in the cache.
function Copy-NetstatRuntimeNotices([string] $Bundle) {
    $metadata = Get-Content -Raw -LiteralPath "$Bundle\helper\Netstat.Helper.runtimeconfig.json" | ConvertFrom-Json
    $assets = Get-Content -Raw -LiteralPath 'helper\obj\project.assets.json' | ConvertFrom-Json
    $roots = $assets.packageFolders.PSObject.Properties.Name
    foreach ($framework in $metadata.runtimeOptions.includedFrameworks) {
        $package = $framework.name.ToLowerInvariant() + '.runtime.win-x64'
        $target = Join-Path $Bundle ('notices\' + $framework.name)
        New-Item -ItemType Directory -Path $target -Force | Out-Null
        foreach ($file in 'THIRD-PARTY-NOTICES.TXT', 'LICENSE.TXT') {
            $path = $roots | ForEach-Object { Join-Path $_ "$package\$($framework.version)\$file" } |
                Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
            if ($path) { Copy-Item -LiteralPath $path -Destination $target }
        }
        if (!(Test-Path -LiteralPath "$target\THIRD-PARTY-NOTICES.TXT")) {
            throw "Missing runtime notices for $package."
        }
    }
    Copy-Item -LiteralPath 'helper\packages.lock.json' -Destination "$Bundle\notices"
}
