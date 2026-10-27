# PenxMessenger: фактическая архитектура

Дата: 28.10.2026, Asia/Krasnoyarsk. Этап: аудит до рефакторинга.

Источник истины — текущее рабочее дерево `C:\pwa\pwa-messenger`, включая staged, unstaged и untracked файлы. HEAD: `0b91dcd`; он НЕ описывает все изученные изменения. GitHub и ZIP-архивы не использовались как актуальный код. Рабочие файлы приложения, конфигурация и данные не изменялись; production-сборка создала обычные артефакты `frontend/dist`.

## Стек и развёртывание

| Слой | Подтверждено |
|---|---|
| UI | React/React DOM 19.2.5, React Router DOM 7.14.2, JSX; версии из package-lock.json |
| Сборка | Vite 8.0.9, ESLint 9.39.4; npm scripts: lint/build/dev/preview |
| Backend | Java target 21, Spring Boot 3.5.13; Spring MVC, Security JWT resource server, JPA, mail, actuator |
| Дополнительные зависимости | WebSocket starter, Flyway; web-push 5.1.2, HttpClient 4.5.14, jose4j 0.9.6, BouncyCastle 1.86 |
| БД | работающий PostgreSQL 18.6; Compose image postgres:18 |
| Контейнеры | Node 22 Alpine → Nginx stable Alpine; Maven 3.9/Temurin 21 → Temurin 21 JRE |
| Доступ | frontend привязан к 127.0.0.1:8088; Nginx `/api/` → backend:8080 → database:5432 |
| Хранение | именованный PostgreSQL volume; `backend/uploads` смонтирован в `/app/uploads` |
| Публичный вход | app.penxio.ru указан в ТЗ; Cloudflare Tunnel отсутствует в Compose, его внешняя конфигурация и публичная задержка не проверены |

Секреты конфигурации не копируются в документы. Compose успешно прошёл `config --quiet`; три контейнера работали, БД healthy. Работающий контейнер и локальные исходники могут отличаться: образ не пересобирался и идентичность исходников образу не доказана.

## Карта зависимостей

```text
BrowserRouter / App
 ├─ PresenceHeartbeat (POST каждые 20 с)
 ├─ PersistentSections
 │   ├─ ChatsPage (список, поиск, меню; isActive используется)
 │   └─ SettingsPage (isActive передан, но не используется)
 │       ├─ ProfilePage / ThemePage / ChatThemePage (embedded на ПК)
 │       └─ собственный ChatPage на ПК >=850px
 └─ Routes
     ├─ login / register / verify-email
     ├─ chats/:chatId → второй, маршрутный ChatPage
     └─ profile / theme / chat-theme / users/:userId

ChatPage → ContactInfoPanel на ПК >=1100px
         → AttachmentView → защищённый fetch → Blob URL
         → MediaRecorder → multipart upload
UI → api.js (request / authFetch) → Nginx → Spring Security
   → CurrentUser → Controllers → Services → JPA repositories → PostgreSQL
ChatController → PushNotificationService → commonPool → push gateway
Push gateway → sw.js → уведомление / переход к чату
```

`MainLayout.jsx` существует, но не является общим корнем маршрутов. Настоящего единого трёхколоночного App Shell нет. CSS-скрытие PersistentSections сохраняет React-поддеревья. Маршрутный ChatPage при выходе в настройки размонтируется; настройки самостоятельно выбирают первый чат из собственного списка. iframe в исходниках не обнаружен.

## Данные и жизненный цикл

- `api/api.js`: request имеет timeout 25 секунд и объединяет внешний AbortSignal; прямой authFetch только подставляет текущий токен, без общего timeout/401 recovery. Общей дедупликации запросов нет.
- `sessionCache.js`: Map по userId, localStorage по аккаунту, срок 7 дней; последние 100 сообщений на чат, ограничение 650000 символов для записи; профили до 100000 символов. У списка отбрасываются аватары длиннее 90000 символов. Суммарной квоты и реактивных подписок нет.
- Отдельно существуют state страниц, sessionStorage заголовков чатов, localStorage недавнего поиска (15 пользователей), `user`, `authToken`, `appTheme`, `chatTheme`.
- ChatsPage, SettingsPage и ProfilePage независимо получают собственный профиль. SettingsPage имеет отдельный список чатов. ContactInfoPanel и UserProfilePage независимо получают публичный профиль.
- Изменения pin/mute/delete частично оптимистичны; send добавляет подтверждённое сообщение локально. Согласованного обновления всех копий данных нет.
- JWT HS256 действует 12 часов; refresh endpoint не обнаружен. Logout удаляет user/token, но не вызывает имеющуюся clearSessionCache и не отключает push-подписку. Реакции на смену аккаунта в другой вкладке нет; storage listener настроек обновляет только тему.

