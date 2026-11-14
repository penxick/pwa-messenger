# Повторное сравнение актуальной сборки — 14.11.2026

Существующий Compare-Browser.mjs выполнен заново:2warmup+30измерений каждой версии, порядок чередуется, fresh desktop production Chrome contexts1440×900. Baseline ref codex/optimization-baseline, entry index-CCyicj9_.js (SHA256 совпадает с предыдущей серией); current index-C5fKdjSk.js. Raw с hash/browser/samples — BROWSER_COMPARISON_CURRENT_30.json.

| Метрика | Baseline p50/p95 | Current p50/p95 | Разница p50 |
|---|---:|---:|---:|
| Готовность переписки, ms |608.2/836.8|248.1/324.9|−59.2%|
| Настройки, ms |441.3/573.1|55.1/73.6|−87.5%|
| Startup API calls |10/10|7/7|−30%|
| Startup JSON bytes |1362191/1362191|34581/34581|−97.5%|
| JS heap после GC, bytes |10652024/11016860|3476408/3484404|−67.4%|
| Дополнительные transition calls |4/4|0/0|−4|
| Transition JSON bytes |681029/681029|0/0|−681029|

Черновик: baseline0/30, current30/30. Entry JS321244→373552bytes (+16.3%); gzip исходной/текущей сборки95.17→111.19kB. Рост bundle отражён явно.

API полностью синтетический/intercepted,1000text messages; backend/PG/Push/реальная сеть не участвуют. Готовность истории — появление последнего сообщения и двойной requestAnimationFrame, не profiler commit duration/физический paint. Heap после forced GC не общая RAM, не память активных изображений. Программные route transitions одинаковы. Внешняя нагрузка хоста не фиксировалась; отличия абсолютных задержек от серии12.11 не означают ускорение только последних изменений. Парные результаты относятся к указанным двум сборкам, не к произвольному production workload.

Первый sandbox запуск остановился на ERR_NETWORK_ACCESS_DENIED loopback; повтор существующей команды вне ограничения завершил30пар успешно. Приложение, зависимости, Docker и рабочие сервисы не менялись. Docker Compose config --quiet прошёл; эта read-only проверка не запускает/не пересоздаёт контейнеры.

Воспроизведение: подготовленный baseline dist в backend/target/frontend-baseline/frontend/dist; из frontend `node scripts/Compare-Browser.mjs 30`. Не запускать одновременно другие нагрузочные команды. Все временные browser contexts и два статических loopback-сервера закрываются в finally.
