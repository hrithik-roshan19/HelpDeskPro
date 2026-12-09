param(
  [ValidateSet('helpdesk_pro_pern', 'helpdesk_pro_pern_test')]
  [string]$Database = 'helpdesk_pro_pern_test',
  [string]$OutputDir = 'backups'
)

$ErrorActionPreference = 'Stop'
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

$dbUrl = if ($Database -eq 'helpdesk_pro_pern_test') { $envMap['HELPDESK_TEST_DATABASE_URL'] } else { $envMap['DATABASE_URL'] }
if (-not $dbUrl) {
  throw "Database URL for $Database is not configured in .env"
}
$dbUrl = $dbUrl -replace '\?schema=[^&]+', '' -replace '&schema=[^&]+', ''

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$dumpPath = Join-Path $OutputDir "$Database-$stamp.dump"

& pg_dump --format=custom --no-owner --no-privileges --file=$dumpPath $dbUrl
if ($LASTEXITCODE -ne 0) {
  throw "pg_dump failed with exit code $LASTEXITCODE"
}

Write-Host "Backup completed: $dumpPath"
