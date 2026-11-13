# Цена индекса истории — 14.11.2026

Измерено opt-in запуском `./scripts/Test-Postgres.ps1 -Image postgres:18 -MeasureIndex`, исключительно в случайном disposable контейнере PostgreSQL18.6, tmpfs, отдельная schema penx_index_bench. Перед замером остальные тестовые Chrome/Java процессы завершены; CPU хоста не выделен эксклюзивно, работающие сервисы не останавливались.

Две logged таблицы: одинаковые PK и данные, у indexed дополнительно btree(chat_id,id). По100000исходных строк512B payload; старый sparse chat7 содержит100строк. Каждый round добавляет500одинаковых строк других чатов, затем читает последние50chat7. Три warmup rounds и30измеряемых пар с чередованием порядка. EXPLAIN ANALYZE BUFFERS WAL; измерены132statement samples, из них120входят в summary. Итоговые116500строк на таблицу побитно эквивалентны по значениям всех колонок.

| SQL операция | Без индекса p50/p95, мс | С индексом p50/p95, мс |
|---|---:|---:|
| INSERT500строк | 1.40 / 1.61 | 2.33 / 4.01 |
| SELECT последних50 sparse chat | 12.09 / 13.04 | 0.03 / 0.04 |

WAL на INSERT500 p50:336260→373020bytes, около+10.9%. Дополнительный индекс после записи занимает5439488bytes (~5.19MiB). Heap обеих таблиц одинаков68173824bytes. Для measured read за30samples: baseline243026shared hits против240у indexed; shared reads равны0у всех четырёх групп. В этом прогоне наблюдались resident shared buffers; один лишь warmup не являлся доказательством этого.

Вывод: индекс полезен для выбранного sparse history запроса и имеет измеримую цену записи/WAL/хранения. Не обещать ускорение всей отправки сообщения по этим числам и не скрывать увеличение стоимости INSERT. Проверка подтверждает ожидаемый tradeoff, а не необходимость немедленного production DDL.

Границы: simplified single-table, одна connection, цикл в одной транзакции; timings исключают отдельный commit/network/JVM/ORM/HTTP/paint. WAL не включает финальный commit и записи samples table. Tmpfs и fsync settings не моделируют физическую durability/SSD/power-loss. Нет конкурентной нагрузки, FK/триггеров и пользовательского распределения. Реальный план ORM изучался отдельно в HISTORY_ORM_EXPLAIN.txt. Полный baseline миграций и согласованное восстановление БД/uploads остаются открытыми.

Сырые samples, summaries, version/settings, размеры и проверки равенства — INDEX_WRITE_COMPARISON.json. PostgreSQL18 вывел некоторые счётчики EXPLAIN как0.00: первоначальный тестовый SQL не принимал прямой bigint cast; исправлено numeric→bigint и весь disposable прогон повторён успешно. Рабочая БД не менялась.

Runner также закрывает edge failed docker run: при неуспехе проверяет nonce label перед удалением оставшегося контейнера. Test-PostgresCleanup.ps1 подменяет все Docker calls и проверяет owned/foreign/absent без Engine. Реальный успешный прогон тоже завершился очисткой; оставшихся disposable labels нет, ID/StartedAt исходных трёх контейнеров сохранены. Рабочий деплой/DDL по-прежнему требует отдельного подтверждения.
