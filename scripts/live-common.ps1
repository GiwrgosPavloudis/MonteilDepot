# Κοινό για τα approve-live.ps1 / list-live.ps1: τρέχει το signup-requests ΜΟΝΟ για μία εκτέλεση στην παραγωγή.
# Ορίζει GCLOUD_PROJECT και GOOGLE_APPLICATION_CREDENTIALS και τα σβήνει στο τέλος (try/finally).
# Ο έλεγχος ασφαλείας του signup-requests.mjs / target.mjs μένει ως έχει.

function Invoke-SignupRequestsLive {
  param([Parameter(Mandatory = $true)][string[]]$ScriptArgs)

  $root = Split-Path -Parent $PSScriptRoot
  $keyPath = Join-Path $env:USERPROFILE 'keys\monteil-sa.json'

  if (-not (Test-Path -LiteralPath $keyPath)) {
    Write-Host ''
    Write-Host "Λείπει το κλειδί του service account: $keyPath" -ForegroundColor Red
    Write-Host @'

Πώς το κατεβάζεις (μία φορά):
  1. Άνοιξε https://console.firebase.google.com και διάλεξε το project monteil-depot.
  2. Γρανάκι ⚙ (Project settings) → καρτέλα «Service accounts».
  3. Πάτα «Generate new private key» → «Generate key». Κατεβαίνει ένα .json.
  4. Φτιάξε τον φάκελο C:\Users\pavlo\keys (αν δεν υπάρχει) και βάλε μέσα το αρχείο
     με όνομα monteil-sa.json. ΟΧΙ μέσα στο project, ΟΧΙ στο OneDrive.
  5. Το κλειδί δίνει πλήρη πρόσβαση στην παραγωγή: μην το στείλεις πουθενά.
'@
    exit 1
  }

  $rc = Get-Content -LiteralPath (Join-Path $root '.firebaserc') -Raw | ConvertFrom-Json
  $project = $rc.projects.default
  if (-not $project -or $project.StartsWith('demo-')) {
    Write-Host "Δεν βρέθηκε έγκυρο project στο .firebaserc (βρέθηκε: '$project')." -ForegroundColor Red
    exit 1
  }

  $names = 'GCLOUD_PROJECT', 'GOOGLE_APPLICATION_CREDENTIALS', 'FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST'
  $saved = @{}
  foreach ($n in $names) { $saved[$n] = [Environment]::GetEnvironmentVariable($n, 'Process') }

  $code = 1
  try {
    # Οι μεταβλητές των emulators σβήνονται, αλλιώς το script θα έγραφε στον emulator αντί για την παραγωγή.
    foreach ($n in 'FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST') {
      Remove-Item "Env:$n" -ErrorAction SilentlyContinue
    }
    $env:GCLOUD_PROJECT = $project
    $env:GOOGLE_APPLICATION_CREDENTIALS = $keyPath

    Push-Location $root
    try {
      & npm run signup-requests --prefix functions -- @ScriptArgs
      $code = $LASTEXITCODE
    } finally {
      Pop-Location
    }
  } finally {
    foreach ($n in $names) {
      if ($null -eq $saved[$n]) { Remove-Item "Env:$n" -ErrorAction SilentlyContinue }
      else { [Environment]::SetEnvironmentVariable($n, $saved[$n], 'Process') }
    }
  }
  exit $code
}
