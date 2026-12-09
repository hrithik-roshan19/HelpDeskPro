param(
  [Parameter(Mandatory = $true)]
  [string]$DumpFile
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path $DumpFile)) {
  throw "Dump file not found: $DumpFile"
}

$envFile = Join-Path $PSScriptRoot '..\.env'
if (-not (Test-Path $envFile)) {
  throw ".env file not found at $envFile"
}

$envMap = @{}
foreach ($line in Get-Content $envFile) {
  if ($line -match '^([A-Za-z0-9_]+)=(.*)$') {
    $envMap[$matches[1]] = $matches[2].Trim('"')
  }
}

$testUrl = $envMap['HELPDESK_TEST_DATABASE_URL']
if (-not $testUrl -or $testUrl -notmatch 'helpdesk_pro_pern_test') {
  throw "Restore verification is restricted strictly to helpdesk_pro_pern_test."
}
$testUrl = $testUrl -replace '\?schema=[^&]+', '' -replace '&schema=[^&]+', ''

& pg_restore --clean --if-exists --no-owner --no-privileges --dbname=$testUrl $DumpFile
if ($LASTEXITCODE -ne 0) {
  throw "pg_restore failed with exit code $LASTEXITCODE"
}

Write-Host "Restore verification completed on helpdesk_pro_pern_test from $DumpFile"
