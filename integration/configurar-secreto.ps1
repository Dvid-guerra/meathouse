# Run under the Windows user who provisioned the publisher.
# Transfers its password to the Porci Control server's secret, without printing it.
$ErrorActionPreference = 'Stop'
$credentialPath = Join-Path $PSScriptRoot '.private/publisher.dpapi'
$protected = (Get-Content -Raw -LiteralPath $credentialPath).Trim() | ConvertTo-SecureString
$credential = [Management.Automation.PSCredential]::new('porci-dispatch-v1', $protected)
$cliDirectory = Split-Path (Get-Command firebase.cmd -ErrorAction Stop).Source
$cliScript = Join-Path $cliDirectory 'node_modules/firebase-tools/lib/bin/firebase.js'
if (!(Test-Path -LiteralPath $cliScript)) { throw 'Falta Firebase CLI en la instalación de npm.' }

$start = [Diagnostics.ProcessStartInfo]::new()
$start.FileName = (Get-Command node.exe).Source
$start.Arguments = ('"{0}" functions:secrets:set DG_MEAT_PUBLISHER_PASSWORD --project agroporcina --data-file - --non-interactive' -f $cliScript)
$start.UseShellExecute = $false
$start.RedirectStandardInput = $true
$process = [Diagnostics.Process]::Start($start)
try {
  $process.StandardInput.Write($credential.GetNetworkCredential().Password)
  $process.StandardInput.Close()
  $process.WaitForExit()
  if ($process.ExitCode -ne 0) { throw 'Firebase CLI no pudo configurar el secreto del emisor.' }
} finally {
  $process.Dispose()
  $protected.Dispose()
}
