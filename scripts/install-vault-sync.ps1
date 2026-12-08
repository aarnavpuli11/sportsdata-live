# Sets up the hourly Obsidian vault sync (build step 7) for the current
# Windows user. Run once from the project folder in PowerShell:
#   powershell -ExecutionPolicy Bypass -File scripts\install-vault-sync.ps1 -Url https://sportsdata-live.vercel.app -Vault "<your vault folder>"
# Without -Token it makes a new random sync token and prints it: paste that
# into Vercel as SYNC_TOKEN (Project -> Settings -> Environment Variables).
# Remove later with:  Unregister-ScheduledTask -TaskName "StatLine vault sync"
param(
  [Parameter(Mandatory = $true)][string]$Url,
  [string]$Token,
  [string]$Vault = $env:STATLINE_VAULT
)
$ErrorActionPreference = 'Stop'
if (-not $Vault) { throw 'Pass -Vault with your Obsidian vault folder.' }
$project = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
if (-not (Test-Path (Join-Path $Vault '01-Projects\Fantasy-Basketball'))) { throw "Vault project folder not found under $Vault" }

$newToken = $false
if (-not $Token) {
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $Token = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  $newToken = $true
}

# Settings live in your Windows user environment, not in the project.
[Environment]::SetEnvironmentVariable('STATLINE_URL', $Url.TrimEnd('/'), 'User')
[Environment]::SetEnvironmentVariable('STATLINE_SYNC_TOKEN', $Token, 'User')
[Environment]::SetEnvironmentVariable('STATLINE_VAULT', $Vault, 'User')

# Hourly, only while you're signed in, hidden window, no admin rights needed.
$script = Join-Path $project 'scripts\vault-sync.mjs'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -WindowStyle Hidden -Command `"& '$node' '$script'`"" -WorkingDirectory $project
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddHours((Get-Date).Hour + 1).AddMinutes(10) `
  -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'StatLine vault sync' -Action $action -Trigger $trigger -Settings $settings `
  -Description 'StatLine Live -> Obsidian vault, hourly (scripts/vault-sync.mjs)' -Force | Out-Null

Write-Host "Scheduled 'StatLine vault sync' every hour at :10. Log: $project\data\vault-sync.log"
if ($newToken) {
  Write-Host ""
  Write-Host "New sync token (add it to Vercel as SYNC_TOKEN, then redeploy):"
  Write-Host $Token
}