## API и серверные операции

| Контроллер | Контракты и зависимости |
|---|---|
| UserController | register/login; public/{publicId}; search с prefix и limit 25; own profile; public-profile; PATCH profile/public-id/password |
| EmailVerificationController | verify/resend и send-code/{userId}; код, срок действия, SMTP |
| ChatController | private/open; user/{userId}; {chatId}; messages GET/POST; attachments upload; files/{storedName}; read/{messageId}; pin/mute; DELETE с forEveryone |
| PresenceController | heartbeat и GET одного пользователя; ConcurrentHashMap, окно 55 с, без периодической очистки |
| PushController | public-key, subscribe, unsubscribe, status, test; идентификатор пользователя из JWT |

ChatService объединяет поиск приватного чата, создание, сообщения, вложения, сборку DTO, прочтение, закрепление, mute и удаление. История не пагинируется. Поиск существующей пары обходит приватные чаты первого пользователя. Список чатов фильтрует пустые диалоги у обоих участников. Заголовок нового пустого чата доступен отдельным GET с проверкой членства.

Текст сохраняется до вызова notifyChat; сетевой Web Push уже асинхронный. Поиск получателей push остаётся в потоке HTTP-запроса. Для каждой подписки создаются PushService и HTTP-клиент, таймауты 7/10 секунд; bounded executor и надёжная очередь не реализованы.

## Схема и транзакции

`users` → `chat_members` → `chats`; `messages` с chat_id/sender_id; `attachments` с message_id; `email_verification_codes` с user_id; `push_subscriptions` с user_id. Сущности используют LAZY ManyToOne, DTO не раскрывают пароли. В истории аватар sender намеренно равен null, но список чатов содержит otherUser.avatarUrl.

У ChatMember есть lastReadMessageId, clearedThroughMessageId, pinnedAt, notificationsMuted. Уникальность (chat_id,user_id) не гарантирует уникальность приватной пары между разными чатами. markRead/pin/mute/delete имеют транзакции; openPrivateChat/send/upload не имеют общей сервисной транзакции. В upload запись файла, сообщения и attachment разнесена.

`ddl-auto: update`; миграций в исходниках не найдено. Таблица flyway_schema_history существует, статистическая оценка строк — 0. Нельзя включать новые миграции без установления baseline существующей БД. Реальные индексы и планы приведены в PERFORMANCE_AUDIT.md.

## Вложения, PWA, мобильный UI

Вложения передаются multipart; лимиты 20 MiB фото, 25 MiB аудио, 90 MiB видео/прочее, общий ingress 100 MB. Файлы новых загрузок зашифрованы AES-256-GCM на сервере; старые файлы поддерживаются. Перед скачиванием проверяются членство и clearedThroughMessageId. Это шифрование хранения, не E2EE. Код использует потоки, но фактический пик памяти GCM/provider при больших файлах не измерен.

Клиент скачивает весь файл в Blob при монтировании AttachmentView/FilePreview. Превью и серверного API общих материалов нет: панель извлекает материалы из полной истории. Это обязательная зависимость при будущей пагинации.

SW содержит push/notificationclick, но не fetch/cache обработчики. Регистрируется при enablePush. В текущих public/index.html нет manifest и подключения manifest; полноценный offline shell не реализован. Это вывод о локальном коде, не утверждение о ранее установленной версии PWA.

Вёрстка использует 100dvh, overflow-контейнеры, safe-area снизу/сбоку в composer, 16px input, MediaRecorder и Blob URL cleanup. index.html не содержит viewport-fit=cover; visualViewport-обработчиков нет. Поведение клавиатуры и safe-area на реальных iPhone/Android требует проверки.
