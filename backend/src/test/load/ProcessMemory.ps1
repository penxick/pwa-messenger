param([long]$TargetPid,[string]$OutputPath,[string]$StopPath)
$ErrorActionPreference='Stop'
$process=Get-Process -Id $TargetPid
$started=$process.StartTime.ToUniversalTime().Ticks
while (!(Test-Path -LiteralPath $StopPath)) {
    $process=Get-Process -Id $TargetPid
    if ($process.StartTime.ToUniversalTime().Ticks -ne $started) { throw 'Test process identity changed' }
    $row=@{epochMs=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();workingSetBytes=$process.WorkingSet64;privateBytes=$process.PrivateMemorySize64}
    Add-Content -LiteralPath $OutputPath -Value ($row|ConvertTo-Json -Compress) -Encoding UTF8
    Start-Sleep -Milliseconds 1000
}
