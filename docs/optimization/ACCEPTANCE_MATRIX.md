# Исходные 25 сценариев — проверенная область, 14.11.2026

Нумерация соответствует исходному ТЗ. «Локально» ниже означает указанный стенд, а не production/device приёмку. Browser mocks не подтверждают серверную персистентность, SMTP или Push. Количество тестов не равно количеству закрытых строк.

| № | Сценарий | Подтверждение | Остаток |
|---|---|---|---|
| 1 | Первый вход | AccountHttpRegressionTest: register/verify/login/JWT, H2 и PostgreSQL, mock SMTP | Полный UI входа и настоящая почта |
| 2 | Повторное открытие | shell: дисковая история при503, reload темы/фона | Установленная PWA/relaunch на устройстве |
| 3 | Чаты ↔ настройки | shell: общий DOM, draft, активный чат | Устройства |
| 4 | Большая переписка | ChatRegressionTest: pagination/SQL counts; shell: старые страницы/scroll/poll races | Реальные объёмы, RAM/CPU, устройства |
| 5 | Новый пустой диалог | chat-search: поиск/open/header/empty; ChatRegressionTest: пустой чат скрыт от B | Цельный browser/API сценарий создания |
| 6 | Первое сообщение | ChatRegressionTest: empty/read/mute/pin/clear/resume; shell: send/history race | Новый диалог → первый send в real browser |
| 7 | Получение у B | TwoClientHttpTest и RealBrowserHttpTest: два JWT и браузера, настоящий API | Сеть/устройства, delivery→paint baseline |
| 8 | Непрочитанные | ChatRegressionTest: unread count | Полный UI цикл badge |
| 9 | Прочтение | Сервис, TwoClientHttpTest, real-api.mjs: receipt у отправителя | Устройства и расширенные гонки |
| 10 | Pin/unpin | chat-controls: payload, успешные переключения, rollback; сервисные тесты | Real browser/API persistence, overlapping UI mutations |
| 11 | Mute | chat-controls: payload/rollback; Push recipient projection | Реальная Push-доставка |
| 12 | Удаление | chat-controls: отмена и оба режима; сервис; shell: clear/denied; Query purge head/older403/404 и clear, disk-warm resetState, late-loader/logout guards | API500/retry и duplicate-confirm1DELETE проверены; real UI/API delete race и устройства остаются |
| 13 | Общение после удаления | ChatRegressionTest: clear/resume | Два real browser клиента |
| 14 | Вложения/голос | Настоящий multipart/encryption/PNG у A/B: preview320 и явный original1600; PNG/JPEG byte identity/ACL/fallback/budgets; desktop/mobile geometry/decode/retry; voice: synthetic MediaRecorder/playback | Реальные микрофоны, кодеки, большие файлы и устройства; CPU/active RAM и остальные форматы |
| 15 | Профиль собеседника | shell: компактный JWT avatar; AccountHttpRegressionTest: public email не раскрывается | Полный профиль на устройствах |
| 16 | Материалы | shell: каталог, clear/denied; cursor/category queries; настоящий HTTP media-каталог с previewUrl, повторным использованием Blob чата и явным original | Остальные категории и пагинация в real browser/API, устройства |
| 17 | Тема | shell: live применение и reload | Устройства |
| 18 | Фон | shell: пользовательский фон и reload | Устройства |
| 19 | Мобильная PWA | Мобильные viewports, hidden chat, avatar, остановка записи | Физическая установка/standalone/клавиатура/offline/Push |
| 20 | Desktop | Chrome UI и real API, сохранение чата/панелей; no-IntersectionObserver attachments/materials и общий observer для100аватаров | Другие браузеры/ОС; отсутствие IO симулировано в Chrome, не физический legacy browser |
| 21 | Интернет/reconnect | shell:503/network abort, две отдельные ошибки истории, восстановление без focus | RealBrowserReconnectTest: actual offline→online/foreground, same URL/draft/UUID; физическая сеть/PWA остаётся |
| 22 | Дубли запросов | Shared avatar, presence batch/no restart, one-shot page dedup | Повторное подтверждение DELETE проверено; полная нагрузка и несколько вкладок |
| 23 | Два аккаунта | Два JWT/browser context, HTTP ACL; session tests | Устройства и расширенный Push lifecycle |
| 24 | Несколько вкладок | Cross-tab logout и отмена старой сессии | Обычная совместная работа, read/pin/mute |
| 25 | Консоль/логи | real-api: pageerror, console.error, неожиданные API4xx/5xx; безопасные pathname/status | Точные intentional transport faults исключены; полный аудит backend logs под нагрузкой остаётся |

Основные доказательства находятся в backend/src/test/java/com/penx/messenger, frontend/tests/browser и frontend/tests/*.test.mjs. Точные результаты общего прогона — RESULTS.md. Физические PWA, настоящая SMTP/Push-доставка и production-нагрузка не объявляются подтверждёнными.
