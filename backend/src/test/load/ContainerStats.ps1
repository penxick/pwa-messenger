param([string]$Name,[string]$Invocation,[string]$OutputPath,[string]$StopPath,[switch]$FunctionsOnly)
$ErrorActionPreference='Stop'
function Assert-StatsTarget([string]$ContainerName,[string]$Nonce) {
    if($Nonce -cnotmatch '^[a-f0-9]{32}$' -or $ContainerName -cne ('penx-test-'+$Nonce)){throw 'Owned disposable stats target required'}
}
function Convert-MetricBytes([string]$Text) {
    if($Text -notmatch '^\s*(\d+(?:\.\d+)?)\s*(B|kB|MB|GB|TB|KiB|MiB|GiB|TiB)\s*$'){throw 'Unsupported Docker memory units'}
    $number=[double]::Parse($Matches[1],[Globalization.CultureInfo]::InvariantCulture);$unit=$Matches[2]
    $factors=@{B=1;KB=1000;MB=1000000;GB=1000000000;TB=1000000000000;KiB=1024;MiB=1048576;GiB=1073741824;TiB=1099511627776}
    return [long][math]::Round($number*$factors[$unit])
}
function Convert-StatsRow([string]$Json,[string]$ExpectedId) {
    if($ExpectedId -cnotmatch '^[a-f0-9]{64}$'){throw 'Immutable stats ID required'}
    $value=$Json|ConvertFrom-Json
    if($value.ID -cne $ExpectedId){throw 'Stats ID mismatch'}
    $cpu=[double]::Parse($value.CPUPerc.Trim().TrimEnd('%'),[Globalization.CultureInfo]::InvariantCulture)
    $parts=$value.MemUsage.Split('/')
    if($parts.Count -ne 2 -or [double]::IsNaN($cpu) -or [double]::IsInfinity($cpu) -or $cpu -lt 0){throw 'Invalid Docker stats values'}
    $used=Convert-MetricBytes $parts[0];$limit=Convert-MetricBytes $parts[1];$pids=[int]$value.PIDs
    if($used -le 0 -or $limit -le 0 -or $pids -lt 1){throw 'Incomplete running container stats'}
    return @{containerId=$ExpectedId;cpuPercent=$cpu;memoryUsageBytes=$used;memoryLimitBytes=$limit;pids=$pids;rawCpuPercent=$value.CPUPerc;rawMemoryUsage=$value.MemUsage}
}
function Invoke-StatsDocker([string]$Arguments) {
    $info=New-Object Diagnostics.ProcessStartInfo
    $info.FileName='docker';$info.Arguments=$Arguments;$info.UseShellExecute=$false;$info.CreateNoWindow=$true
    $info.RedirectStandardOutput=$true;$info.RedirectStandardError=$true
    $child=New-Object Diagnostics.Process;$child.StartInfo=$info;$childStarted=$false
    try {
        $childStarted=$child.Start();if(!$childStarted){throw 'Docker sampler could not start'}
        if(!$child.WaitForExit(5000)){$child.Kill();throw 'Docker sampler command timeout'}
        if($child.ExitCode -ne 0){throw 'Docker sampler command failed'}
        return $child.StandardOutput.ReadToEnd()
    } finally {if($childStarted -and !$child.HasExited){$child.Kill()};$child.Dispose()}
}
if($FunctionsOnly){return}
Assert-StatsTarget $Name $Invocation
$endpoint=(Invoke-StatsDocker 'context inspect --format {{.Endpoints.docker.Host}}').Trim()
if(!$endpoint.StartsWith('npipe:////./pipe/') -or ($env:DOCKER_HOST -and !$env:DOCKER_HOST.StartsWith('npipe:////./pipe/'))){throw 'Local Windows Docker endpoint required'}
$facts=(Invoke-StatsDocker ('inspect --format "{{json .Config.Labels}}{{println}}{{.Id}}{{println}}{{.State.Running}}" '+$Name)).Trim() -split '\r?\n'
if($facts.Count -ne 3){throw 'Incomplete ownership facts'}
$labels=$facts[0]|ConvertFrom-Json;$containerId=$facts[1]
if($labels.'penx.test-invocation' -cne $Invocation -or $labels.'penx.disposable-test' -ne 'true' -or $facts[2] -ne 'true' -or $containerId -cnotmatch '^[a-f0-9]{64}$'){throw 'Disposable stats ownership mismatch'}
while(!(Test-Path -LiteralPath $StopPath)) {
    $started=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $row=Convert-StatsRow (Invoke-StatsDocker ('stats --no-stream --no-trunc --format "{{json .}}" '+$containerId)) $containerId
    $row.collectionStartEpochMs=$started;$row.epochMs=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    Add-Content -LiteralPath $OutputPath -Value ($row|ConvertTo-Json -Compress) -Encoding UTF8
    Start-Sleep -Milliseconds 2000
}
