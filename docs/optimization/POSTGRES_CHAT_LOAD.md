# Bounded chat load на одноразовом PostgreSQL — 15.11.2026

Существующий Test-Postgres.ps1 получил опциональный MeasureChatLoad. Без флага прежний путь регрессии не меняется. Новый load выполняется после29PG regression tests, dump/restore и index/idempotency checks, потому что JPA create-drop владеет только penx_fixture в одноразовом контейнере. Рабочие Compose/services/volumes не используются.

## Защита подключения до JPA

Default load mode по-прежнему принудительно UUID H2. PG mode требует отдельного penx.chat.load.postgres=true и до регистрации datasource проверяет:

- URL строго jdbc:postgresql://127.0.0.1:port/penx_fixture без дополнительных параметров, fixture user и формат случайного тестового пароля;
- локальный Windows Docker named pipe, без remote DOCKER_HOST/TCP/remote pipe;
- имя penx-test-<invocation>, совпадающий nonce label, disposable label, Running=true;
- HostIp127.0.0.1 и HostPort, точно совпадающий с JDBC port.

Ошибка/timeout/отсутствующие facts останавливают Spring bootstrap до datasource/JPA. Это доверие к текущему локальному Docker, не защита от внешней подмены контейнера между проверкой и подключением. Учётные данные/полный inspect config не выводятся: читаются context endpoint и ограниченные labels/state/ports.

Первый runtime отказал до JPA: в данном Windows Java/Docker transport вложенные кавычки Go-ключей терялись, CLI возвращала template parsing error. Проблема воспроизведена на отдельном busybox probe без БД/volumes; оба probe удалены. Формат заменён на JSON labels/Running/Ports без вложенных quoted keys; Java принимает ровно3строки и применяет прежнюю строгую проверку. Исправленный probe exit0. Пять pure guard tests покрывают чужой nonce, host/port/name/URL/user/password, stopped container, remote context и malformed JSON. Ревью первоначальной защиты и JSON исправления без блокеров.

## Метод и пределы

Нагрузка та же, что в SUSTAINED_CHAT_LOAD.md:4independent owners×12chats,1680seed messages, external Node workers с nominal1operation/s без catch-up,20s warmup/180s measured/20s idle+4recovery GET. Seed text500padding, новые messagesкороткие markers, нет attachments/avatar/реального Push. Частота закрытого paced workload — не capacity limit.

JVM работает на Windows, PostgreSQL — в отдельном Docker Desktop/WSL2 disposable image postgres:18. JVM CPU/Working Set/private bytes **не включают PostgreSQL CPU/RAM**. Tmpfs, test defaults и этот сетевой путь не моделируют production disk/durability/контейнерный backend. H2 иPG серии не являются парным сравнением скорости БД или before/after оптимизации.

Команда с JAVA_HOME21: `./scripts/Test-Postgres.ps1 -Image postgres:18 -MeasureChatLoad`. Raw SUSTAINED_CHAT_POSTGRES_CURRENT.json отдельно от прежнего H2 report; содержит DB/JDK/Node версии, datasourceSafetyMode, hashes Java/Node/memory sampler/guard/runner. Контейнер чистится существующим nonce-scoped finally. Числа ниже относятся только к PG серии и не смешиваются с H2.

## PostgreSQL18.6: фактический прогон

Measured180578ms:716requests/3.9650RPS/0errors. Warmup80+measured716+recovery4 дают800HTTP requests.80send ack total, Java проверяет220persisted active messages каждого owner. Все4recovery delta вернули200/пустой список. Фактический read count68 вместо номинальных72 отражает pacing/deadline, не потерянные HTTP-запросы.

| Endpoint class | Count measured | p50 ms | p95 ms |
|---|---:|---:|---:|
| List12chats |144|41.55|62.36|
| Head50messages |144|15.90|23.89|
| Empty delta |288|9.98|15.05|
| Send |72|20.99|25.60|
| Read |68|11.54|15.94|

JVM measured sample interval179785ms:13812.5ms CPU,7.683%одного ядра. Heap min/max68969920/132152088bytes (65.8–126.0MiB); last131187552bytes (125.1MiB).5GC collections/18ms поMXBeans, не pause distribution. Idle19.208sample seconds:15.625ms CPU/0.0813%одного ядра,безforcedGC.

Windows sampled Working Set406024192–453357568bytes (387.2–432.4MiB), private commit445890560–495038464bytes (425.2–472.1MiB),178samples в measured фазе. Idle20samples: Working Set422.8MiB, private462.3–462.4MiB. Это не общий memory footprint PostgreSQL+Java/всегоDocker и не leak proof. Предшествующие regression/restore также прогревают PostgreSQL instance; серииH2/PG не рандомизированы и не являются paired DB benchmark.

В финальном runner29PG tests/0failures/0skips, dump/restore1000probe/8tables/100linkedmessages/identity/index/idempotency прошли; отдельный load1passed/BUILD SUCCESS. Три рабочих container IDs/StartedAt/running совпали до/после; disposable label после cleanup пуст, process-memory temp files0. Независимо пересчитаны counts/percentiles/CPU/GC/heap/memory phase coverage/5source hashes, database=PostgreSQL иdatasourceSafetyMode=owned-disposable-postgres проверены. Guard tests5passed. Полный обычный прогон94backend tests/89passed/5expected skips,0failures/errors, BUILD SUCCESS;45Node/lint/build/Compose config прошли. Отдельный load opt-in skipped в обычном наборе, а PG dedicated1passed. Dev/prod browser suites не повторялись: frontend/app исходники не менялись.

Отдельная последующая серия с метриками именноDBcontainer — POSTGRES_CONTAINER_METRICS.md / POSTGRES_CONTAINER_METRICS_CURRENT.json. Ранний raw этой страницы сохранён побайтно; исходные цифры не заменяются новой серией.
