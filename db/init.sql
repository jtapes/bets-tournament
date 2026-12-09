-- Одна строка = одна ставка. bet_id первичный ключ: дубль события упирается
-- в конфликт и второй ставки не создаёт.
CREATE TABLE bets (
  bet_id          text PRIMARY KEY,
  player_id       text,             -- null, если rollback пришёл раньше settled
  currency        text,
  stake           numeric,
  win_amount      numeric,
  rate            numeric,          -- курс к USD на момент расчёта
  points          integer NOT NULL DEFAULT 0,
  status          text NOT NULL CHECK (status IN ('settled', 'rolled_back')),
  settled_at      timestamptz,
  rolled_back_at  timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX bets_player_idx ON bets (player_id);
CREATE INDEX bets_settled_at_idx ON bets (settled_at);
