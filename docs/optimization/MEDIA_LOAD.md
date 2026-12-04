# HTTP media: стоимость preview и crypto provider — 14.11.2026

Стенд MediaHttpLoadTest включается только penx.media.load=true. Принудительно используются test profile, UUID H2, synthetic keys/uploads и случайный loopback HTTP port. Рабочий Docker, PostgreSQL, файлы пользователей и ключи не используются. Новых зависимостей нет.

## Измерение

Для каждого PNG/JPEG900×600: проверка исходных байтов и preview320, три warmup pairs, тридцать measured pairs с чередованием original-first/preview-first. Таймер включает получение всего тела ответа. Затем четыре волны по восемь запросов preview; считаются уменьшенные ответы, original fallback и capacity503. После волн проверяется не просто200, а восстановление выдачи уменьшенного тела.

CPU — время всей JVM, включая HttpClient, server, GC и фоновые потоки; не CPU одного endpoint. CPU отдельных одновременных запросов пересекается и не суммируется: для волн используется общий process delta. Heap снимается раз в20ms и включает создание fixtures, upload и warmup; sampled maximum не является точным пиком, RSS или allocation/request. Общий wall/CPU/GC также включает подготовку. Фиксированный порядок PNG→JPEG, три прогрева и последовательный порядок BEFORE→AFTER оставляют JIT/host-load effects. Это loopback/H2 burst measurement, не sustained production throughput, браузерный paint или мобильная сеть.

Исходные серии MEDIA_HTTP_RUN1/2.json и окончательные MEDIA_HTTP_AFTER1/2.json должны выполняться одинаковой командой с -Dtest=MediaHttpLoadTest, -Dpenx.media.load=true и -DargLine=-Xmx256m -Djava.awt.headless=true, каждый раз в новом Maven fork. Предварительные AFTER с дополнительным FileEncryptionTest не используются для итогового сравнения: другой прогрев нарушал сопоставимость. Raw содержит только числовые метрики/классификацию, без JWT, URL, содержимого и credentials.

## Причина и изменение

openDecrypted создавал BouncyCastleProvider на каждый GET. Установленный BC1.86 повторно инициализировал каталог алгоритмов. Теперь private lazy holder хранит один локальный Provider, но Cipher.getInstance по-прежнему создаёт отдельный Cipher для каждой операции. Ключ экземпляра сервиса, IV из файла, GCM authentication-before-exposure, spool, ограничения/cleanup и формат не менялись. Security.addProvider/порядок глобального реестра не изменяются; PushNotificationService сохранён.

Новая регрессия расшифровывает4разных файла/ключа в4потоках по4раза с полным сравнением bytes; до/после проверяются длина и identity каждого глобального Provider. Существующие wrong-key/tamper/truncated/90MiB/spool/capacity tests остаются обязательными. Независимое read-only ревью подтвердило локальность provider reuse; замечания recovery и finally-cleanup измерителя исправлены.

## Проверки и границы

Две независимые серии до и после, по30замеров каждого представления в каждой серии; интервалы ниже — значения двух запусков, не confidence intervals:

| Представление | p50 до, ms | p50 после, ms | CPU30GET до, ms | CPU30GET после, ms |
|---|---:|---:|---:|---:|
| PNG original | 424–482 | 84–89 | 18047–20500 | 5906–6422 |
| PNG preview | 462–530 | 126–131 | 20313–24109 | 6594–8297 |
| JPEG original | 373–443 | 33–35 | 14422–16953 | 2406–2438 |
| JPEG preview | 405–470 | 63–68 | 15438–17234 | 3234–4016 |

PNG1621746→230323bytes, JPEG327517→32790bytes; размеры тел до/после provider reuse не менялись. На loopback preview после оптимизации по-прежнему дороже original из-за декодирования. В каждой серии каждого формата32burst requests дали8reduced/24original fallback/0capacity503. Это демонстрирует, что при занятых двух decode slots75% этой конкретной волны использовали оригиналы; уменьшение трафика под произвольной нагрузкой не гарантируется. После каждой группы восстановлена уменьшенная выдача.

Sampled heap maximum249.4/253.7MiB до и200.3/192.1MiB после; GC318/249→49/45, GCtime2159/1729→198/182ms. Это наблюдаемые значения всей тестовой JVM/подготовки при Xmx256m, не RAM cap, не retained heap и не чистая память preview. Частота20ms может пропускать пики. Регулярные фоновые процессы Windows не контролировались, другие нагрузочные команды проекта во время формальных серий не запускались; порядок BEFORE→AFTER не рандомизирован.

Финальная backend-регрессия:74tests,72passed/2skips (PG-only и opt-in MediaHttpLoadTest),0failures/errors,BUILD SUCCESS. FileEncryptionTest11passed, включая новую разноключевую параллельность и identity/order глобальных providers; actual HTTP/JWT/browser PNG/catalog/lost-response/offline/reconnect прошли. Две отдельные формальные load-серии после изменения прошли, как и две до. Frontend lint/build/37Node,68dev/61production Playwright успешны;7source-inspection tests ожидаемо пропущены в production. Entry index-BOg5S3ya.js не менялся. Disposable PostgreSQL18.6:27passed/0skips; dump/restore1000probe/8tables/100linkedmessages/identity/index/idempotency успешны. Временный контейнер удалён; все3рабочих ID/StartedAt/running совпадают до/после. Synthetic media-load uploads файлов после завершения0. Логи backend/target/media-*.log.

Оптимизация уменьшает повторную crypto-initialization работу, не меняет данные/ключи/API. Экономия response bytes не равна ускорению приложения. Active media RAM, steady-state нагрузка, реальные устройства/PWA/Push и production PostgreSQL остаются открытыми. Реальная Push-доставка не проверяется неизменностью provider registry.
