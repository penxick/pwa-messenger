# Доставка естественным polling и минутный HTTP-трафик — 14.11.2026

Current-only loopback Spring/H2, production dist, Chrome1440×900,2синтетических JWT/browser contexts,1текстовый чат без аватаров. A отправляет настоящий POST через fetch из авторизованной страницы, не через UI click/optimistic cache. B остаётся в чате и получает сообщения штатным polling. API mocks, SSE, изменения интервалов, reload/navigation и focus/refetch перед каждым sample отсутствуют. B.bringToFront вызывается один раз до прогрева; visibility проверяется на каждом сообщении.

Два прогревочных сообщения, затем30измеряемых. Перед каждой отправкой выдерживается детерминированная задержка `(i*1379)%4500ms` относительно предыдущей доставки: это расписание синтетической нагрузки, не изменение приложения и не модель произвольного пользовательского трафика. Наблюдение занимает несколько минут; после прогрева выделяется полное60s окно API request events обоих клиентов.

Времена: A performance.timeOrigin+performance.now фиксирует старт fetch и полное POST body; B MutationObserver исключает sidebar role=link previews, проверяет единственный совпадающий текст/viewport и двойной rAF. Сообщение дополнительно сопоставляется по id с реальным history GET B. Java подтверждает33persisted уникальных сообщения (seed+2warmup+30samples). Raw содержит только длительности/классы событий/версии/hash, без JWT и текста сообщений.

## Ограничения

- Cross-page epoch timestamps одного Chrome не калибруются независимо; это не server commit→render и не точное межустройственное время.
- DOM+double rAF/viewport не равен физическому paint. Отправка не включает ввод/нажатие кнопки или ожидание UI ack.
- Расписание относительно предыдущей доставки влияет на фазу polling; p50/p95 из30samples не являются универсальным production распределением.
-60s границы используют время получения request events в Node, не серверные/пакетные timestamps. Presence batch/heartbeat объединены в одну категорию. Сценарий активный: два контекста/отправки/read receipts, не простой или одна вкладка.
- Headless visibility/hasFocus сохраняются в raw, не доказывают состояние окон физического desktop. Нет PostgreSQL, TLS, мобильной сети, Web Push, PWA/devices, attachments или длительной нагрузки.
- Нет historical baseline или измеренного SSE эффекта. Нельзя обещать ускорение SSE по данным только polling и нельзя автоматически сокращать интервал без оценки API/SQL/CPU нагрузки.

Первый dedicated прогон прошёл1/1; после read-only ревью без блокеров добавлены положительный integer id, явный count30 и обезличенные request-window events для пересчёта counts. Итоговые числа публикуются по финальному raw DELIVERY_CURRENT_30.json, предварительная серия не смешивается с ними.

Provenance: UTC, Chrome/Node/JDK/H2, hash entry/Node script/Java harness/proxy/poll policy. Dedicated команда: из backend с JAVA_HOME21 `./mvnw.cmd -B -ntp -Dtest=RealBrowserHttpTest#measureNaturalPollingDelivery -Dpenx.browser.test=true -Dpenx.delivery.measure=true -DargLine=-Xmx256m test`. Child ограничен300s; browser/server и synthetic chats/users освобождаются в finally. Полный regression штатно пропускает отдельный benchmark без penx.delivery.measure=true.

Приложение/SQL/зависимости/рабочие Docker/БД/uploads/ключи/Push не менялись. SSE не включён; новая информация используется только для оценки его возможного пилота. Финальный полный88backend tests/84passed/4expected skips,0failures/errors, BUILD SUCCESS. Skips PG-only/media load/list measurement/delivery measurement; dedicated delivery1passed.45Node/lint/build/Compose config прошли.30samples/80events/percentiles/relations/5hashes independently verified. PG/dev/prod suites повторно не запускались: приложение/SQL/frontend specs не менялись.

## Окончательная серия

| Путь, ms | p50 | p95 |
|---|---:|---:|
| Старт POST→полное тело ack |15.2|18.5|
| Старт POST→уникальный DOM/viewport+двойной rAF B |2596.9|4688.7|
| Полное тело ack→DOM/rAF B |2580.9|4673.1|

Это показывает существенное ожидание между быстрым ack и отображением при данном polling workload, не изолирует server commit и не доказывает будущую скорость SSE. Суммы percentile не обязаны совпадать.

Полное60s окно начинается после прогрева; наблюдение измеряемой части150469.6ms. Оба headless context сообщили visible/hasFocus=true; это сохранено как состояние Chrome, не физическая фокусировка двух окон ОС.

| API requests/60s | A | B | Всего |
|---|---:|---:|---:|
| Список |10|10|20|
| История |12|11|23|
| Presence batch/heartbeat |7|7|14|
| Отправка |12|0|12|
| Прочтение |0|11|11|
| Всего |41|39|80|

Это активный синтетический workload, не idle rate, не лишние/дублирующие запросы по определению и не результат на одного пользователя. Raw включает80обезличенных role/category/offsetMs событий, из которых независимо пересчитаны все counts.30samples/percentiles/derived timing relations и5hashes проверены отдельно. Первый предварительный прогон дал близкие значения, но его samples не объединялись с окончательной серией.
