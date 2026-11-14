$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../backend/src/test/load/ContainerStats.ps1') -FunctionsOnly
function Rejects([scriptblock]$Action){$failed=$false;try{& $Action}catch{$failed=$true};if(!$failed){throw 'Expected rejection'}}
$nonce='a'*32;$id='b'*64
Assert-StatsTarget ('penx-test-'+$nonce) $nonce
Rejects {Assert-StatsTarget 'pwa-messenger-database-1' $nonce}
Rejects {Assert-StatsTarget ('penx-test-'+$nonce) 'invalid'}
if((Convert-MetricBytes '1.5MiB') -ne 1572864 -or (Convert-MetricBytes '2GB') -ne 2000000000 -or (Convert-MetricBytes '32B') -ne 32){throw 'Unit conversion mismatch'}
Rejects {Convert-MetricBytes '20unknown'}
$json=@{ID=$id;CPUPerc='125.50%';MemUsage='1.5MiB / 2GiB';PIDs='6'}|ConvertTo-Json -Compress
$row=Convert-StatsRow $json $id
if($row.cpuPercent -ne 125.5 -or $row.memoryUsageBytes -ne 1572864 -or $row.memoryLimitBytes -ne 2147483648){throw 'Stats conversion mismatch'}
Rejects {Convert-StatsRow $json ('c'*64)}
Rejects {Convert-StatsRow ($json.Replace('1.5MiB','0B')) $id}
Write-Output 'Container stats ownership/units/ID/value checks passed (no Docker calls)'
