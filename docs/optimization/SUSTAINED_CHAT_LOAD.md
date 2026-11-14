# Ограниченная sustained HTTP-нагрузка — 15.11.2026

Current-only Spring/H2, принудительный UUID datasource/test profile, случайный loopback port, heap cap256MiB.4owners×12private chats,1680seed messages; активный чат каждого содержит200сообщений, остальные11по20. Seed text включает500символов padding, новые сообщения — короткие уникальные markers. Нет аватаров/вложений, настоящего Push или внешних сервисов. Код приложения/SQL/зависимости не менялся.

Node-клиент находится вне backend JVM.4последовательных workers номинально стартуют одну операцию/сек каждый, без накопленного catch-up; долгий ответ снижает достигнутую нагрузку. Это не open-loop capacity test. Цикл10операций:2compact list,2head50,4empty delta,1send,1read.20s warmup,180s measured,20s idle, затем4recovery delta GET. Начальные cohort-запросы синхронны; steady/JIT/CPU isolation не гарантируются.

## Результат нагрузки

Измеряемая фаза180676ms:716requests,3.9629requests/s. Прогрев80requests,4recovery; всего800HTTP requests без ошибок/ошибок содержимого. Получено80send ack (8warmup+72measured); Java проверила220persisted active messages у каждого owner. Потеря4ожидаемых read slots из номинальных720вызвана pacing/deadline, это не4HTTP ошибки. Count/rate вычисляются из фактических данных.

| Endpoint class | Count measured | p50 ms | p95 ms |
|---|---:|---:|---:|
| List12chats |144|17.61|26.34|
| Head50messages |144|10.80|19.26|
| Empty delta |288|6.72|10.59|
| Send |72|11.27|15.44|
| Read |68|7.89|10.32|

Таймер включает HTTP и полное текстовое тело ответа, клиент/сериализацию request, но не последующую JSON validation. Эти времена не SQL-only/браузерный paint и не baseline/current улучшение.4recovery GET после idle вернули200/пустую delta; это функциональное восстановление, не ещё одна нагрузочная серия.

## CPU и память

JVM MXBeans снимались примерно1раз/сек. Measured CPU относится к интервалу179884ms между первым/последним sample внутри фазы, а не ко всей фазе180676ms:18218.75ms process CPU,10.128%одного ядра. Это не10%всей12-processor машины. Включены server/H2/JIT/GC/JUnit/измерительный поток; Node/PowerShell/Maven parent исключены, конкуренция за CPU хоста не исключена. Idle:78.125ms CPU за19210ms,0.407%одного ядра.

Measured heap min/max61167256/105272752bytes (58.3–100.4MiB), first/last68188688/76236552bytes.16GC collection events/51ms по MXBeans, не JFR pause distribution. Idle heap76236552bytes (72.7MiB), без forced GC. Seeded H2 и80новых сообщений остаются в памяти до cleanup, поэтому это не retained-heap leak test.

Отдельный read-only PowerShell Get-Process sampler получает только PID тестового JVM и проверяет неизменный StartTime. Sampled Windows WorkingSet64 и PrivateMemorySize64:

| Фаза | Samples | Working Set min/max MiB | Private bytes min/max MiB |
|---|---:|---:|---:|
| Warmup |19|352.6–393.4|392.1–431.7|
| Measured |179|363.0–424.1|401.1–462.2|
| Idle |19|415.7–415.7|453.7–453.7|

Working Set — resident memory Windows-процесса; private bytes — частный commit, не private working set/heap. Частота1s может пропустить пики; cap256MiB относится к heap, не общей RAM. Рост/сохранение Working Set после прогрева не объявляются утечкой, а20s idle — доказательством её отсутствия.

## Проверки и повторение

Dedicated1passed, BUILD SUCCESS. Чтение memory sampler предварительно проверено на собственном Node PID:3positive rows/clean exit. Read-only ревью без блокеров; pacing/проверки sampler/CPU/phase coverage усилены до formal run. В raw SUSTAINED_CHAT_CURRENT.json сохранены request latency arrays, все JVM/Windows samples, phases, версии Node/JDK/H2 и3source hashes. Независимо пересчитаны counts796warm/load+4recovery,80sends,percentile,CPU/GC/heap summaries иpositive per-phase memory coverage; process-memory temp files после прогона0.

Команда из backend с JAVA_HOME21: `./mvnw.cmd -B -ntp -Dtest=SustainedChatHttpLoadTest -Dpenx.chat.load=true -DargLine=-Xmx256m test`. Нужны существующие Node/Windows PowerShell; зависимости не устанавливаются. Child ограничен300s, helper запускается hidden, собственные processes/target files/chats/users убираются. В обычной регрессии без penx.chat.load=true тест skipped. Финальный полный89backend tests/84passed/5expected skips,0failures/errors, BUILD SUCCESS;45Node/lint/build/Compose config прошли. Skips: PG-only и отдельные media/list/delivery/chat-load measurements; dedicated chat-load1passed. PG/dev/prod browser suites повторно не запускались: приложение/SQL/frontend specs не менялись.

Ограничения:3минуты,4независимых пользователя/активных чата, H2/JUnit JVM, короткие sends, без больших файлов/аватаров/fanout/hot-chat contention/SQL disk/PG/устройств. Не production capacity, не длительный steady state, не leak proof, не репрезентативная нагрузка всех функций и не исторический before/after. Рабочие Docker/БД/uploads/ключи/Push не затрагивались, SSE не включался.

Дополнительно15.11добавлен отдельный guarded PG mode существующего runner: POSTGRES_CHAT_LOAD.md / SUSTAINED_CHAT_POSTGRES_CURRENT.json. Default остаётся UUID H2. Этот H2 raw относится к исходному checkpoint codex/measurement-sustained-chat; source hashes исторического artifact не обязаны совпадать с обновлённым harness.
