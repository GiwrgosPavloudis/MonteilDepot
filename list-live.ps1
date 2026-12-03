# Λίστα αιτήσεων εγγραφής στην ΠΑΡΑΓΩΓΗ (μόνο ανάγνωση). Προεπιλογή: εκκρεμείς.
#   .\list-live.ps1
#   .\list-live.ps1 -Status all      (pending | approved | rejected | all)
param([ValidateSet('pending', 'approved', 'rejected', 'all')][string]$Status = 'pending')
. (Join-Path $PSScriptRoot 'scripts\live-common.ps1')

Invoke-SignupRequestsLive -ScriptArgs @('list', '--status', $Status)
