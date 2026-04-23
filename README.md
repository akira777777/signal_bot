# Signal Auto-Poster

Самохостинговый рассыльщик для Signal. Отправляет одно и то же сообщение (текст + опциональные вложения) в список групп и номеров Signal по настраиваемому интервалу или cron-расписанию. Управление — через веб-интерфейс.

> ⚠️ **Предупреждение о массовых рассылках.** Условия использования Signal не поощряют рассылку одинакового контента в множество групп. Номера, которые это делают, получают от Signal ограничения или временные баны. Этот сервис реализует обязательный тротлинг (случайная пауза между получателями), повторы с backoff и автоматическое выключение получателя при постоянной ошибке — но ответственность за разумное использование на операторе. **Если вы будете спамить — номер забанят.**

Для быстрого старта на русском смотри [ИНСТРУКЦИЯ.md](ИНСТРУКЦИЯ.md).

---

## Архитектура

```
           ┌────────────┐    HTTP     ┌──────────────────────────┐
 Браузер ─▶│  web/      │────────────▶│ signal-cli-rest-api      │
           │  (Express) │             │ (Docker, MODE=json-rpc)  │
           └─────┬──────┘             └──────────────────────────┘
                 │
                 ▼
           ┌────────────┐   вызывает   ┌────────────┐
           │ scheduler/ │─────────────▶│ signal/    │
           │ (cron/int) │              │ адаптер    │
           └─────┬──────┘              └────────────┘
                 │
                 ▼
           ┌────────────┐
           │ store/     │  better-sqlite3 WAL, один файл в DATA_DIR
           └────────────┘
```

Слои:

| Слой             | Роль |
|------------------|------|
| `src/signal/`    | Адаптер к `bbernhard/signal-cli-rest-api`. Не знает ни о планировщике, ни об HTTP. |
| `src/scheduler/` | Жизненный цикл задачи (старт/пауза/возобновить/стоп), cron + интервал, повторы, тротлинг. |
| `src/web/`       | Express-маршруты, UI на htmx + Alpine + Tailwind, bearer/cookie-аутентификация, CSRF. |

Общее: `src/store/` (SQLite DAO + миграции) и `src/config/` (валидация env через zod).

---

## Быстрый старт (Docker Compose)

```bash
cp .env.example .env
# отредактируйте .env и укажите SIGNAL_NUMBER в формате E.164 (+СС...)

docker compose up -d
docker compose logs -f app   # посмотрите автосгенерированный WEB_AUTH_TOKEN в логе
```

Веб-интерфейс: `http://127.0.0.1:3000`. Оба контейнера по умолчанию слушают только `127.0.0.1` — см. раздел «Reverse proxy + TLS» ниже для продакшена.

---

## Регистрация номера Signal (первый запуск)

signal-cli-rest-api требует реальный номер, способный принять SMS или звонок. VoIP-номера обычно не подходят.

1. Получите CAPTCHA-токен:
   - Откройте `https://signalcaptchas.org/registration/generate.html`
   - Решите CAPTCHA
   - Правой кнопкой по ссылке **«Open Signal»** → копируйте ссылку. Она выглядит как `signalcaptcha://03AGdBq25...`
2. Запросите регистрацию:
   ```bash
   curl -X POST http://127.0.0.1:8080/v1/register/+79991234567 \
        -H "Content-Type: application/json" \
        -d '{"captcha":"signalcaptcha://03AGdBq25...","use_voice":false}'
   ```
3. На номер придёт SMS с шестизначным кодом:
   ```bash
   curl -X POST http://127.0.0.1:8080/v1/register/+79991234567/verify/123456
   ```
4. Перезапустите приложение — UI становится доступным.

---

## Конфигурация

Все настройки — через переменные окружения (валидация в [`src/config/env.js`](src/config/env.js)):

```
BIND_HOST=127.0.0.1
PORT=3000
WEB_AUTH_TOKEN=         # автогенерируется при первом запуске, выводится в stdout
SESSION_SECRET=         # автогенерируется при первом запуске, сохраняется в DATA_DIR/auth.json

SIGNAL_API_URL=http://signal-cli-rest-api:8080
SIGNAL_NUMBER=+7...     # E.164, обязательно

TZ=Europe/Prague
BASE_DELAY_MS=2000
JITTER_MS=1500
RETRY_1_DELAY_MINUTES=10
RETRY_2_DELAY_MINUTES=30
MAX_ATTEMPTS=3

DATA_DIR=./data
LOG_LEVEL=info
```

