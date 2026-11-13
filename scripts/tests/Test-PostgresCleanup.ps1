# Isolated process test: all Docker calls are replaced; no Engine/container access.
$ErrorActionPreference = 'Stop'
$runner = Join-Path (Split-Path $PSScriptRoot -Parent) 'Test-Postgres.ps1'
function global:docker {
    $call = @($args)
    $state = $global:penxDisposableRunnerMockState
    $global:LASTEXITCODE = 0
    switch ($call[0]) {
        'info' { return }
        'image' { return }
        'run' {
            $state.name = $call[[array]::IndexOf($call, '--name') + 1]
            $label = @($call | Where-Object { $_ -like 'penx.test-invocation=*' })
            if ($label.Count -ne 1) { throw 'Missing ownership nonce' }
            $state.owner = $label[0].Substring('penx.test-invocation='.Length)
            $global:LASTEXITCODE = 1
            return
        }
        'inspect' {
            if ($state.mode -eq 'owned') { return $state.owner }
            if ($state.mode -eq 'foreign') { return 'different-invocation' }
            $global:LASTEXITCODE = 1
            return
        }
        'rm' {
            if ($call[-1] -ne $state.name) { throw 'Unexpected removal target' }
            $state.removed++
            return
        }
        default { throw 'Unexpected Docker operation in cleanup test' }
    }
}
try {
    foreach ($mode in @('owned', 'foreign', 'absent')) {
        $global:penxDisposableRunnerMockState = @{ mode = $mode; removed = 0 }
        $before = (Get-Location).Path
        $caught = $false
        try { & $runner -Image 'synthetic-image-only' }
        catch {
            if ($_.Exception.Message -notlike 'Cannot create disposable PostgreSQL*') { throw }
            $caught = $true
        }
        $expected = if ($mode -eq 'owned') { 1 } else { 0 }
        if (!$caught -or $global:penxDisposableRunnerMockState.removed -ne $expected) { throw "Cleanup contract failed: $mode" }
        if ((Get-Location).Path -ne $before) { throw 'Runner did not restore the working directory' }
        Write-Output "CLEANUP MOCK OK: $mode"
    }
} finally {
    Remove-Item function:global:docker
    Remove-Variable penxDisposableRunnerMockState -Scope Global
}
