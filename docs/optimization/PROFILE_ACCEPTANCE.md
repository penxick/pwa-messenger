# Профиль: реальная UI/API приёмка — 14.11.2026

Стенд: opt-in RealBrowserHttpTest, отдельная UUID H2, test profile, случайный loopback port и production dist. Два синтетических пользователя/JWT в независимых Chrome context, desktop1440×900. API не подменяется; fixtures не затрагивают рабочую БД.

Сценарий через UI открывает собственный профиль, включает редактирование, меняет имя/Public ID/описание/дату рождения, сохраняет с настоящим PATCH200 и перезагружает страницу. Проверяет значения после reload, email и disabled email input. Второй аккаунт открывает public-profile route: видит четыре обновлённых значения; в JSON email отсутствует/null, в DOM адрес не отображается. Отдельные request-context GET/PATCH чужого private profile ожидают403. Java проверяет persisted значения и неизменный email после попытки запрещённой мутации.

Console/page errors проваливают сценарий; отрицательные API probes выполняются через request context без намеренных ошибок консоли. JWT и тела ответов не печатаются. Child process/browser/fixture закрываются в finally; Java удаляет только собственных синтетических пользователей.

Targeted:1passed,0failures/errors, BUILD SUCCESS; marker REAL_PROFILE_OK. Полная регрессия:82backend tests/80passed/2expected skips,0failures/errors, BUILD SUCCESS;45Node,lint/build,70dev browser,63production browser/7expected skips прошли. Compose config --quiet прошёл. PostgreSQL не повторялся: SQL/приложение не менялись, предыдущий PG результат не является новым прогоном.

Ограничения: не проверены UI регистрация/login/SMTP, загрузка аватара через профиль, отмена/валидация редактирования, несколько одновременных редакторов, физические устройства и клавиатура PWA. Доступ к профилю по прямому маршруту не доказывает все переходы из чата. Показатели времени/новое ускорение не измерялись. Приложение, зависимости, Docker, рабочие данные и Web Push не менялись; SSE не включался.
