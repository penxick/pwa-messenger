# Отозванные данные в Query — 14.11.2026

Продолжение локальной оптимизации после миниатюр. Изменены только history/sessionCache и проверки frontend. Backend, API, CSS, Docker, БД, uploads, ключи и Web Push не менялись; SSE не включался. Прогресс остаётся около77%±5п.п., отдельная прибавка за локальный багфикс не начисляется.

## Причина и исправление

При HTTP403/404 основной истории интерфейс скрывал сообщения, но clearCachedMessages удалял только disk/Blob. Активный Query продолжал хранить items, материалы оставались в кеше. Обычный GC600000 не запускается для Query с подписчиком. При продвижении clearedThrough старые category keys также сохраняли payload до GC, хотя панель уже использовала новый ключ.

Основной запрос теперь вызывает существующий denyCachedChat из отдельного эффекта со стабильными зависимостями remoteDenied/user/chat. Он отменяет history/materials, удаляет страницы и материалы, оставляет пустую accessDenied историю. Эффект не зависит от query.data, которое сам меняет. Явный retry получает полную свежую историю и снимает accessDenied при успехе; временные503 сохраняют прежний offline-путь.

При advanced clear отменяются и удаляются только materials того же account/chat со старым cursor. Текущий/будущий cursor и другие чаты/аккаунты сохраняются. Cleanup завершён до последнего чтения current и merge: иначе sendAck, пришедший во время cancellation, мог быть потерян. Отдельный RED/GREEN тест воспроизвёл эту новую гонку и подтвердил сохранение синтетического подтверждённого сообщения.

loadOlder тоже обрабатывает advanced clear и HTTP403/404, поскольку предыдущая страница может первой узнать об очистке/отзыве доступа. После всех awaits перед imperative commit проверяются исходная sessionSignal, identity основного Query и его initialized/accessDenied состояние. RED/GREEN сценарий logout в abort microtask раньше создавал старый account Query снова, теперь после перехода на login таких Query нет. Новый beforeCommit по-прежнему снимает scroll anchor непосредственно перед commit.

## Disk-warm история

Ревью обнаружило вторую сильную ссылку: useQuery.initialData оставляет первый disk snapshot в query.resetState даже после замены текущих данных. Browser RED показал resetStateItems1 при уже пустой denied-history. Вместо initialData применяется однократный seed через публичный setQueryData(...,{updatedAt:0}) до useQuery, только когда самого Query ещё нет. Текущие данные доступны синхронно, initialized:false требует свежего запроса, resetState остаётся пустым. Существующие пустые/error/denied Query не восстанавливаются из disk.

Проверены существующие offline503 и send-during-initial-history сценарии. isFetched у seeded Query теперь true; текущий ChatPage не использует это поле. Private API библиотеки приложением не изменяются; resetState читается только в тесте установленной версии Query для проверки удержания.

## Доказательства и пределы

Семь targeted Vite/Chrome тестов проходят после воспроизводимых RED:

| Сценарий | До | После |
|---|---|---|
| Head403/404 | 1 cached history item,7materials, pending не отменён | history пустая/denied, materials0, abort, retry работает |
| Advanced clear | 5 obsolete category Queries сохранялись | obsolete0; current/future/other account/chat сохранены; late loader не вернул данные |
| Disk-warm denial/clear | resetStateItems1 | resetStateItems0 |
| Clear впервые в older page | obsolete5 даже после head poll с тем же cursor | obsolete0, pending отменён |
| Older403/404 | history/materials сохранялись до следующего head poll | очищены до возврата ошибки |
| Logout во время older cleanup | старый account Query создан снова | старых account Queries0 |

Тесты используют настоящий QueryClient/hook внутри браузера и синтетический API. Они импортируют Vite source modules для инспекции кеша, без debug hooks в приложении; в production эти семь проверок пропускаются. Production UI remote-clear/denied/retry/offline и остальные сценарии проверяются обычным suite. Older-first ответы управляются явно, без зависимости от пятисекундного таймера. Две Node-проверки подтверждают seed/updatedAt0/resetState и запрет повторного восстановления error/denied Query.

Это удаление отозванных payload из указанных Query-состояний, не измеренное уменьшение всей heap и не гарантия обнуления RAM/DOM/всех сторонних ссылок. Активная история/медиа не получили общего бюджета. Ошибки реального server ACL, физические устройства и Push этой mock-проверкой не подтверждаются; настоящая HTTP/JWT регрессия выполняется отдельно.

Финальные проверки: lint/build,37Node,68dev Playwright и61production passed;7source-inspection тестов ожидаемо пропущены только в production. Java72:71passed/1PG-onlyskip,0failures/errors,BUILD SUCCESS; настоящие HTTP browser PNG/catalog/lost-response и offline/reconnect также успешны. Entry index-BOg5S3ya.js372.36kB/gzip110.72kB. PostgreSQL27passed и dump/restore выполнены в предшествующей части этого блока; повтор после frontend-only изменения не требовался. Независимое финальное ревью блокеров не выявило. Локальная контрольная ветка — codex/optimization-query-revocation, поверх codex/optimization-attachment-previews; main и пользовательский индекс сохраняются.
