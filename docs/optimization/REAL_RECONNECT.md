# Настоящий HTTP: offline/reconnect и потеря ответа — 14.11.2026

Стенд: production frontend, Spring Boot на случайном loopback port, отдельная UUID H2 datasource и upload directory, два Chrome context с разными настоящими JWT синтетических пользователей. API не подменяется route mocks. Общий локальный proxy сохраняет Host для CORS. Это не рабочие Docker/БД.

## Потеря тела ответа после сохранения

RealBrowserHttpTest использует browser-fixture с одним намеренным fault: получает успешный ответ backend, отправляет downstream HTTP-заголовки, полностью читает upstream body и обрывает downstream без тела. Это гарантирует, что операция завершилась на сервере, но клиент не получил подтверждение. Точный ожидаемый сетевой код допускается только для этого endpoint/fault; остальные API/console/JS ошибки проваливают тест.

A сохраняет черновик, B получает уже сохранённый текст. Повтор A использует тот же непустой clientRequestId; после успешного ответа черновик очищается. Java проверяет ровно одну сохранённую запись с этим текстом. Прежние встречный ответ, read receipt и зашифрованное PNG-вложение продолжают проверяться. Видимость `.last()` подтверждает доставку, а не отсутствие всех возможных дубликатов DOM; уникальность записи подтверждена базой.

## Полный разрыв связи клиента

RealBrowserReconnectTest переводит context A в offline через Chromium и проверяет navigator.onLine=false. Отправка действительно падает на транспорте; draft сохраняется. B отправляет текст через настоящий API. После online=true и возврата A в foreground сообщение появляется без reload/navigation, URL тот же. Draft не потерян. Retry A сохраняет request UUID, доходит B и даёт одну запись в базе.

Это **reconnect плюс foreground activation**, а не обещание доставки скрытой вкладке без focus: штатный background polling ограничен. Физическая мобильная сеть, установленная PWA, SMTP и Web Push не проверяются.

## Ограничения и воспроизведение

Request UUID остаётся в памяти страницы. Reload/unmount или смена текста/намерения могут потерять прежний pending UUID. Персистентная очередь не реализована; проверка текстового retry не распространяется на upload. Backend/controller и frontend поведение не менялись — подтверждена существующая реализация, а не заявлено новое ускорение.

Из backend с JAVA_HOME21: `node --test src/test/browser/browser-fixture.test.mjs`, затем `./mvnw.cmd -B -ntp '-Dtest=RealBrowserHttpTest,RealBrowserReconnectTest' '-Dpenx.browser.test=true' '-DargLine=-Xmx256m -Djava.awt.headless=true' test`. Нужен заранее собранный frontend/dist и существующий Chrome. Без opt-in оба browser класса пропускаются. HTTP/Chrome проверки требуют разрешённого loopback-доступа из процесса.

Fixture unit tests подтверждают отказ внешнему upstream и один downstream fault с сохранением последующего ответа. В разработке исправлены только тестовые условия: первоначально ошибочный endpoint истории заменён фактическим POST /api/chats/messages; обрыв после заголовков делает модель lost-body однозначной. В standalone unit запуске внутри network sandbox запрос не доходил до loopback upstream; вне sandbox оба теста успешны. Browser launch помещён в try/finally, чтобы не оставлять listener при неудачном запуске Chrome. Диагностика не печатает JWT, headers и тела API.
