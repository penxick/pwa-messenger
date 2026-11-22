# Disposable PostgreSQL only. Never accepts a production URL, credentials or volume.
param([string]$Image = 'postgres:18.6', [switch]$MeasureIndex, [switch]$MeasureChatLoad, [switch]$FunctionalOnly)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$invocation = [Guid]::NewGuid().ToString('N')
$name = 'penx-test-' + $invocation
$password = [Guid]::NewGuid().ToString('N')
$created = $false
Push-Location (Join-Path $root 'backend')
try {
    & docker info --format '{{.ServerVersion}}' *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker Engine unavailable. No automatic startup or changes to working services.' }
    & docker image inspect $Image *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Local PostgreSQL image unavailable. No automatic pull or Docker startup.' }
    & docker run --detach --name $name --label penx.disposable-test=true --label "penx.test-invocation=$invocation" --network bridge --publish '127.0.0.1::5432' --tmpfs '/var/lib/postgresql:rw' --env POSTGRES_DB=penx_fixture --env POSTGRES_USER=penx_fixture --env "POSTGRES_PASSWORD=$password" $Image | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create disposable PostgreSQL' }
    $created = $true
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        # Wait for the final TCP listener, not the temporary initialization socket.
        & docker exec $name pg_isready -h 127.0.0.1 -U penx_fixture -d penx_fixture *> $null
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
    $testClasses = 'ChatRegressionTest,ChatConcurrencyTest,HistoryPlanTest,AuthenticatedChatTest,AttachmentPreviewHttpTest,TwoClientHttpTest,AccountHttpRegressionTest,PrivacyHttpTest,MessengerApplicationTests'
    if ($FunctionalOnly) { $testClasses = $testClasses.Replace(',HistoryPlanTest', '') }
    & .\mvnw.cmd -B -ntp "-Dtest=$testClasses" '-DargLine=-Xmx256m -Djava.awt.headless=true' '-Dspring.jpa.hibernate.ddl-auto=create' "-Dspring.datasource.url=$url" '-Dspring.datasource.driver-class-name=org.postgresql.Driver' '-Dspring.datasource.username=penx_fixture' "-Dspring.datasource.password=$password" test
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL regression failed' }
    # Verify the privacy audience backfill against a synthetic legacy row, preserving the
    # explicit allow/deny lists and rejecting CONTACTS after a repeatable application.
    $privacyFixture = $invocation.Substring(0, 12)
    $privacyUserId = & docker exec $name psql -U penx_fixture -d penx_fixture -qAt -v ON_ERROR_STOP=1 -c "INSERT INTO public.users(public_id,username,email,password,created_at,email_verified) VALUES ('privacy_$privacyFixture','Privacy fixture','privacy_$privacyFixture@test.invalid','synthetic',now(),false) RETURNING id"
    if ($LASTEXITCODE -ne 0 -or !$privacyUserId) { throw 'Privacy migration fixture user creation failed' }
    & docker exec $name psql -U penx_fixture -d penx_fixture -v ON_ERROR_STOP=1 -c "INSERT INTO public.user_privacy_rules(user_id,field,audience,allow_ids,deny_ids) VALUES ($privacyUserId,'birthday','CONTACTS','101,102','102')"
    if ($LASTEXITCODE -ne 0) { throw 'Privacy migration fixture row creation failed' }
    $privacySql = Get-Content (Join-Path $PSScriptRoot 'sql/Migrate-PrivacyContactsToNobody.sql') -Raw
    foreach ($attempt in 1..2) {
        $privacySql | & docker exec -i $name psql -U penx_fixture -d penx_fixture -v ON_ERROR_STOP=1
        if ($LASTEXITCODE -ne 0) { throw 'Privacy backfill or repeat application failed' }
    }
    $privacyState = & docker exec $name psql -U penx_fixture -d penx_fixture -At -v ON_ERROR_STOP=1 -c "SELECT audience || ':' || allow_ids || ':' || deny_ids FROM public.user_privacy_rules WHERE user_id=$privacyUserId AND field='birthday'"
    if ($LASTEXITCODE -ne 0 -or $privacyState.Trim() -ne 'NOBODY:101,102:102') { throw 'Privacy backfill changed exception lists or failed to set NOBODY' }
    $rejectProbe = "DO `$`$ BEGIN BEGIN INSERT INTO public.user_privacy_rules(user_id,field,audience,allow_ids,deny_ids) VALUES ($privacyUserId,'presence','CONTACTS','',''); RAISE EXCEPTION 'CONTACTS unexpectedly accepted'; EXCEPTION WHEN check_violation THEN NULL; END; END `$`$;"
    & docker exec $name psql -U penx_fixture -d penx_fixture -v ON_ERROR_STOP=1 -c $rejectProbe
    if ($LASTEXITCODE -ne 0) { throw 'Privacy audience check still accepts CONTACTS' }
    Write-Output 'PRIVACY MIGRATION OK: legacy CONTACTS mapped to NOBODY, exceptions preserved, repeatable, and CONTACTS rejected'
    # Only in our disposable database: reproduce the old schema after the JVM has exited.
    & docker exec $name psql -U penx_fixture -d penx_fixture -v ON_ERROR_STOP=1 -c 'ALTER TABLE public.messages DROP COLUMN client_request_id'
    if ($LASTEXITCODE -ne 0) { throw 'Legacy schema fixture failed' }
    $legacyCheck = "SELECT count(*) || ':' || coalesce(md5(string_agg((to_jsonb(m)-'client_request_id')::text, ',' ORDER BY id)), 'empty') FROM messages m"
    $legacyRows = & docker exec $name psql -U penx_fixture -d penx_fixture -At -c $legacyCheck
    if ($LASTEXITCODE -ne 0 -or $legacyRows -match '^0:') { throw 'Nonempty legacy message fixture required' }
    $idempotencySql = Get-Content (Join-Path $PSScriptRoot 'sql/Add-MessageIdempotency.sql') -Raw
    foreach ($attempt in 1..2) {
        $idempotencySql | & docker exec -i $name psql -U penx_fixture -d penx_fixture -v ON_ERROR_STOP=1
        if ($LASTEXITCODE -ne 0) { throw 'Idempotency migration or repeat application failed' }
    }
    $migratedRows = & docker exec $name psql -U penx_fixture -d penx_fixture -At -c $legacyCheck
    if ($LASTEXITCODE -ne 0 -or $legacyRows -ne $migratedRows) { throw 'Legacy messages changed during additive migration' }
    Write-Output 'IDEMPOTENCY MIGRATION OK: legacy messages unchanged, repeat application verified'
    # Context recreation can leave empty application tables. Seed a connected conversation explicitly.
    $restoreFixture = @'
WITH fixture_users AS (
    INSERT INTO users(public_id,username,email,password,created_at,email_verified)
    SELECT 'restore_fixture_' || n, 'Restore fixture ' || n, 'restore_fixture_' || n || '@test.invalid', 'synthetic', now(), false
    FROM generate_series(1,2) n RETURNING id
), fixture_chat AS (
    INSERT INTO chats(type,created_at) VALUES ('PRIVATE',now()) RETURNING id
), fixture_members AS (
    INSERT INTO chat_members(chat_id,user_id,role,joined_at,notifications_muted)
    SELECT c.id,u.id,'MEMBER',now(),false FROM fixture_chat c CROSS JOIN fixture_users u RETURNING chat_id
)
INSERT INTO messages(chat_id,sender_id,type,text,created_at)
SELECT c.id,(SELECT min(id) FROM fixture_users),'TEXT','restore-message-' || n,now()
FROM fixture_chat c CROSS JOIN generate_series(1,100) n;
'@
    $restoreFixture | & docker exec -i $name psql -U penx_fixture -d penx_fixture -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'Connected application restore fixture failed' }
    $indexSql = Get-Content (Join-Path $PSScriptRoot 'sql/Add-MessageHistoryIndex.sql') -Raw
    foreach ($attempt in 1..2) {
        $indexSql | & docker exec -i $name psql -U penx_fixture -d penx_fixture -v ON_ERROR_STOP=1
        if ($LASTEXITCODE -ne 0) { throw 'Additive message index or repeat application failed' }
    }
    Write-Output 'INDEX OK: concurrent creation and repeat application verified'
    & docker exec $name pg_dump -U penx_fixture -d penx_fixture -Fc -f /tmp/application.dump
    if ($LASTEXITCODE -ne 0) { throw 'Application dump failed' }
    & docker exec $name createdb -U penx_fixture penx_app_restored
    if ($LASTEXITCODE -ne 0) { throw 'Application restore database failed' }
    & docker exec $name pg_restore -U penx_fixture -d penx_app_restored --exit-on-error /tmp/application.dump
    if ($LASTEXITCODE -ne 0) { throw 'Application restore failed' }
    $tables = @(& docker exec $name psql -U penx_fixture -d penx_fixture -At -c "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")
    if ($LASTEXITCODE -ne 0 -or $tables.Count -lt 2) { throw 'Application tables unavailable' }
    foreach ($table in $tables) {
        if ($table -notmatch '^[a-z_]+$') { throw 'Unexpected fixture table name' }
        $query = "SELECT count(*) || ':' || coalesce(md5(string_agg(row_to_json(t)::text, ',' ORDER BY row_to_json(t)::text)), 'empty') FROM $table t"
        $sourceRows = & docker exec $name psql -U penx_fixture -d penx_fixture -At -c $query
        if ($LASTEXITCODE -ne 0) { throw 'Application source checksum failed' }
        $restoredRows = & docker exec $name psql -U penx_fixture -d penx_app_restored -At -c $query
        if ($LASTEXITCODE -ne 0 -or $sourceRows -ne $restoredRows) { throw "Application restore mismatch: $table" }
    }
    Write-Output "APPLICATION RESTORE OK: $($tables.Count) tables verified"
    $linked = & docker exec $name psql -U penx_fixture -d penx_app_restored -At -c "SELECT count(*) FROM messages m JOIN users u ON u.id=m.sender_id JOIN chat_members cm ON cm.user_id=u.id AND cm.chat_id=m.chat_id WHERE u.public_id='restore_fixture_1' AND m.text LIKE 'restore-message-%'"
    if ($LASTEXITCODE -ne 0 -or $linked -ne '100') { throw 'Restored conversation relationship mismatch' }
    $sequence = & docker exec $name psql -U penx_fixture -d penx_app_restored -At -c "WITH previous AS (SELECT max(id) AS id FROM messages), inserted AS (INSERT INTO messages(chat_id,sender_id,type,text,created_at) SELECT m.chat_id,m.sender_id,'TEXT','after-restore',now() FROM messages m JOIN users u ON u.id=m.sender_id WHERE u.public_id='restore_fixture_1' LIMIT 1 RETURNING id) SELECT inserted.id > previous.id FROM inserted CROSS JOIN previous"
    if ($LASTEXITCODE -ne 0 -or $sequence -ne 't') { throw 'Restored message identity mismatch' }
    Write-Output 'CONVERSATION RESTORE OK: 100 linked messages and next message identity verified'
    $restoredIndex = & docker exec $name psql -U penx_fixture -d penx_app_restored -At -c "SELECT indisvalid AND indisready FROM pg_index WHERE indexrelid=to_regclass('public.penx_messages_chat_id_idx')"
    if ($LASTEXITCODE -ne 0 -or $restoredIndex -ne 't') { throw 'Restored message index invalid or missing' }
    Write-Output 'INDEX RESTORE OK: ready and valid'
    $idempotencySql | & docker exec -i $name psql -U penx_fixture -d penx_app_restored -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'Restored idempotency schema validation failed' }
    Write-Output 'IDEMPOTENCY RESTORE OK: column and unique index verified'
    if ($MeasureIndex) {
        $benchmarkSql = Get-Content (Join-Path $PSScriptRoot 'sql/Measure-MessageIndex.sql') -Raw
        $measurement = @($benchmarkSql | & docker exec -i $name psql -X -U penx_fixture -d penx_fixture -qAt -v ON_ERROR_STOP=1) -join [Environment]::NewLine
        if ($LASTEXITCODE -ne 0) { throw 'Disposable index measurement failed' }
        $report = $measurement | ConvertFrom-Json -ErrorAction Stop
        if (!$report.samples -or !$report.summary) { throw 'Incomplete index measurement report' }
        [IO.File]::WriteAllText((Join-Path $root 'docs/optimization/INDEX_WRITE_COMPARISON.json'), $measurement + [Environment]::NewLine)
        Write-Output "INDEX MEASUREMENT OK: $($report.samples.Count) SQL samples; disposable fixture only"
    }
    if ($MeasureChatLoad) {
        # Only after restore checks: this isolated test owns create-drop in penx_fixture.
        & .\mvnw.cmd -B -ntp '-Dtest=SustainedChatHttpLoadTest' '-Dpenx.chat.load=true' '-Dpenx.chat.load.postgres=true' "-Dpenx.load.container=$name" "-Dpenx.load.invocation=$invocation" '-DargLine=-Xmx256m -Djava.awt.headless=true' "-Dspring.datasource.url=$url" '-Dspring.datasource.username=penx_fixture' "-Dspring.datasource.password=$password" test
        if ($LASTEXITCODE -ne 0) { throw 'Disposable PostgreSQL chat load failed' }
        Copy-Item -LiteralPath 'target/sustained-chat-load.json' -Destination (Join-Path $root 'docs/optimization/SUSTAINED_CHAT_POSTGRES_CURRENT.json')
        Write-Output 'CHAT LOAD OK: owned disposable PostgreSQL only'
    }
} finally {
    if (!$created) {
        # A failed run may still have created a stopped container. Only our nonce
        # permits cleanup; never remove an unrelated container on name collision.
        $labelsJson = & docker inspect --format '{{json .Config.Labels}}' $name 2>$null
        if ($LASTEXITCODE -eq 0 -and $labelsJson) {
            try {
                $labels = $labelsJson | ConvertFrom-Json -ErrorAction Stop
                $created = $labels.'penx.test-invocation' -eq $invocation
            } catch {
                $created = $false
            }
        }
    }
    if ($created) {
        # Only this invocation's random container, no volumes and no compose operations.
        & docker rm --force $name | Out-Null
        if ($LASTEXITCODE -ne 0) { Write-Warning "Could not remove disposable container $name" }
    }
    Pop-Location
}
