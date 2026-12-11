# Opens the eve chat UI against the hosted Dev preview of the Spearlance agent.
# Run from a real PowerShell window: .\chat.ps1 [-Url <preview-url>]
param([string]$Url = "https://spearlance-agent-aue9x877a-spearlance.vercel.app")

Set-Location $PSScriptRoot
Get-Content .env.local |
  Where-Object { $_ -match '^(POC_BEARER|VERCEL_AUTOMATION_BYPASS_SECRET)=' } |
  ForEach-Object { $n, $v = $_ -split '=', 2; Set-Item "env:$n" $v.Trim('"') }

if (-not $env:POC_BEARER -or -not $env:VERCEL_AUTOMATION_BYPASS_SECRET) {
  Write-Error "POC_BEARER or VERCEL_AUTOMATION_BYPASS_SECRET missing from .env.local (a copy is in .env.poc-backup)."
  exit 1
}

npx eve remote connect --url $Url `
  -H "Authorization: Bearer $env:POC_BEARER" `
  -H "x-vercel-protection-bypass: $env:VERCEL_AUTOMATION_BYPASS_SECRET"
