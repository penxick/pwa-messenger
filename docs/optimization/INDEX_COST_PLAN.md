# Стоимость индекса истории — 14.11.2026

Цель: дополнить прежний EXPLAIN чтения измерением цены вставок и WAL. Рабочий DDL и приложение не меняются.

Существующий Test-Postgres.ps1 получает opt-in MeasureIndex; запросы исполняются только в его случайном tmpfs-контейнере после стандартных21тестов и restore checks. Новый SQL использует собственную synthetic schema, две одинаковые logged таблицы с PK, одна дополнительно с btree(chat_id,id). По100000строк, sparse old chat, одинаковые33пакета по500вставок. Первые3rounds warmup,30пар измеряются с чередованием порядка. EXPLAIN ANALYZE BUFFERS WAL фиксирует SQL Execution Time и WAL, отдельные SELECT/INSERT. Результаты и эквивалентность данных сохраняются JSON.

Владельцы: index_write_fixture — только SQL; root — runner, проверка/запуск и отчёт. Ни один параметр runner не принимает рабочий URL/volume/credentials. Образ уже установлен, без pull/start Docker. После выполнения удаляется только созданный контейнер.

Ограничения: synthetic single-table/workload, тёплый tmpfs, без конкурирующих приложений, реального storage latency, физических durability/power-loss и полной Java/HTTP операции. Не выдавать SQL timing за сообщение→paint или production throughput. Итоговое решение об индексе в работающей БД по-прежнему требует отдельного подтверждения.
