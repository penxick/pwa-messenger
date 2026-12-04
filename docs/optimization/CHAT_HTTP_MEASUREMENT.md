# Настоящий HTTP: compact список и раздельный send ack — 14.11.2026

Измеряется текущий backend, не исторические версии. Новая серия TwoClientHttpTest:12synthetic chats/3pins,12аватаров32KiB (валидный padded1×1PNG),2warmup+30измеряемых пар. Порядок legacy/compact чередуется; один прогретый HttpClient, случайный loopback Spring port. В каждой выдаче проверяются12строк/3pins, legacy bytes, protected compact URL; после нормализации avatarUrl совпадают все поля и порядок. Ответы получены полностью; JSON validation находится за пределами таймера списка.

## PostgreSQL18.6 / Java21.0.9

| Показатель | Legacy | Compact |
|---|---:|---:|
| Список, p50 ms |21.6968|20.3894|
| Список, p95 ms |27.8378|25.1552|
| UTF-8 JSON bytes |530113|6739|

Compact уменьшил тело этого списка на98.73%. Наблюдаемая разница p50 всего1.3074ms; она не доказывает устойчивое ускорение приложения или browser paint. Последующие avatar GET/decode не входят в сравнение. Не утверждается уменьшение чтения avatar TEXT из PostgreSQL: преобразование представления выполняется после service DTO. CPU/RSS/SQL I/O этой серией не измеряются.

Существующие30send samples разделены без удаления старых aggregate fields:

| Текущий HTTP путь | p50 ms | p95 ms |
|---|---:|---:|
| Send→полное тело POST ack |11.7051|13.1006|
| Последующий receiver GET→полное тело |7.5204|8.7733|
| Исходный aggregate send+GET+parse/assert |19.5472|21.2661|

Send ack включает JSON preparation, HTTP/server и чтение всего ответа. Receiver GET начинается после разбора ack и проверки id. Сумма percentile не равна percentile суммы. Нет polling wait, browser rendering, Push или физической сети; это не доставка до появления у пользователя. Старый TWO_CLIENT_HTTP.json с другим запуском не является парным baseline этих чисел, улучшение57.58→19.55ms не заявляется.

## Воспроизводимость и границы

Raw: CHAT_HTTP_PG_CHAT_LIST_HTTP_COMPARISON.json, CHAT_HTTP_PG_TWO_CLIENT_HTTP.json и CHAT_HTTP_PG_HISTORY_HTTP_COMPARISON.json. Каждый содержит UTC время, JDK/DB версии и SHA256 TwoClientHttpTest.java; samples сохранены. H2 результаты сохраняются отдельно с префиксом CHAT_HTTP_H2_, не смешиваются с PostgreSQL.

Команда PostgreSQL: существующий scripts/Test-Postgres.ps1 -Image postgres:18 с JAVA_HOME Java21. Локальный тег postgres:18.6 отсутствовал, существующий postgres:18 сообщил18.6. Runner использовал только собственный одноразовый контейнер/tmpfs, без рабочих volumes.29tests/0errors/0skips, dump/restore1000probe/8tables/100linkedmessages/identity/index/idempotency прошли; временный контейнер удалён. ID/StartedAt/running всех3рабочих контейнеров совпали до/после. Sandbox pipe отказ преодолён разрешённым запуском; Docker Engine29.8.1 был доступен, рабочие сервисы не изменялись.

Один host/JVM/workload,32KiB аватары одинаковы, TLS/compression/device не моделируются. Host load/JIT/CPU не изолированы; n30/p95 не production tail latency или confidence interval. Настоящие baseline/current UI readiness, warm list, minute traffic и sustained CPU/RSS остаются отдельными пробелами.

Независимое read-only ревью блокеров не выявило; по замечанию о происхождении raw добавлены версии/время/test-source hash. Изменены только тест/отчёты; приложение/SQL/зависимости/Docker config/Push не менялись, SSE не включался. Финальный общий прогон86backend tests/84passed/2expected skips,0failures/errors, BUILD SUCCESS;45Node/lint/build и Compose config --quiet прошли. Независимо пересчитаны30samples/p50/p95 и проверен test-source SHA256 во всех6PG/H2 raw reports. Dev/prod browser suites не повторялись: приложение/frontend specs не менялись.

Отдельная H2 серия полного прогона: legacy/compact body530114/6740bytes; p50 8.9863/7.2171ms, p95 12.1031/12.6214ms. У compact p95 выше, поэтому экономия bytes не объявляется устойчивым tail-latency выигрышем. H2/PG тайминги друг с другом не сравниваются как оценка скорости БД.
