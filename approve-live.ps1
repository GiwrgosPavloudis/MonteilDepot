# Έγκριση αίτησης εγγραφής στην ΠΑΡΑΓΩΓΗ (live Firebase).
#   .\approve-live.ps1 <uid>             έγκριση
#   .\approve-live.ps1 <uid> -DryRun     μόνο έλεγχος, δεν γράφεται τίποτα
#   .\approve-live.ps1 <uid> -OrgName "Άλλο όνομα"
param(
  [Parameter(Mandatory = $true, Position = 0)][string]$Uid,
  [string]$OrgName,
  [switch]$DryRun
)
. (Join-Path $PSScriptRoot 'scripts\live-common.ps1')

$argsList = @('approve', $Uid)
if ($OrgName) { $argsList += @('--org-name', $OrgName) }
if ($DryRun) { $argsList += '--dry-run' }
Invoke-SignupRequestsLive -ScriptArgs $argsList
