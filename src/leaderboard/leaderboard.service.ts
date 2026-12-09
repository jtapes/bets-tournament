import { Injectable } from '@nestjs/common';
import { DbService } from '../db.service';
import { BetsFilter, buildWhere } from '../bets/bets-filter';

export interface LeaderboardRow {
  position: number;
  playerId: string;
  points: number;
}

export type Period = Pick<BetsFilter, 'from' | 'to'>;

const TOP_SIZE = 100;

@Injectable()
export class LeaderboardService {
  constructor(private readonly db: DbService) {}

  async getTop(period: Period): Promise<LeaderboardRow[]> {
    const { sql, params } = ranked(period);
    const { rows } = await this.db.pool.query(
      `SELECT * FROM (${sql}) r ORDER BY position, "playerId" LIMIT $${params.length + 1}`,
      [...params, TOP_SIZE],
    );
    return rows;
  }

  async getPlayer(playerId: string, period: Period): Promise<LeaderboardRow | null> {
    const { sql, params } = ranked(period);
    const { rows } = await this.db.pool.query(
      `SELECT * FROM (${sql}) r WHERE "playerId" = $${params.length + 1}`,
      [...params, playerId],
    );
    return rows[0] ?? null;
  }
}

// Очки считаем прямо из засчитанных ставок. RANK(): равные очки — одна позиция.
// SUM даёт bigint, pg отдал бы его строкой, поэтому ::float8
function ranked(period: Period) {
  const { where, params } = buildWhere({ status: 'settled', ...period });
  const sql = `
    WITH scores AS (
      SELECT player_id, SUM(points)::float8 AS points
      FROM bets ${where}
      GROUP BY player_id
    )
    SELECT RANK() OVER (ORDER BY points DESC)::int AS position,
           player_id AS "playerId",
           points
    FROM scores`;
  return { sql, params };
}
