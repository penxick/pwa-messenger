# Измерения по всем13 показателям этапа9 — 14.11.2026

Дополнение 21.11.2026. В 30 чередующихся парах на двух сборках Chrome p50/p95 холодного открытия списка составили 603,7/871,4 → 302,8/428,0 мс. При повторной загрузке в том же контексте 344,2/529,1 → 157,8/187,4 мс. При открытии профиля отдельной навигацией 473,1/589,2 → 158,2/203,7 мс. Критерий готовности — появление данных и двойной rAF. Сессия предзаполнена, API перехвачен, service worker отключён. Это дополняет строки открытия интерфейса, повторного открытия и профиля для указанного стенда. Исторические сквозные пары для входа, открытия нового диалога, отправки, доставки и минутного трафика остаются открытыми. Перцентили и оба хеша сборок сверены. [Исходные замеры](BROWSER_LIST_PROFILE_30.json).

Это реестр доказательств и пробелов, а не заявление о полной приёмке производительности. Исторические серии сохраняют дату и сборку. «Нет» означает отсутствие сопоставимого измерения, а не нулевую задержку. Functional E2E pass не заменяет benchmark.

| Показатель исходного ТЗ | До → после / текущее значение | Условия, метод и остаток |
|---|---|---|
| Первое открытие: рабочий интерфейс | Отдельно не измерено | Browser comparison измеряет готовую переписку, не полный login/cold-start readiness. Нужны одинаковые критерии рабочего shell и cold context |
| Повторное открытие: список чатов | Current HTTP/H2 warm ready p50/p95 53.1/60.9ms; cold145.4/159.7ms; warm26/30 до list body completion |30fresh-context/reload pairs, verified disk cache, new document, exact12rows+double rAF; не physical paint/исторический baseline. JS/HTTP тоже прогреты. BROWSER_LIST_MEASUREMENT.md |
| Загрузка чатов: API и отображение | Current PG12chats: legacy/compact p50 21.6968/20.3894ms, p95 27.8378/25.1552; JSON530113→6739bytes (−98.73%) |30alternating pairs, полные HTTP bodies, same current backend/12avatars32KiB; не исторический baseline. Avatar GET/browser rendering исключены; Current browser list ready145.4/159.7ms cold и53.1/60.9ms warm на H2 измерены отдельно; historical baseline/current остаётся. CHAT_HTTP_MEASUREMENT.md и BROWSER_LIST_MEASUREMENT.md |
| Открытие переписки: история | p50/p95:608.2/836.8→248.1/324.9ms; p50−59.2% | BROWSER_COMPARISON_CURRENT_30.json: desktop production Chrome, intercepted synthetic API,1000messages,2warmup+30pairs, alternating; readiness после двойного rAF. Это fixture render/network orchestration, не реальный backend |
| Новый диалог: от клика | Сопоставимой серии нет | Lifecycle search-input→empty1409.5ms targeted/988.7ms предыдущий full — единичные наблюдения, включают debounce/поиск. Не click-only/p50 и не before/after |
| Отправка: server ack | Current PG p50/p95:11.7051/13.1006ms |30samples после2warmup; request JSON prep→полное POST body. Historical paired baseline отсутствует. Отдельный последующий GET7.5204/8.7733ms; aggregate19.5472/21.2661 включает parse/assert. CHAT_HTTP_MEASUREMENT.md |
| Получение: появление у B | Current HTTP/H2 natural polling: send→DOM/rAF p50/p95 2596.9/4688.7ms; ack→DOM2580.9/4673.1ms |30samples с phase delays, без focus/refetch per sample; sender API, unique viewport DOM+double rAF и matched GET. Не commit→physical paint/исторический baseline. DELIVERY_MEASUREMENT.md |
| Настройки: отображение | p50/p95:441.3/573.1→55.1/73.6ms; p50−87.5% | BROWSER_COMPARISON_CURRENT.md: те же browser conditions; программный одинаковый route transition, не физический click на устройстве |
| Профиль: информация | Парной серии нет | Public profile privacy/API проверены; нужен отдельный readiness timer UI/profile route |
| Сетевые запросы в минуту | Current active60s: A41+B39=80API; list20/history23/presence14/send12/read11 |2contexts,1text chat/12sends, natural polling, Node request event timestamps,80sanitized events/aggregate recount. Не idle/production/per-user универсальная частота. DELIVERY_MEASUREMENT.md |
| Backend CPU/RAM/request time | PNG original p50:424–482→84–89ms, JPEG373–443→33–35ms; CPU30GET PNG18047–20500→5906–6422ms | MEDIA_LOAD.md: две серии до/после provider reuse,30pairs/format. JVM CPU включает HttpClient/GC. Sampled heap249–254→192–200MiB не RSS/steady-state/RAM cap. PREVIEW_FLIGHTS.md содержит более поздние серии, эффект latency не изолирован |
| PostgreSQL: SQL time/count | History full/page/idleDelta p50:73.9686/25.956/16.6316ms; bytes795784/39897/99. Sparse SELECT p50:12.09→0.03ms | HISTORY_HTTP_COMPARISON.json сравнивает режимы одного текущего backend, не исторические версии. INDEX_WRITE_COST.md:30logged SQLpairs; INSERT5001.40→2.33ms, WAL+10.9%, index5.19MiB. Нет commit/HTTP/production durability. H2 SQLcounts120messages/3SQL и12chats/5SQL current-only |
| Frontend bundle/render/memory | Entry321.24→373.55kB, gzip95.17→111.19kB: рост, не улучшение | Browser series даёт ready-after-rAF и forced-GC JS heap, не React profiler commit time или total RAM. AVATAR_MEMORY.md:10pairs, backingStorage13498061→384921bytes, usedSize5198900→4820532;1×1PNG padding, Blob/GPU не полностью учтены |

