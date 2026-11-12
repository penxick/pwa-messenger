# Disposable PostgreSQL only. Never accepts a production URL, credentials or volume.
param([string]$Image = 'postgres:18.6')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$name = 'penx-test-' + [Guid]::NewGuid().ToString('N')
$password = [Guid]::NewGuid().ToString('N')
$created = $false
Push-Location (Join-Path $root 'backend')
try {
    & docker image inspect $Image *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Local PostgreSQL image unavailable. No automatic pull or Docker startup.' }
    & docker run --detach --name $name --label penx.disposable-test=true --network bridge --publish '127.0.0.1::5432' --tmpfs '/var/lib/postgresql:rw' --env POSTGRES_DB=penx_fixture --env POSTGRES_USER=penx_fixture --env "POSTGRES_PASSWORD=$password" $Image | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create disposable PostgreSQL' }
    $created = $true
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        & docker exec $name pg_isready -U penx_fixture -d penx_fixture *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (!$ready) { throw 'Disposable PostgreSQL did not become ready' }
    & docker exec $name psql -U penx_fixture -d penx_fixture -v ON_ERROR_STOP=1 -c "CREATE TABLE restore_probe(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, payload text NOT NULL); INSERT INTO restore_probe(payload) SELECT 'fixture-' || n FROM generate_series(1,1000) n;"
    if ($LASTEXITCODE -ne 0) { throw 'Backup fixture failed' }
    & docker exec $name pg_dump -U penx_fixture -d penx_fixture -Fc -f /tmp/fixture.dump
    if ($LASTEXITCODE -ne 0) { throw 'Dump failed' }
    & docker exec $name createdb -U penx_fixture penx_restored
    if ($LASTEXITCODE -ne 0) { throw 'Restore database creation failed' }
    & docker exec $name pg_restore -U penx_fixture -d penx_restored --exit-on-error /tmp/fixture.dump
    if ($LASTEXITCODE -ne 0) { throw 'Restore failed' }
    $check = "SELECT count(*) || ':' || md5(string_agg(id::text || ':' || payload, ',' ORDER BY id)) FROM restore_probe"
    $original = & docker exec $name psql -U penx_fixture -d penx_fixture -At -c $check
    if ($LASTEXITCODE -ne 0) { throw 'Source verification failed' }
    $restored = & docker exec $name psql -U penx_fixture -d penx_restored -At -c $check
    if ($LASTEXITCODE -ne 0 -or $original -ne $restored) { throw 'Restored data mismatch' }
    $nextId = & docker exec $name psql -U penx_fixture -d penx_restored -At -c "INSERT INTO restore_probe(payload) VALUES ('after-restore') RETURNING id"
    if ($LASTEXITCODE -ne 0 -or $nextId[0] -ne '1001') { throw 'Restored identity sequence mismatch' }
    Write-Output "RESTORE OK: 1000 rows, checksum and identity sequence verified"
    $binding = (& docker port $name '5432/tcp').Trim()
    if ($LASTEXITCODE -ne 0 -or $binding -notmatch '^127\.0\.0\.1:(\d+)$') { throw 'Unexpected test port binding' }
    $port = $Matches[1]
    $url = "jdbc:postgresql://127.0.0.1:${port}/penx_fixture"
    & .\mvnw.cmd -B -ntp '-Dtest=ChatRegressionTest,ChatConcurrencyTest,HistoryPlanTest,MessengerApplicationTests' '-DargLine=-Xmx256m' "-Dspring.datasource.url=$url" '-Dspring.datasource.driver-class-name=org.postgresql.Driver' '-Dspring.datasource.username=penx_fixture' "-Dspring.datasource.password=$password" test
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL regression failed' }
} finally {
    if ($created) {
        # Only this invocation's random container, no volumes and no compose operations.
        & docker rm --force $name | Out-Null
        if ($LASTEXITCODE -ne 0) { Write-Warning "Could not remove disposable container $name" }
    }
    Pop-Location
}
