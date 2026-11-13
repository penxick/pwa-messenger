# Отложенные страницы: эксперимент не принят — 13.11.2026

Проверены shared React.lazy для Profile/Theme/ChatTheme/UserProfile с локальными Suspense/error boundaries. Targeted browser-тесты подтвердили отсутствие module fetch до открытия, сохранение DOM/draft при загрузке и при искусственном module failure. Затем измерены две production-сборки на одних исходниках, отличающиеся import wiring и локальными boundaries. Before-сборка воспроизвела entry index-BjHDwDQJ.js 367333bytes, как до эксперимента. Порядок чередуется, 2 прогрева +30 samples, одинаковые intercepted API/1000 text fixtures, свежие Chrome contexts, loopback static HTTP без компрессии.

| Метрика | Before p50 / p95 | Deferred p50 / p95 |
|---|---|---|
| Готовность чата, ms | 436.1 / 556.7 | 438.3 / 619.4 |
| Настройки, ms | 77.2 / 102.9 | 77.6 / 103.2 |
| Начальный JS, uncompressed bytes | 367333 | 349337 |
| Начальные JS requests | 1 | 3 |
| JS heap после GC, bytes | 3468520 / 3472752 | 3501320 / 3502192 |
| Сохранённый draft | 30 из30 | 30 из30 |

Entry258.64kB вводит в заблуждение без preload41.08+49.61kB. Сумма gzip начальных файлов примерно109.08kB против109.30kB до изменения, с дополнительными запросами; сумма всех chunks больше. Устойчивое ускорение/выигрыш памяти не подтверждены. Разницу p95 одного прогона не объявляем статистически значимой регрессией. Практической пользы для этой задачи недостаточно, поэтому lazy wiring/error boundaries и их специфические тесты удалены; исходные eager imports сохранены. Результаты не выдаются за метрики финальной версии.

Сырые samples/build SHA: DEFERRED_PAGES_EXPERIMENT_30.json. Compare-Browser.mjs теперь считает все initial JS resources, а не только entry, и поддерживает отдельный before build через PENX_BENCH_BASELINE_DIR/PENX_BENCH_OUTPUT. Production Playwright config оставлен для проверки конечной сборки; backend/data/Docker не менялись этим экспериментом.
