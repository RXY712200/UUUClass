#requires -Version 5.1
[CmdletBinding()]
param(
    [switch]$SkipNative,
    [switch]$FullUpstream
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$upstream = Join-Path $root 'upstream\piik'
$adapter = Join-Path $root 'adapter'
$testsGo = Join-Path $root 'tests\go'
$dist = Join-Path $root 'dist'
$evidence = Join-Path $root 'evidence\tests'
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$transcript = Join-Path $evidence "test-$stamp.log"
$failures = New-Object System.Collections.Generic.List[string]

function Invoke-Logged([string]$name, [string]$workingDirectory, [scriptblock]$command) {
    Write-Host "==> $name"
    "`n===== $name =====" | Tee-Object -FilePath $transcript -Append
    Push-Location $workingDirectory
    $previousErrorAction = $ErrorActionPreference
    try {
        # Native tools write useful warnings to stderr (for example Git's
        # autocrlf notice). Keep the transcript but do not turn a successful
        # exit code into a PowerShell terminating error.
        $ErrorActionPreference = 'Continue'
        & $command 2>&1 | Tee-Object -FilePath $transcript -Append
        if ($LASTEXITCODE -ne 0) {
            $failures.Add($name)
            Write-Warning "$name failed with exit code $LASTEXITCODE"
        }
    }
    finally {
        $ErrorActionPreference = $previousErrorAction
        Pop-Location
    }
}

$go = (Get-Command go -ErrorAction Stop).Source
$node = (Get-Command node -ErrorAction Stop).Source
$npm = (Get-Command npm -ErrorAction Stop).Source
$python = (Get-Command python -ErrorAction Stop).Source

Invoke-Logged 'adapter go test' $adapter { & $go test ./... }
Invoke-Logged 'route simulation tests' $testsGo { & $go test -v ./... }
Invoke-Logged 'upstream protocol and route tests' $upstream {
    & $go test ./internal/server/protocol ./internal/server/route ./internal/server/signal
}
Invoke-Logged '120-viewer room admission' $upstream {
    & $go test -count=1 -v -run TestAdmits120 ./internal/server/room
}
Invoke-Logged 'upstream native media tests' $upstream {
    & $go test ./internal/app/mediaedge ./internal/app/nativehost ./internal/app/nativeviewer
}
Invoke-Logged 'upstream NAT preparation matrix' $upstream {
    & $go test -count=1 -v -run 'TestPunch' ./internal/app/mediaedge
}
if ($LASTEXITCODE -ne 0) {
    # The pinned upstream drift fixture is timing-sensitive under a loaded
    # Windows host. Retry once and retain both attempts in the transcript.
    "`n===== upstream NAT preparation matrix retry =====" | Tee-Object -FilePath $transcript -Append
    Push-Location $upstream
    try {
        & $go test -count=1 -v -run 'TestPunch' ./internal/app/mediaedge 2>&1 | Tee-Object -FilePath $transcript -Append
    }
    finally {
        Pop-Location
    }
    if ($LASTEXITCODE -eq 0) {
        $failures.Remove('upstream NAT preparation matrix') | Out-Null
    }
}
Invoke-Logged 'typescript typecheck' $upstream { & $npm run typecheck }
Invoke-Logged 'typescript module contract tests' $upstream {
    & npx vitest run tests/protocol.test.ts tests/relay-capability.test.ts tests/nat-prediction.test.ts tests/native-punch.test.ts
}
Invoke-Logged 'cli contract' $root {
    if ($SkipNative) { & $python -u tests\cli_contract_test.py --dist $dist --allow-missing-capture }
    else { & $python -u tests\cli_contract_test.py --dist $dist }
}

if (Test-Path (Join-Path $dist 'uuuclass-p2p.exe')) {
    Invoke-Logged 'one viewer synthetic media' $root {
        & $python -u tests\loopback_smoke.py --dist $dist --synthetic --timeout 45
    }
    Invoke-Logged 'three viewer forwarding' $root {
        & $python -u tests\multi_viewer_smoke.py --dist $dist --viewers 3 --timeout 90
    }
    Invoke-Logged 'relay failure subtree repair' $root {
        & $python -u tests\relay_failure_smoke.py --dist $dist --timeout 60
    }
    Invoke-Logged 'participant authorization and removal' $root {
        & $python -u tests\authorization_smoke.py --dist $dist --timeout 60
    }
    Invoke-Logged 'join leave restart lifecycle' $root {
        & $python -u tests\lifecycle_smoke.py --dist $dist --timeout 45
    }
    Invoke-Logged 'presentation CDP probe helper exists' $root {
        & $node --check tests\cdp_probe.mjs
    }
}
else {
    $failures.Add('loopback media tests (dist missing; run scripts\build.ps1)')
}

if ($FullUpstream) {
    Invoke-Logged 'full upstream go test' $upstream { & $go test ./internal/... ./cmd/... }
}

$summary = [ordered]@{
    generatedAtUtc = [DateTime]::UtcNow.ToString('o')
    transcript = $transcript
    failures = @($failures)
    passed = $failures.Count -eq 0
}
$summary | ConvertTo-Json -Depth 5 | Set-Content -Encoding ascii (Join-Path $evidence "summary-$stamp.json")
Write-Host "Transcript: $transcript"
if ($failures.Count -gt 0) {
    Write-Error ("failed: " + ($failures -join ', '))
    exit 1
}
Write-Host 'All module tests passed'
