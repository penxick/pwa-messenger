# Холодный и повторный список на настоящем HTTP — 14.11.2026

Измеряется текущая сборка index-C5fKdjSk.js на loopback Spring/H2, без API mocks.12синтетических текстовых диалогов, без аватаров; Chrome1440×900/production dist, Service Workers заблокированы. Два прогревочных прохода, затем30пар: новый browser context без private cache → тот же context/document reload с проверенным account-scoped disk cache. В обеих фазах настоящий list GET200 возвращает ровно ожидаемые12IDs в нужном порядке.

| Метрика от navigation timeOrigin, ms | Cold p50/p95 | Disk-warm reload p50/p95 |
|---|---:|---:|
| Список смонтирован + двойной rAF |145.4/159.7|53.1/60.9|
| Начало запроса списка |78.6/88.7|41.6/47.8|
| Получено полное тело API списка |97.5/111.1|63.1/69.3|
| Длительность list resource |17.5/27.9|19.4/27.8|

В окончательной серии cold0/30 и warm26/30 готовностей наступили до ResourceTiming.responseEnd списка. Это наблюдение совместимо с отображением восстановленного списка до API completion; наличие настоящего disk cache проверено непосредственно перед каждым reload. Начальная выдача совершила по1list GET в коротком окне наблюдения; это не requests/minute.

Готовность определяется MutationObserver:12строк role=link имеют ожидаемый порядок и ненулевые client rects, затем два requestAnimationFrame. Включаются смонтированные строки вне viewport; это не физический paint и не отдельный React commit profiler. API completion берётся из ResourceTiming, а не Node wall-clock/ожидания локатора. Проверяется новый documentId после reload, поэтому warm не является SPA transition со старым DOM.

Cold всегда раньше warm; одновременно прогреваются JS/HTTP/profile/backend. Разница145→53ms не изолирует чистый эффект кеша списка и не является before/after оптимизации. Сам HTTP resource в warm не стал быстрее. Нет исторического baseline, настоящей сети/TLS/аватаров/PWA/Push/устройств или нагрузки. Стенд не измеряет login, startup всего приложения или foreground/background минутный polling.

Raw BROWSER_LIST_CURRENT_30.json содержит30samples/mode, UTC, Chrome/Node/JDK/H2 версии и SHA256 entry/script/proxy/Java harness. Dedicated command из backend с JAVA_HOME Java21: `./mvnw.cmd -B -ntp -Dtest=RealBrowserHttpTest#measureRealBrowserColdAndWarmList -Dpenx.browser.test=true -Dpenx.list.measure=true -DargLine=-Xmx256m test`. Дочерний процесс ограничен240с; Chrome contexts/server закрываются в finally, Java удаляет только свои synthetic chats/users. JWT, messages и реальные данные не попадают в raw.

Первый отдельный прогон1passed; затем добавлены версии H2/Node/hash Java harness и finite readiness predicate, по замечаниям ревью, и выполнена новая финальная серия1passed. Предварительные цифры146/54ms и29/30 warm относятся к первому прогону; итоговая таблица — только второй. Независимое read-only ревью без блокеров; ограничения порядка/caches/DOM/rAF учтены.

В обычном полном прогоне этот measurement штатно пропускается без penx.list.measure=true, чтобы не смешивать формальную серию с общей регрессией. Финальный полный87backend tests/84passed/3expected skips,0failures/errors, BUILD SUCCESS. Skips: PG-only, отдельный media load и отдельный list measurement; последний прошёл dedicated1/1.45Node/lint/build/Compose config прошли. Независимо проверены60samples/percentiles/timing relations/4hashes. Dev/prod browser suites и PG в этом блоке не повторялись: приложение/SQL/frontend specs не менялись, последний disposable PG29passed относится к предыдущему блоку. Приложение/SQL/зависимости/рабочие Docker/БД/uploads/ключи/Push не менялись; SSE не внедрялся.
