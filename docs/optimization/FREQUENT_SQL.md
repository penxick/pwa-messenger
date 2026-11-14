# Частые SQL и исправление latest selection — 15.11.2026

Локально изменён только JPQL MessageRepository.findLatestForChats. Старый запрос коррелировал max(message.id) с каждой подходящей исторической строкой; новый сначала группирует max(id) по запрошенным chat IDs, затем получает те же сообщения с прежними fetch sender/chat. Глобальный PK id обеспечивает ту же выборку одного последнего сообщения каждого непустого чата. Membership-scoped IDs, DTO/API, clear/read/pin/order и схема не менялись. Миграции, рабочие индексы и Docker deployment не выполнялись.

## Проверяемая причина и RED/GREEN

HistoryPlanTest захватывает реальные Hibernate SELECTs/placeholder shapes на небольшом наборе, затем использует эти SQL с PreparedStatement bindings на synthetic PostgreSQL18.6. Fixture:600сообщений в12чатах owner и100000более новых сообщений постороннего чата;20000extra users с20редкими prefix matches;5000extra private pairs/10000members. Значения все синтетические.

Исходный SQL/первый raw сохранены в codex/measurement-frequent-sql-baseline (9a4f8db). Новый assertion требует завершения актуальной latest выборки без candidate indexes: RED со старым repository query воспроизведён, stage=explain/SQLState57014 примерно5005ms. Затем изменена одна repository annotation; historical JPQL остался только отдельным control в тесте. GREEN и полный runner прошли.

Каждый EXPLAIN ANALYZE и signature SELECT ограничен statement_timeout5000ms и savepoint.57014 означает отмену query pipeline; raw различает cancelledStage и elapsed. В этой серии control отменён именно на explain5005.3284ms. Это не завершённое SQL Execution Time, не HTTP таймер и не доказательство отсутствия возможной внешней cancellation. Savepoint rollback восстанавливает транзакцию/локальные settings.

## Итоговая серия: SQL executor ms

| Запрос | Без candidate indexes | С candidate index set | Строки |
|---|---:|---:|---:|
| Memberships |0.711|0.652|12|
| Historical correlated latest control |cancelled explain≈5005ms|2.018|12|
| Новый grouped latest |0.248|0.214|12|
| Unread counts |14.446|15.588|11|
| Exact Public ID |0.095|0.039|1|
| Prefix Public ID |4.986|0.110|20|

Это один warm synthetic fixture в фиксированном порядке, не p50/p95 или production SLA. В плане нового latest без кандидатов150shared hits/0shared reads; aggregate работает одним проходом на12групп. В historical control с кандидатами подплан выполняется600раз. Процент/кратность ускорения не вычисляются из незавершённого control.

Индексы fixture_list_latest на messages(chat_id,id), fixture_member_user на chat_members(user_id), fixture_public_prefix на users(lower(public_id) text_pattern_ops) создаются только внутри @Transactional и откатываются с fixture. Меняется сразу набор; индивидуальный write/WAL cost не измерен. Prefix использовал functional candidate, но exact уже использует unique index. Membership/unread в этой серии не выбрали новые индексы и существенного выигрыша не показали. Это не основание применять все кандидаты в рабочей БД. Existing message-index write-cost evidence остаётся отдельно в INDEX_WRITE_COST.md.

## Сохранность результата и проверки

Для завершённых before/after сравнены SHA256 полных отсортированных fetched rows; actual grouped result совпал с historical control после кандидатов. Проверены expected latest IDs, exact Public ID, порядок20prefix rows, unread total525 с read/clear boundaries. После EntityManager.clear настоящий getUserChats вернул11видимых чатов и unread525. Отдельные unread каждого чата этим assertion не доказываются; соответствующий код не менялся.

Final PG30tests/0failures/0skips и dump/restore1000probe/8tables/100linkedmessages/identity/index/idempotency прошли. Временный контейнер удалён,3рабочих IDs/StartedAt/running сохранены. Full95backend tests/89passed/6expected skips/0errors BUILD SUCCESS;45Node/lint/build/Compose config,70dev browser и63production/7expected source-inspection skips прошли. Два PG-only tests и4отдельных opt-in measurements в normal наборе skipped. Entry index-C5fKdjSk.js373.55kB/gzip111.19kB не менялся.

Независимое review production-query semantics и test evidence без блокеров. Offline verification проверила6captured SQL/binding shapes, планы/row counts/digests/unread525/test-source hash и совпадение historical control с baseline checkpoint. Raw FREQUENT_SQL_PLANS_CURRENT.json содержит synthetic bindings/SQL/plans/hashes, без реальных данных и JWT.

Context7 использован с обезличенным вопросом: проверены [IN subquery](https://github.com/hibernate/hibernate-orm/blob/6.6.59/documentation/src/main/asciidoc/querylanguage/Expressions.adoc) и [aggregate/group by](https://github.com/hibernate/hibernate-orm/blob/6.6.59/documentation/src/main/asciidoc/querylanguage/Relational.adoc) в документации семействаHibernate6.6; реальная проверка выполнена на установленном6.6.45.Final, Java21/PostgreSQL18.6/H2.

Остаток: huge owned history, несколько распределений/повторные серии, реальный HTTP before/after на этих объёмах, write/WAL для новых index candidates, конкурентная нагрузка/устройства/Push. Новый grouped query всё ещё читает запрошенные истории. Рабочие DB/volumes/uploads/ключи/Web Push не трогались, SSE не включён; локальная правка требует отдельного подтверждения рабочего deployment.

Последующая проверка — [DENSE_LATEST.md](DENSE_LATEST.md): 100550 owned messages, затем плюс 100000 foreign, известные latest IDs и завершённые full row digests проверены. Это отдельный raw DENSE_LATEST_CURRENT.json; приведённая выше серия и её source hash не перезаписаны. Проверка миллионов сообщений, повторные распределения и реальный HTTP before/after остаются открыты.
