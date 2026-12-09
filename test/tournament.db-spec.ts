import { readFileSync } from 'fs';
import { join } from 'path';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { parsePage } from '../src/bets/bets-filter';
import { BetsService } from '../src/bets/bets.service';
import { DbService } from '../src/db.service';
import { LeaderboardService } from '../src/leaderboard/leaderboard.service';

// Нужен Postgres из docker compose. Тест создаёт свою схему и данные стенда не трогает.
const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://tournament:tournament@localhost:5432/tournament';
const SCHEMA = `test_${process.pid}`;
const ALL_TIME = {};

let admin: Pool;
let pool: Pool;
let bets: BetsService;
let leaderboard: LeaderboardService;

const settled = (betId: string, playerId: string, winAmount: number) => ({
  betId,
  playerId,
  currency: 'USD',
  stake: 1,
  winAmount,
  settledAt: new Date('2026-01-01T00:00:00Z'),
});
const pointsOf = async (playerId: string) => (await leaderboard.getPlayer(playerId, ALL_TIME))?.points ?? null;

beforeAll(async () => {
  admin = new Pool({ connectionString: DATABASE_URL });
  await admin.query(`CREATE SCHEMA ${SCHEMA}`);
  pool = new Pool({ connectionString: DATABASE_URL, options: `-c search_path=${SCHEMA}` });
  await pool.query(readFileSync(join(__dirname, '..', 'db', 'init.sql'), 'utf8'));

  const db = { pool } as DbService;
  const config = { getOrThrow: () => 'USD:1' } as unknown as ConfigService;
  bets = new BetsService(db, config);
  leaderboard = new LeaderboardService(db);
});

afterEach(() => pool.query('TRUNCATE bets'));

afterAll(async () => {
  await pool.end();
  await admin.query(`DROP SCHEMA ${SCHEMA} CASCADE`);
  await admin.end();
});

it('дубль settled засчитывается один раз', async () => {
  await bets.settle(settled('b1', 'bob', 10));
  await bets.settle(settled('b1', 'bob', 10));

  expect(await pointsOf('bob')).toBe(10);
});

it('rollback снимает очки только своей ставки', async () => {
  await bets.settle(settled('b1', 'bob', 10));
  await bets.settle(settled('b2', 'bob', 5));
  await bets.rollback({ betId: 'b1' });

  expect(await pointsOf('bob')).toBe(5);
});

it('settled после rollback не засчитывается, но данные ставки сохраняются', async () => {
  await bets.rollback({ betId: 'b1' });
  await bets.settle(settled('b1', 'bob', 10));

  expect(await pointsOf('bob')).toBeNull();
  const { items } = await bets.list({ betId: 'b1' }, parsePage({}));
  expect(items).toMatchObject([{ betId: 'b1', playerId: 'bob', winAmount: 10, status: 'rolled_back' }]);
});

it('равные очки делят место, следующее место идёт с пропуском', async () => {
  await bets.settle(settled('b1', 'carol', 30));
  await bets.settle(settled('b2', 'zoe', 20));
  await bets.settle(settled('b3', 'bob', 20));
  await bets.settle(settled('b4', 'eve', 5));

  expect(await leaderboard.getTop(ALL_TIME)).toEqual([
    { position: 1, playerId: 'carol', points: 30 },
    { position: 2, playerId: 'bob', points: 20 },
    { position: 2, playerId: 'zoe', points: 20 },
    { position: 4, playerId: 'eve', points: 5 },
  ]);
  expect(await leaderboard.getPlayer('eve', ALL_TIME)).toEqual({ position: 4, playerId: 'eve', points: 5 });
});
