# Турнир на ставках

Сервис считает очки игроков по событиям ставок из RabbitMQ и отдаёт лидерборд. NestJS, PostgreSQL, RabbitMQ.

Демо: https://bets-tournament.onrender.com (бесплатный тариф Render: после простоя первый запрос идёт до минуты).

```bash
curl -H "X-Player-Id: bob" https://bets-tournament.onrender.com/leaderboard
```

## Где что по заданию

| пункт | где |
|---|---|
| Очки по `bet.settled`: 1 очко за 1 USD, курсы из конфига | `src/bets/points.ts`, `src/bets/bets.service.ts` |
| Отмена по `bet.rollback` | `src/bets/bets.service.ts` |
| Чтение очереди, ack/nack, DLQ | `src/bets/bets.consumer.ts`, `src/rabbit-topology.ts` |
| Схема события и её проверка | `src/bets/events.ts` |
| Продюсер | `scripts/produce.ts` (`npm run produce`) |
| Лидерборд: топ-100 и место из `X-Player-Id` | `src/leaderboard/` |

Спорные места (что считать выигрышем, дробные очки, отмена раньше расчёта) разобраны в [DECISIONS.md](DECISIONS.md).

## Запуск

```bash
docker compose up -d --build
```

Приложение откроется на http://localhost:3000, админка RabbitMQ на http://localhost:15672 (guest/guest).

Демо-сценарий из консоли:

```bash
npm install
npm run produce
```

В сценарии (`src/dev/scenario.ts`) дубль, отмена до и после расчёта, проигрыш, неизвестная валюта и битый JSON.
На пустой базе получится carol 29, bob 11, zoe 11, alice 10, eve 0; dave и frank в топ не попадут, в DLQ уйдут 2 сообщения.
ID ставок фиксированные, поэтому повторный запуск лидерборд не меняет.

## API

### `GET /leaderboard`

Заголовок `X-Player-Id` необязательный. Id с не-латинскими символами передавайте через `encodeURIComponent`.
Параметры `from` и `to` (ISO-даты, по `settledAt`) тоже необязательные, без них считается всё время.

```bash
curl -H "X-Player-Id: bob" http://localhost:3000/leaderboard
```

```json
{
  "top": [
    { "position": 1, "playerId": "carol", "points": 29 },
    { "position": 2, "playerId": "bob", "points": 11 },
    { "position": 2, "playerId": "zoe", "points": 11 }
  ],
  "me": { "position": 2, "playerId": "bob", "points": 11 }
}
```

`me` равен `null`, если заголовка нет или у игрока нет засчитанных ставок за период.

### `GET /bets`

Список ставок. Все параметры необязательные, на кривое значение ответ 400.

| параметр | что делает |
|---|---|
| `betId` | поиск по части id без учёта регистра |
| `playerId` | точное совпадение |
| `currency` | одна или несколько через запятую: `EUR,RUB` |
| `status` | `settled` или `rolled_back` |
| `result` | `win` (`winAmount > 0`) или `loss` |
| `stakeMin`, `stakeMax` | ставка в USD |
| `winMin`, `winMax` | выигрыш в USD |
| `from`, `to` | `settledAt`, ISO-дата |
| `sort` | `received` (по умолчанию), `settledAt`, `points`, `winAmount`, `stake` |
| `order` | `desc` (по умолчанию) или `asc` |
| `limit`, `offset` | страница, `limit` от 1 до 200, по умолчанию 50 |

```bash
curl "http://localhost:3000/bets?currency=EUR,RUB&result=win&sort=points"
```

В ответе `items` (ставки с курсом и очками), `summary` (сводка по всей выборке) и `limit`/`offset`.

### Остальное

- `GET /meta`: курсы и включён ли симулятор.
- `POST /dev/events` (массив `{ type, payload }`, до 1000 штук), `POST /dev/scenario`, `GET /dev/queues`, `POST /dev/reset`:
  ручки симулятора. Работают только с `DEV_TOOLS=true`, иначе 404. POST принимают только `Content-Type: application/json`.

## События

Exchange `bets` (topic), тип события задаёт routing key.

| routing key | тело |
|---|---|
| `bet.settled` | `{ betId, playerId, currency, stake, winAmount, settledAt }` |
| `bet.rollback` | `{ betId }` |

`settledAt` — ISO-дата с часовым поясом, например `2026-12-01T10:00:00Z`. Сообщения, которые не прошли проверку,
уходят в очередь `tournament.bets.dead`.

## Страница

http://localhost:3000, три вкладки:

- **Лидерборд.** Топ-100 за всё время или за период. Поле «Я» — это `X-Player-Id`: показывает своё место и подсвечивает строку.
  Клик по игроку открывает его ставки.
- **Ставки.** Все ставки из обработанных событий с фильтрами, сортировкой и сводкой. Фильтры попадают в адресную строку.
- **Симулятор.** Продюсер в браузере: демо-сценарий, своё событие (в том числе кривое, чтобы проверить DLQ),
  пачка случайных ставок, счётчики очередей, сброс.

## Конфиг

| переменная | пример |
|---|---|
| `DATABASE_URL` | `postgres://tournament:tournament@localhost:5432/tournament` |
| `RABBIT_URL` | `amqp://guest:guest@localhost:5672` |
| `CURRENCY_RATES` | `USD:1,EUR:1.1,RUB:0.011`, число — цена 1 единицы валюты в долларах |
| `DEV_TOOLS` | `true` включает симулятор |
| `PORT` | `3000` |

Запуск приложения без докера (база и брокер всё равно из compose):

```bash
docker compose up -d postgres rabbitmq
cp .env.example .env
npm install
npm run build && npm start
```

Схема лежит в `db/init.sql`, Postgres из compose применяет её при первом старте. После изменения схемы базу нужно пересоздать: `docker compose down -v`.

## Тесты

```bash
npm test          # подсчёт очков и разбор событий
npm run test:db   # дубли, отмены и места на настоящем Postgres
```

`test:db` нужен Postgres из compose (`docker compose up -d postgres`). Тест создаёт отдельную схему и данные стенда не трогает.

## Деплой

Демо крутится на Render (Docker из этого репозитория), Postgres на Neon, RabbitMQ на CloudAMQP.
Нужны те же переменные из «Конфига». Схему на новой базе применить один раз: `psql "$DATABASE_URL" -f db/init.sql`.
