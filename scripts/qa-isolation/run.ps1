$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../..')
try {
    $prefix = 'outputs/qa-isolation'
    $manifest = Join-Path $prefix 'node_modules/@electric-sql/pglite/package.json'
    $version = '0.6.4'
    if (!(Test-Path -LiteralPath $manifest) -or (Get-Content -Raw $manifest | ConvertFrom-Json).version -ne $version) {
        npm install --prefix $prefix --no-save --no-package-lock --ignore-scripts --no-audit --no-fund "@electric-sql/pglite@$version"
        if ($LASTEXITCODE -ne 0) { throw 'PGlite install failed' }
    }
    node scripts/qa-isolation/run.mjs
    if ($LASTEXITCODE -ne 0) { throw 'QA SQL integration failed' }
} finally {
    Pop-Location
}
