param([string]$EvidenceDirectory='evidence/b37')
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
  $target=Join-Path (Get-Location) '.local/b37-tls'
  New-Item -ItemType Directory -Force $target,$EvidenceDirectory | Out-Null
  $generationLog=Join-Path $EvidenceDirectory 'tls-generation.log'
  function Run-OpenSSL([string[]]$Arguments) {
    & openssl @Arguments 2>> $generationLog
    if ($LASTEXITCODE -ne 0) { throw 'Local test certificate generation failed' }
  }
  Run-OpenSSL @('req','-x509','-newkey','rsa:2048','-nodes','-keyout',"$target/ca.key",'-out',"$target/ca.pem",'-days','2','-subj','/CN=UUU-B37-local-test-CA')
  foreach ($role in @('relay','teacher')) {
    Run-OpenSSL @('req','-newkey','rsa:2048','-nodes','-keyout',"$target/$role.key",'-out',"$target/$role.csr",'-subj',"/CN=$role.local")
    $extension=if($role -eq 'relay'){"subjectAltName=DNS:relay.local,IP:127.0.0.1`nextendedKeyUsage=serverAuth"}else{'extendedKeyUsage=clientAuth'}
    [IO.File]::WriteAllText("$target/$role.ext",$extension)
    Run-OpenSSL @('x509','-req','-in',"$target/$role.csr",'-CA',"$target/ca.pem",'-CAkey',"$target/ca.key",'-CAcreateserial','-out',"$target/$role.pem",'-days','2','-extfile',"$target/$role.ext")
  }
  Run-OpenSSL @('req','-x509','-newkey','rsa:2048','-nodes','-keyout',"$target/other-ca.key",'-out',"$target/other-ca.pem",'-days','2','-subj','/CN=UUU-B37-wrong-CA')
  Write-Output 'PASS: local test mTLS credentials generated under ignored .local/b37-tls; no production credentials used'
} finally {Pop-Location}
