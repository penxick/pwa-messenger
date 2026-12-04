# Реальная связь и потерянные ответы — 14.11.2026

Цель: проверить поведение существующей реализации на настоящем HTTP, а не подмене ответов API.

- Общий browser-fixture.mjs: только loopback Spring test upstream и ephemeral static server, прежний Host для CORS; один ответ отправки обрывается после заголовков и полного получения ответа сервера.
- RealBrowserHttpTest: A отправляет текст, backend commit завершён, тело ответа потеряно; B получает сообщение; A повторяет с прежним UUID; в базе ровно одна копия. Существующие reply/read/encryptedPNG проверки сохраняются.
- RealBrowserReconnectTest: отдельные UUID H2/uploads; A offline через Chromium context, draft не теряется; B отправляет текст; A online получает его без reload/navigation; retry сохраняет UUID и даёт ровно одну запись в базе.
- Ошибки JS всегда проваливают тест; исключаются только точные ожидаемые сетевые ошибки намеренного fault. Никаких JWT, response bodies и пользовательских сообщений в диагностике.
- Helper проверяется двумя Node HTTP тестами. Главный агент интегрирует и запускает Maven/frontend; подагент owns только новый reconnect Java/JS, отдельный агент выполняет read-only аудит lifecycle.

Область: synthetic users, real Spring/H2/API и Chrome, не рабочие контейнеры/БД. SMTP/Push отключены. Offline CDP не доказывает физический mobile/PWA recovery. UUID повтора в памяти не переживает reload/unmount; upload retry не идемпотентен. Не менять приложение, если тесты не подтвердили дефект.