### Получение токена при первом запуске

Если `WEB_AUTH_TOKEN` пуст, при первом запуске криптостойкий токен генерируется и один раз печатается в stdout:

```
[auth] Generated WEB_AUTH_TOKEN: 9a8b7c6d5e4f3g2h1i0jKL...
```

Скопируйте его; используйте на `/login` или как `Authorization: Bearer ...` в API. Токен сохраняется в `${DATA_DIR}/auth.json`. Для смены удалите этот файл (или явно задайте `WEB_AUTH_TOKEN`).

---

## HTTP API

Все маршруты кроме `/login`, `/health` и `/metrics` требуют аутентификации:

- `Authorization: Bearer $WEB_AUTH_TOKEN`, или
- Подписанная сессионная кука, выданная после `POST /login` с полями `{token, _csrf}`.

Методы, меняющие состояние, требуют CSRF (заголовок `x-csrf-token` или поле `_csrf` в теле) при кук-аутентификации. Клиенты с bearer-токеном CSRF не проверяют.

| Метод  | Путь                            | Назначение |
|--------|---------------------------------|------------|
| GET    | `/`                             | Панель |
| GET    | `/recipients`                   | Страница получателей |
| GET    | `/message`                      | Редактор сообщения |
| GET    | `/schedule`                     | Управление расписанием |
| POST   | `/api/recipients`               | Создать получателя |
| PATCH  | `/api/recipients/:id`           | Обновить (вкл/выкл/переименовать) |
| DELETE | `/api/recipients/:id`           | Удалить |
| POST   | `/api/recipients/sync`          | Подтянуть группы из Signal |
| PUT    | `/api/message`                  | Обновить текст |
| POST   | `/api/attachments`              | Загрузить файл (multipart) |
| DELETE | `/api/attachments/:id`          | Удалить вложение |
| PUT    | `/api/schedule`                 | Изменить режим/интервал/cron/TZ/dry\_run |
| POST   | `/api/schedule/{start,pause,resume,stop}` | Управление жизненным циклом |
| POST   | `/api/schedule/test-send`       | Отправить текущее сообщение одному получателю |
| GET    | `/api/status`                   | JSON-снимок состояния |
| GET    | `/api/events?limit=200`         | Последние события |
| GET    | `/health`                       | Liveness (без аутентификации) |
| GET    | `/metrics`                      | Возвращает `501` — не поддерживается в v1 |

---

## Reverse proxy + TLS (Caddy)

Для продакшена поставьте Caddy (или nginx) перед приложением. Пример `Caddyfile`:

```
signal-poster.example.com {
  encode zstd gzip
  reverse_proxy 127.0.0.1:3000 {
    header_up X-Forwarded-Proto {scheme}
  }
  header {
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    X-Content-Type-Options "nosniff"
    Referrer-Policy "strict-origin-when-cross-origin"
  }
}
```

Caddy сам получает Let's Encrypt сертификаты. **Не публикуйте приложение напрямую по HTTP** в интернет.

---

## Резервное копирование

Всё лежит в `DATA_DIR`:

```
data/
  app.sqlite            # SQLite БД (WAL)
  app.sqlite-wal
  app.sqlite-shm
  auth.json             # WEB_AUTH_TOKEN + SESSION_SECRET
  media/
    <uuid>/<filename>   # загруженные вложения
```

Сохраняйте всю папку. Для строгой консистентности остановите контейнер `app` перед копированием:

```bash
docker compose stop app
tar czf signal-poster-backup-$(date +%F).tgz data/
docker compose start app
```

---

## Запуск тестов

```bash
npm install
npm test
```

Покрывает: стейт-машину повторов, тротлинг, CRUD получателей, смену режима расписания без перезапуска, интеграцию с мок-сервером signal-cli-rest-api.

---

## Не поддерживается в v1

- Несколько аккаунтов / мульти-тенант
- Разные тексты для разных получателей
- Входящие сообщения, авто-ответы, бот-команды
- Экспорт аудит-журнала
- OIDC / SSO / много пользователей
- Метрики (`/metrics` возвращает `501`)

`src/web/auth.js` — точка расширения для OIDC / многопользовательской аутентификации в будущем.
