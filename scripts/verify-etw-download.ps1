$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$node = Join-Path $root ".tools\node\node.exe"
if (!(Test-Path -LiteralPath $node)) { $node = "node" }
& $node (Join-Path $PSScriptRoot "verify-etw-download.mjs") @args
exit $LASTEXITCODE
