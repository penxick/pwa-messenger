# Latest selection на большой собственной истории — 15.11.2026

Продолжение FREQUENT_SQL.md без новой правки приложения: существующий grouped repository query проверен в трёх распределениях. Реальный Hibernate SQL и старый correlated control захватываются на небольшом наборе, затем выполняются PreparedStatement с теми же12chat IDs. PostgreSQL18.6 только в nonce-owned disposable runner; тест @Transactional, candidate index откатывается вместе с данными.

## Данные и фактические SQL executor timings

12чатов owner. Сначала по50сообщений; затем первый чат доводится до100000, остальные остаются по50; после этого постороннему чату добавляется100000сообщений. Expected latest IDs сохраняются копией для каждой фазы, не вычисляются проверяемым aggregate. Тексты короткие synthetic TEXT, нет avatar/attachments/реальных пользовательских данных.

| Распределение | Owned messages | Foreign messages | Grouped SQL ms | Historical control |
|---|---:|---:|---:|---|
| Small owned |600|0|0.253|17.113ms|
| Dense owned |100550|0|21.425|cancelled explain≈5002.4ms|
| Dense owned + foreign |100550|100000|29.635|cancelled explain≈5002.9ms|

После всех трёх cases добавлен только fixture index messages(chat_id,id): финальный grouped27.722ms, control249.130ms;12полных fetched rows/digest совпали, grouped before/after digest тоже совпал. Этот индекс не добавлен в schema/migrations/рабочую БД.

Группировка завершилась до5s bound в каждом случае. Проверены12latest IDs, row count и полные row digests там, где control завершился. Для двух отменённых controls полного сравнения строк доиндекса нет; known IDs и последующее сравнение с indexed control защищают результат. SQLState57014/стадия/elapsed сохранены, cancelled time не трактуется как завершённое Execution Time или коэффициент ускорения.

## Проверки и границы

31PostgreSQL tests/0failures/0skips, dump/restore1000probe/8tables/100linkedmessages/identity/index/idempotency прошли. Одноразовый контейнер удалён;3рабочих IDs/StartedAt/running совпали. Read-only review без блокеров. Offline verification проверила размеры трёх cases, binding shapes, known IDs/digests/cancellation stages,2source hashes и идентичность SQL с предыдущим частотным raw.

DENSE_LATEST_CURRENT.json хранит планы/SQL/синтетические bindings, expected IDs и JDK/DB/source hashes. Предыдущий FREQUENT_SQL_PLANS_CURRENT.json остаётся исторической серией с source snapshot codex/optimization-latest-grouping, а не новой серией на изменённом тестовом harness.

Полный backend с opt-in real browser: 96 tests / 89 passed / 7 expected skips / 0 failures/errors, BUILD SUCCESS. Пропуски: 3 PG-only и 4 отдельных opt-in measurement теста. Lint, build, 45 Node tests, Compose config, 70 dev browser и 63 production browser / 7 source-inspection skips прошли. Entry index-C5fKdjSk.js 373.55 kB / gzip 111.19 kB не изменился. Контрольная Git-точка — codex/validation-dense-latest; основной index и ветка сохраняются.

Это один последовательный synthetic warm-cache прогон в фиксированном порядке; не распределение p50/p95/HTTP, не production capacity/физический disk/durability. Неподтверждены миллионы owned сообщений, иные распределения/большой payload/TOAST, concurrent hot chat и новые write/WAL costs. Данные не коммитятся, visibility map/cache могут отличаться от production. Grouped query всё ещё обрабатывает запрошенные истории. Нет нового before/after CPU/RAM/load доказательства и нового app speedup в этом блоке: это расширенная проверка ранее внесённого исправления.

Повторение: существующий scripts/Test-Postgres.ps1 -Image postgres:18 с JAVA_HOME21; отдельные load flags не нужны. На H2 новый PG-only тест штатно skipped. Рабочие Docker/DB/volumes/uploads/ключи/Push не менялись, SSE не включался, deployment не выполнялся.
