# This test owns one disposable PostgreSQL container and synthetic fixtures only.
param([string]$Image = 'postgres:18', [string]$TestClasses = 'AttachmentPreviewHttpTest,MediaLiveHttpTest')
$ErrorActionPreference = 'Stop'
$invocation = [Guid]::NewGuid().ToString('N')
$name = 'penx-media-test-' + $invocation
$password = [Guid]::NewGuid().ToString('N')
$created = $false
$root = Split-Path $PSScriptRoot -Parent
try {
    & docker image inspect $Image *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Local PostgreSQL test image is unavailable' }
    & docker run --detach --name $name --label "penx.media-test=$invocation" --network bridge --publish '127.0.0.1::5432' --tmpfs '/var/lib/postgresql:rw' --env POSTGRES_DB=penx_fixture --env POSTGRES_USER=penx_fixture --env "POSTGRES_PASSWORD=$password" $Image | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create disposable PostgreSQL' }
    $created = $true
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        & docker exec $name pg_isready -h 127.0.0.1 -U penx_fixture -d penx_fixture *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (!$ready) { throw 'Disposable PostgreSQL did not become ready' }
    & docker exec $name createdb -U penx_fixture migration_fixture
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create migration fixture' }
    $schema = @'
CREATE TABLE users(id bigint PRIMARY KEY);
CREATE TABLE messages(id bigint PRIMARY KEY);
CREATE TABLE attachments(id bigint PRIMARY KEY);
INSERT INTO users VALUES (1);
INSERT INTO messages VALUES (2);
INSERT INTO attachments VALUES (3);
'@
    $schema | & docker exec -i $name psql -U penx_fixture -d migration_fixture -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create migration fixture schema' }
    $migration = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'sql/Add-MessageMediaView.sql') -Raw
    foreach ($attempt in 1..2) {
        $migration | & docker exec -i $name psql -U penx_fixture -d migration_fixture -v ON_ERROR_STOP=1
        if ($LASTEXITCODE -ne 0) { throw 'Media migration failed' }
    }
    $verify = @'
DO $$ BEGIN
  IF (SELECT count(*) FROM attachments WHERE id=3 AND media_duration_seconds IS NULL) <> 1 THEN RAISE EXCEPTION 'existing attachment changed'; END IF;
  INSERT INTO message_media_view(message_id,user_id) VALUES (2,1);
  DELETE FROM messages WHERE id=2;
  IF EXISTS (SELECT 1 FROM message_media_view) THEN RAISE EXCEPTION 'message cascade failed'; END IF;
END $$;
'@
    $verify | & docker exec -i $name psql -U penx_fixture -d migration_fixture -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'Media migration verification failed' }
    Write-Output 'MEDIA MIGRATION OK: existing rows retained, repeat application and message cascade verified'
    $binding = (& docker port $name '5432/tcp').Trim()
    if ($LASTEXITCODE -ne 0 -or $binding -notmatch '^127\.0\.0\.1:(\d+)$') { throw 'Unexpected test port binding' }
    $url = "jdbc:postgresql://127.0.0.1:$($Matches[1])/penx_fixture"
    Push-Location (Join-Path $root 'backend')
    try {
        & .\mvnw.cmd -B -ntp "-Dtest=$TestClasses" '-Dpenx.media.browser=true' '-DargLine=-Xmx256m -Djava.awt.headless=true' '-Dspring.jpa.hibernate.ddl-auto=create' "-Dspring.datasource.url=$url" '-Dspring.datasource.driver-class-name=org.postgresql.Driver' '-Dspring.datasource.username=penx_fixture' "-Dspring.datasource.password=$password" test
        if ($LASTEXITCODE -ne 0) { throw 'Media API tests failed' }
    } finally { Pop-Location }
} finally {
    if ($created) {
        & docker rm --force $name | Out-Null
        if ($LASTEXITCODE -ne 0) { Write-Warning "Could not remove disposable test container $name" }
    }
}
