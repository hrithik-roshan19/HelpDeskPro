# Interactive secure setup/reset for the development admin account (admin@helpdesk.local)
# Prompts without echoing, hashes via scrypt, and seeds helpdesk_pro_pern idempotently.

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot

$securePwd = Read-Host -AsSecureString "Enter password for development admin (admin@helpdesk.local)"
$confirmPwd = Read-Host -AsSecureString "Confirm password"

$bstr1 = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePwd)
$bstr2 = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirmPwd)
try {
  $p1 = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr1)
  $p2 = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr2)
} finally {
  [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr1)
  [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr2)
}

if ([string]::IsNullOrWhiteSpace($p1) -or $p1.Length -lt 8) {
  throw 'Password must be at least 8 characters.'
}
if ($p1 -ne $p2) {
  throw 'Passwords do not match.'
}

$prev = $env:HELPDESK_DEV_ADMIN_PASSWORD
try {
  $env:HELPDESK_DEV_ADMIN_PASSWORD = $p1
  $p1 = $null
  $p2 = $null
  Push-Location $repoRoot
  try {
    node src/server/seed/devSeed.ts
    if ($LASTEXITCODE -ne 0) {
      throw "devSeed.ts exited with code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }
} finally {
  if ($null -eq $prev) {
    Remove-Item Env:HELPDESK_DEV_ADMIN_PASSWORD -ErrorAction SilentlyContinue
  } else {
    $env:HELPDESK_DEV_ADMIN_PASSWORD = $prev
  }
}
