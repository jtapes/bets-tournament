import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DbService } from '../db.service';
import { BetsFilter, buildWhere, Page } from './bets-filter';
import { BetRollback, BetSettled } from './events';
import { calcPoints, parseRates, Rates } from './points';

@Injectable()
export class BetsService {
  readonly rates: Rates;

  constructor(
    private readonly db: DbService,
    config: ConfigService,
  ) {
    this.rates = parseRates(config.getOrThrow<string>('CURRENCY_RATES'));
  }

  async settle(bet: BetSettled): Promise<void> {
    const points = calcPoints(bet.winAmount, bet.currency, this.rates);

    // Ставка уже есть: дубль — ничего не делаем. Заглушка от ранней отмены —
    // дописываем данные, чтобы их было видно, но статус остаётся rolled_back и очки не идут.
    await this.db.pool.query(
      `INSERT INTO bets (bet_id, player_id, currency, stake, win_amount, rate, points, status, settled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'settled', $8)
       ON CONFLICT (bet_id) DO UPDATE
       SET player_id = EXCLUDED.player_id, currency = EXCLUDED.currency, stake = EXCLUDED.stake,
           win_amount = EXCLUDED.win_amount, rate = EXCLUDED.rate, points = EXCLUDED.points,
           settled_at = EXCLUDED.settled_at
       WHERE bets.player_id IS NULL`,
      [bet.betId, bet.playerId, bet.currency, bet.stake, bet.winAmount, this.rates[bet.currency], points, bet.settledAt],
    );
  }

  async rollback(event: BetRollback): Promise<void> {
    // Ставки ещё нет — оставляем запись-заглушку, чтобы поздний settled её не засчитал
    await this.db.pool.query(
      `INSERT INTO bets (bet_id, status, rolled_back_at) VALUES ($1, 'rolled_back', now())
       ON CONFLICT (bet_id) DO UPDATE
       SET status = 'rolled_back', rolled_back_at = COALESCE(bets.rolled_back_at, now())`,
      [event.betId],
    );
  }

  // ::float8 — чтобы pg отдал числа, а не строки
  async list(filter: BetsFilter, page: Page) {
    const { where, params } = buildWhere(filter);
    const n = params.length;

    const [items, summary] = await Promise.all([
      this.db.pool.query(
        `SELECT bet_id AS "betId", player_id AS "playerId", currency,
                stake::float8 AS stake, win_amount::float8 AS "winAmount", rate::float8 AS rate,
                points, status, settled_at AS "settledAt", rolled_back_at AS "rolledBackAt",
                created_at AS "receivedAt"
         FROM bets ${where}
         ORDER BY ${page.orderBy}
         LIMIT $${n + 1} OFFSET $${n + 2}`,
        [...params, page.limit, page.offset],
      ),
      this.db.pool.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status = 'rolled_back')::int AS "rolledBack",
                count(DISTINCT player_id) FILTER (WHERE status = 'settled')::int AS players,
                COALESCE(SUM(points) FILTER (WHERE status = 'settled'), 0)::float8 AS points,
                COALESCE(SUM(stake * rate) FILTER (WHERE status = 'settled'), 0)::float8 AS "stakeUsd",
                COALESCE(SUM(win_amount * rate) FILTER (WHERE status = 'settled'), 0)::float8 AS "winUsd"
         FROM bets ${where}`,
        params,
      ),
    ]);

    return { items: items.rows, summary: summary.rows[0], limit: page.limit, offset: page.offset };
  }
}
