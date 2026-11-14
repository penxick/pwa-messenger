# Метрики одноразового PostgreSQL-контейнера — 15.11.2026

Новая bounded PG-backed load серия дополняет JVM metrics ресурсами DB component. Использованы прежние4owners/48chats/1680seed messages,20s warmup/180s measured/20s idle/4recovery; external Node HTTP client, Windows Spring JVM, отдельный Docker Desktop/WSL2 PostgreSQL18.6 в tmpfs. API/приложение/SQL/schema рабочей БД не менялись.

## Изоляция и метод

ContainerStats.ps1 перед сбором проверяет имя penx-test-<nonce>, локальный named-pipe endpoint, nonce/disposable labels и Running. Затем фиксирует полный неизменяемый64hex ID. Каждый вызов `docker stats --no-stream --no-trunc` адресован только этому ID, каждый JSON row должен содержать тот же ID. Сэмплер не выполняет exec/SQL, не читает stats рабочих контейнеров и не управляет их жизненным циклом.

PowerShell и Docker CLI processes скрыты, CLI invocation ограничен5s, между сборами2s паузы. Node проверяет готовность, liveness после warmup, exit code и coverage всех фаз; stop path/owned target files/processes очищаются. В default H2 mode дополнительный sampler не запускается.

Сохраняются CPU% и memory string ровно в представлении CLI, преобразованные bytes, PIDs и время начала/окончания команды. По [официальному Docker stats reference](https://docs.docker.com/reference/cli/docker/container/stats/) Linux CLI вычитает cache из memory usage; поэтому это не PostgreSQL process RSS и не JVM heap. CLI округляет строковые значения, переведённые bytes остаются приближёнными. PIDs включают процессы/потоки и не являются числом DB connections.

## Наблюдения новой серии

Всего67rows одного ID. В таблицу фазы включены только commands, начатые и завершённые внутри фазы:6warmup/54measured/6idle, одна запись вне фаз. Эти boundaries не превращают Docker CPU snapshots в точный фазовый интеграл CPU и могут не совпадать с внутренним интервалом CPU delta Engine.

| Фаза | Samples | Docker reported CPU% min–max | CLI memory MiB min–max | PIDs min–max |
|---|---:|---:|---:|---:|
| Warmup |6|0.51–1.91|189.6–190.6|19–19|
| Measured |54|0.13–10.27|191.5–196.3|19–20|
| Idle |6|0.00–0.70|193.0–193.1|19–19|

Это sampled ranges, не гарантированные пики, capacity/утечки или time-weighted average. С JVM Windows Working Set их нельзя складывать как точный общий RSS стека: разные OS/границы/учёт cache, не включены все расходы WSL2/Engine/host/client.

Measured workload180820ms/716requests/0errors;80warmup+716measured+4recovery=800HTTP requests,80send ack total. Endpoint p95 list/head/delta/send/read60.73/29.36/15.64/41.60/18.89ms. JVM sampled CPU15343.75ms/179992ms wall=8.525%одного ядра; эта JVM metric не Docker CPU%. Неизолированное различие с предыдущей серией не приписывается новому коду или оптимизации.

## Проверки и воспроизведение

Parser/ownership tests scripts/Test-ContainerStats.ps1 прошли без Docker calls: единицы, nonce/name, immutable ID, invalid values. Отдельный owned busybox smoke дал2positive rows/clean exit; fixture удалён. Read-only review без блокеров; ранняя sampler liveness проверка добавлена до formal.

Финальный runner:29PG tests/0skips, dump/restore и отдельный PGload1passed/BUILD SUCCESS. Рабочие3container IDs/StartedAt/running совпали, disposable labels после cleanup пусты, process-memory/container-stats temp files0. Полный94backend tests/89passed/5expected skips/0errors, BUILD SUCCESS;45Node/lint/build/Compose config прошли. Dev/prod browser suites не повторялись: app/frontend исходники не менялись.

POSTGRES_CONTAINER_METRICS_CURRENT.json хранит67container rows,67raw CLI CPU/memory strings, phase boundaries, JVM/HTTP samples и6source hashes. Независимо проверены immutable ID, повторный перевод units, phase coverage, counts/percentiles/JVM CPU иhashes. Предыдущий опубликованный SUSTAINED_CHAT_POSTGRES_CURRENT.json восстановлен из сохранённой копии и совпал побайтно с codex/measurement-postgres-chat; серии не смешиваются.

Повтор: JAVA_HOME21, `./scripts/Test-Postgres.ps1 -Image postgres:18 -MeasureChatLoad`. Runner пишет обычный SUSTAINED_CHAT_POSTGRES_CURRENT.json; для этой опубликованной серии результат скопирован в POSTGRES_CONTAINER_METRICS_CURRENT.json, а прежний raw сохранён. Raw содержит только synthetic/numeric metrics иtest container ID, без JWT/credentials/messages. Нет новых dependencies, рабочих volumes/config/service изменений или SSE. Большие данные/длительный steady state/production before-after/PWA/real Push остаются открытыми.