## Происхождение и следующий измеримый остаток

Источники: BROWSER_COMPARISON.md и raw JSON с hash/Chrome/count; HISTORY_HTTP_COMPARISON.json; TWO_CLIENT_HTTP.json; MEDIA_LOAD.md; PREVIEW_FLIGHTS.md; INDEX_WRITE_COST.md; AVATAR_MEMORY.md; CHAT_LIFECYCLE.md; RESULTS.md. Они относятся к разным fixtures/версиям и не объединяются в один процент ускорения приложения.

Приоритет следующей серии: раздельные cold/warm list, chat/profile readiness и send-ack→recipient-paint на одинаковых baseline/current HTTP fixtures; затем fixed minute workload и sustained CPU/RSS. Для нового UI timer нужны фиксированные начало/конец и исключение auth/setup. Установка PWA, настоящая Push-доставка и физическая сеть остаются отдельным уровнем. Рабочий деплой ради этих замеров не разрешён.

Новые mode/current-only HTTP серии подтверждают часть показателей API списка и server ack, но не закрывают полные пары before/after UI/paint. Версии/UTC/test-source hash и30samples сохранены отдельно для PG/H2; методы и ограничения — CHAT_HTTP_MEASUREMENT.md.

## Bounded sustained chat workload — 15.11.2026

Backend CPU/RAM/request time дополнены SUSTAINED_CHAT_LOAD.md:4external Node workers,180676ms,716requests/3.9629RPS,0errors; JVM18.21875CPU s/179.884sample s =10.128%одного ядра,heap58.3–100.4MiB,Windows Working Set363.0–424.1MiB/private401.1–462.2MiB.1s samples,20s warmup/20s idle,4recovery200; не production/PG capacity,leak proof или historical baseline. Длительная репрезентативная нагрузка всего приложения остаётся открытой.

## Bounded PostgreSQL-backed chat workload — 15.11.2026

