# Исходные 25 сценариев — проверенная область, 15.11.2026

Нумерация соответствует исходному ТЗ. «Локально» ниже означает указанный стенд, а не production/device приёмку. Browser mocks не подтверждают серверную персистентность, SMTP или Push. Количество тестов не равно количеству закрытых строк.

| № | Сценарий | Подтверждение | Остаток |
|---|---|---|---|
| 1 | Первый вход | Real UI/API/H2 register→wrong code400→verify200→first login200; persisted verification/BCrypt и mock mail; sequential MockMvc/H2/PG expiry/resend/old-code rejection/replay/verified resend и state-on-rejection checks | Реальная SMTP, concurrent verify/resend, UI expiry/resend/login до verify и device уровень; REGISTRATION_ACCEPTANCE.md, API_CONTRACT.md |
| 2 | Повторное открытие | shell: disk history503/theme/background reload; real HTTP/H2 list30cold/warm pairs, verified account disk cache/new document,12DOM rows/order and separate responseEnd | Установленная PWA/relaunch на устройстве, исторический UI baseline; BROWSER_LIST_MEASUREMENT.md |
| 3 | Чаты ↔ настройки | shell: общий DOM, draft, активный чат | Устройства |
| 4 | Большая переписка | ChatRegressionTest: pagination/SQL counts; shell: старые страницы/scroll/poll races | Реальные объёмы, RAM/CPU, устройства |
| 5 | Новый пустой диалог | RealBrowserHttpTest lifecycle: Public ID → empty UI; fresh recipient GET excludes empty id | Локальная базовая последовательность пройдена; общие границы стенда ниже |
| 6 | Первое сообщение | Real lifecycle: первый send → список обоих, preview/unread; новый диалог после everyone-delete | Локально пройден; полноценное сравнение delivery до/после остаётся в измерениях |
| 7 | Получение у B | TwoClientHttpTest и RealBrowserHttpTest: два JWT и браузера, настоящий API | Сеть/устройства, delivery→paint baseline |
| 8 | Непрочитанные | Real lifecycle: unread1, фиолетовый/серый badge после mute+reload, server unread0 и исчезновение после чтения/возврата | Большие счётчики и конкурентные обновления отдельно |
| 9 | Прочтение | Сервис/TwoClientHttpTest/real-api + lifecycle: server unread0 и read receipt у A после открытия B | Расширенные гонки и общий device уровень |
| 10 | Pin/unpin | Real lifecycle pin/unpin/reload/вторая вкладка; real UI/API11chats: точный order,10pins/reload, blocked11th без PUT, unpin/slot reuse/reload и Java final order | Concurrent mutations, identical pinnedAt, new-message reorder/device; PIN_ACCEPTANCE.md |
| 11 | Mute | Real lifecycle: mute/unmute API+UI/reload/вторая вкладка; badge color; Push recipient projection | Настоящая Push-доставка — отдельный внешний уровень |
| 12 | Удаление | Real lifecycle: оба режима delete, другой участник сохраняет допустимую историю; Java old chat row deleted; прежние rollback/duplicate-confirm/cache guards | Одновременная delete/send race, а не только последовательный flow |
| 13 | Общение после удаления | Real A/B lifecycle: ответ B возвращает чат A после clear без старой истории; everyone-delete/recreate с новым id | Локальный двухклиентный сценарий пройден |
| 14 | Вложения/голос | Настоящий multipart/encryption/PNG у A/B: preview320 и явный original1600; PNG/JPEG byte identity/ACL/fallback/budgets; desktop/mobile geometry/decode/retry; voice: synthetic MediaRecorder/playback | Реальные микрофоны, кодеки, большие файлы и устройства; CPU/active RAM и остальные форматы |
| 15 | Профиль собеседника | Real UI/API/H2: собственный edit/save/reload, публичные обновлённые имя/ID/bio/date у B, email не раскрывается; private GET/PATCH чужого403, Java persisted assertions; прежние compact avatar checks | UI переходы из чата, avatar upload/edit validation, устройства; PROFILE_ACCEPTANCE.md |
| 16 | Материалы | Real UI/API/H2: четыре категории; files/links50+1 с51unique ID; явный protected download/bytes; PNG decode/WAV metadata; clear A отзывает Blob/ACL, B сохраняет1/51/51/1; прежние preview/shared Blob checks | Управляемые late HTTP responses через clear, все file DOM rows, видео/кодеки и устройства; детали MATERIALS_ACCEPTANCE.md |
| 17 | Тема | shell: live применение и reload | Устройства |
| 18 | Фон | shell: пользовательский фон и reload | Устройства |
| 19 | Мобильная PWA | Мобильные viewports, hidden chat, avatar, остановка записи | Физическая установка/standalone/клавиатура/offline/Push |
| 20 | Desktop | Chrome UI и real API, сохранение чата/панелей; no-IntersectionObserver attachments/materials и общий observer для100аватаров | Другие браузеры/ОС; отсутствие IO симулировано в Chrome, не физический legacy browser |
| 21 | Интернет/reconnect | shell:503/network abort, две отдельные ошибки истории, восстановление без focus | RealBrowserReconnectTest: actual offline→online/foreground, same URL/draft/UUID; физическая сеть/PWA остаётся |
| 22 | Дубли запросов | Shared avatar, presence batch/no restart, one-shot page dedup | Повторное подтверждение DELETE проверено; полная нагрузка и несколько вкладок |
| 23 | Два аккаунта | Два JWT/browser context, HTTP ACL; real UI A→logout→B→logout→A без reload, document marker, сохранённый draft/DOM до выхода и удалённый после, пустой новый composer, собственные preview/history и user/token purge | Heap/late response isolation, устройства и расширенный Push lifecycle; LOGIN_ACCEPTANCE.md |
| 24 | Несколько вкладок | Cross-tab logout; real lifecycle двух вкладок A: pin/mute reconciliation через focus/poll | Расширенный concurrent read/pin/mute; мгновенный cross-tab sync не заявлен |
| 25 | Консоль/логи | Real-api/lifecycle: pageerror/console/API guard; exact old-chat403/404 allowance; безопасный failure method/path/status trace | Backend logs при длительной нагрузке отдельно |

Основные доказательства находятся в backend/src/test/java/com/penx/messenger, frontend/tests/browser и frontend/tests/*.test.mjs. Точные результаты общего прогона — RESULTS.md. Физические PWA, настоящая SMTP/Push-доставка и production-нагрузка не объявляются подтверждёнными.
