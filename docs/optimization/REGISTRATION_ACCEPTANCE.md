# Регистрация, подтверждение почты и первый вход — 14.11.2026

Отдельный opt-in RegistrationBrowserHttpTest запускает Spring test context с принудительно уникальной H2, synthetic uploads и случайным loopback HTTP port. Existing production dist/Chrome1440×900; mock API нет. Подменён только EmailService: вместо SMTP синтетический код передаётся Node через уникальный target файл, удаляемый в finally. Рабочие credentials/сервисы/данные не используются.

UI flow: login→ссылка «Регистрация»→форма register→POST200→verify-email без authToken→неверный пятизначный код/HTTP400→правильный код/HTTP200→login→форма/HTTP200→/chats и ожидаемый account id. Java проверяет persisted username/email/emailVerified, BCrypt matches и ровно один вызов mail для синтетического адреса. Registration response не содержит password.

Unexpected console/page/API errors проваливают тест; исключён только точный verify400, таких ответов должен быть ровно один. Код/пароль/JWT не выводятся итоговой диагностикой. Дочерний процесс/Chrome/static server закрываются в finally. Synthetic rows принадлежат только UUID H2 с create-drop и завершаются вместе с тестовым контекстом; рабочая БД не используется.

Первый targeted выявил неверное ожидание шестизначного кода в новом тесте: существующий generateFiveDigitCode выдаёт пять цифр. Исправлена только проверка теста; диагностируется boolean формата, без печати кода. Повтор targeted1passed/0failures/errors, BUILD SUCCESS. После завершения временных registration-code файлов0.

Финальная регрессия:84backend tests/82passed/2expected skips,0failures/errors, BUILD SUCCESS;45Node/lint/build, синтаксис двух Node scripts и Compose config --quiet прошли. Временных code-файлов0. Независимое read-only ревью без блокеров. Dev/prod suites и PostgreSQL не повторялись: приложение/SQL не менялись; прежние результаты не являются новым прогоном. Этот сценарий не подтверждает реальную SMTP-доставку, resend/cooldown/expiry/reuse кода, UI запрет login до verify, восстановление verify route после reload, UI duplicate registration, полный password recovery, устройства/PWA/Web Push или production-нагрузку. Исходники приложения, зависимости, Docker/БД/ключи/Push не менялись; SSE не внедрялся. Новое ускорение не измерялось.

Дополнение15.11.2026: [API_CONTRACT.md](API_CONTRACT.md) подтверждает последовательные expiry/resend/replay и state-on-rejection в MockMvc/H2/PostgreSQL с mock mail. Это закрывает соответствующие server/controller границы; UI expiry/resend, concurrent verify/resend и настоящая SMTP-доставка остаются открыты. Исторический результат UI выше не пересчитан.