POSTGRES_CHAT_LOAD.md: тот же4worker/48chats workload на own disposablePG18.6; measured180578ms/716HTTP/0errors/3.9650RPS,Java process CPU7.683%одного ядра,heap65.8–126.0MiB,Windows Working Set387.2–432.4MiB/private425.2–472.1MiB. PostgreSQL CPU/RAM не включены; tmpfs/WSL2/Windows JVM не production capacity. H2/PG серии не являются paired DB speed/before-after comparison. Полный stack RSS/CPU и длительная репрезентативная нагрузка остаются открыты.

## PostgreSQL component resource snapshots — 15.11.2026

POSTGRES_CONTAINER_METRICS.md:67Docker stats rows одного own immutable ID,54commands строго внутри measured180s; reportedCPU0.13–10.27%,CLI cache-adjusted memory191.5–196.3MiB. НеRSS/неCPUинтеграл/необщаяпамятьстека. JVM/DBметрики разделены; production capacity/длительнаяутечка/before-after не закрыты.

## Confirmed latest-query correction / frequent SQL plans — 15.11.2026

FREQUENT_SQL.md: actual ORM control/new SQL on same600owned/100000foreign fixture; correlated control cancelled during EXPLAIN at≈5005ms,grouped latest0.248ms SQL Execution Time without candidate indexes. Результат fetch rows совпадает,unread/read-clear assertions сохранены. Неcompleted baseline ratio/HTTP speedup/production SLA. Prefix candidate4.986→0.110ms,exact uniqueindex ужеэффективен;membership/unreadбездоказанноговыигрыша. Ранее опубликованные resource/HTTP load серии сняты до этой repository-правки и не являются новым CPU/RAM/HTTP before-after.

## Dense owned histories — 15.11.2026

DENSE_LATEST.md: grouped latest SQL на 12 chat IDs, собственные сообщения 600 → 100550 → плюс 100000 чужих; executor 0.253 / 21.425 / 29.635 ms. Historical control 17.113 ms в первом случае, в двух больших отменён на EXPLAIN ≈5 s. После rollback-only candidate index последний grouped 27.722 ms, control 249.130 ms; полные строки совпали. Single warm fixed-order synthetic run, не HTTP/p95, не новый app speedup. Новый production query/DDL в этом блоке не менялся. Миллионы собственных сообщений и длительная нагрузка остаются открыты.

21.11.2026. Повторный HTTP-замер на изолированной H2 с четырьмя клиентами. За 180,47 с выполнено 716 запросов без ошибок и четыре контрольных запроса после паузы. p95 списка, заголовка, дельты, отправки и отметки прочтения составили 65,40 / 55,62 / 31,70 / 60,47 / 28,81 мс. JVM использовала в среднем 20,85% одного ядра, рабочий набор Windows составил 368,6–432,9 МиБ. Все пять p95 выше серии 15.11. Прогоны выполнены в разное время без контроля фоновой нагрузки, поэтому причина роста остаётся открытой. Пересчитаны перцентили и сверены хеши трёх файлов стенда. Тест завершился успешно. Исходные данные в [SUSTAINED_CHAT_H2_2026-11-21.json](SUSTAINED_CHAT_H2_2026-11-21.json). Общий ориентир по ТЗ остаётся около 90%.

21.11.2026. После восстановления доступа к Docker прошли 36 тестов на временном PostgreSQL 18.6 и проверки восстановления. Отдельный нагрузочный тест выполнил 716 запросов за 180,50 с без ошибок и четыре контрольных запроса после паузы. p95 списка, заголовка, дельты, отправки и отметки прочтения составили 82,68 / 63,15 / 40,57 / 70,66 / 59,17 мс. JVM в среднем использовала 19,29% одного ядра. В измеряемой фазе получено 54 замера контейнера. Пересчитаны p95 из исходных задержек. Снимки ID и времени запуска трёх рабочих контейнеров совпали. Исторический отчёт сохранён, свежие данные в [SUSTAINED_CHAT_PG_2026-11-21.json](SUSTAINED_CHAT_PG_2026-11-21.json). Оценка около 90% сохраняется. Для оценки длительной нагрузки нужен более длинный прогон.
