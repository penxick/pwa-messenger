# Настоящий вход, выход и смена аккаунта — 14.11.2026

Existing RealBrowserHttpTest: отдельная UUID H2/test profile, случайный loopback port, production dist, Chrome1440×900. Java создаёт двух verified пользователей с BCrypt паролями и третьего собеседника; у A/B отдельные чаты с разными текстовыми fixtures. JWT в browser не засевается: он получается настоящим POST login из формы. Все данные синтетические, SMTP не вызывается.

Проверено:
- неверный пароль даёт400, видимый alert и отсутствие authToken;
- правильный пароль даёт200, /chats, правильный account id и собственный preview;
- открытие чата показывает собственную историю; прямой авторизованный history GET подтверждает ровно ожидаемый текст, чужого текста в DOM нет;
- выход через Settings удаляет user/token и переводит на /login;
- вход B в том же browser context не показывает историю A; выход B и повторный вход A возвращают A историю.

Переход к Settings использует прямую навигацию с reload, затем реальную кнопку выхода. Это проверяет storage/session и actual HTTP/UI account switching, но не сохранение всех смонтированных компонентов через logout без reload. Запрет прямого доступа к чужому chatId здесь не проверяется повторно; JWT ACL покрыты отдельными backend сценариями.

Unexpected page/console/API errors проваливают сценарий. Исключён только login400; проверено, что такой ответ ровно один. Пароли/JWT/ответы не печатаются. Child/browser/server закрываются в finally; удаляются только собственные fixtures.

Первый targeted упал из-за локатора теста: preview содержит «Вы:», поэтому exact text не совпадал. Проверка preview перенесена на chat link; проверка открытой истории осталась exact. Исправлений приложения не потребовалось. Повтор targeted1passed/0failures/errors, BUILD SUCCESS. Полный backend83tests/81passed/2expected skips,0failures/errors, BUILD SUCCESS;45Node/lint/build и Compose config --quiet прошли. Dev/prod browser suites и PG в этом блоке повторно не запускались: приложение/SQL/frontend specs не менялись; предыдущие70dev/63production+7expected skips не являются новым прогоном.

Ограничения: аккаунты заранее verified; UI регистрация/email verification/SMTP не пройдены. Реальные PWA/Push/logout unsubscribe доставки, несколько устройств и физическая сеть не подтверждены. Автоматический SSE, Docker, рабочая БД, данные, исходники приложения и зависимости не менялись. Новый benchmark/процент ускорения этим тестом не измерялся.
