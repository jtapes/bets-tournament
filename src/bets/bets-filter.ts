import { BadRequestException } from '@nestjs/common';
import { parseIsoDate } from './events';

// Фильтры для списка ставок и лидерборда. Суммы — в USD, даты — по settledAt.
export interface BetsFilter {
  betId?: string;
  playerId?: string;
  currencies?: string[];
  status?: string;
  result?: string;
  stakeMin?: number;
  stakeMax?: number;
  winMin?: number;
  winMax?: number;
  from?: Date;
  to?: Date;
}

export interface Page {
  orderBy: string;
  limit: number;
  offset: number;
}

type Query = Record<string, unknown>;

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

// Ключ сортировки -> выражение SQL. В запрос попадает только то, что есть здесь.
const SORT_COLUMNS: Record<string, string> = {
  received: 'created_at',
  settledAt: 'settled_at',
  stake: 'stake * rate',
  winAmount: 'win_amount * rate',
  points: "CASE WHEN status = 'settled' THEN points ELSE 0 END", // отменённые идут как 0
};

function text(query: Query, name: string): string | undefined {
  const value = query[name];
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${name}: ожидается одно значение`);
  }
  // \0 Postgres в text не принимает, ответил бы 500
  if (value.includes('\0')) throw new BadRequestException(`${name}: недопустимый символ`);
  return value.trim() || undefined;
}

function num(query: Query, name: string): number | undefined {
  const value = text(query, name);
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new BadRequestException(`${name}: ожидается число`);
  return n;
}

function date(query: Query, name: string): Date | undefined {
  const value = text(query, name);
  if (value === undefined) return undefined;
  const d = parseIsoDate(value);
  if (!d) throw new BadRequestException(`${name}: ожидается ISO-дата с часовым поясом`);
  return d;
}

function oneOf(query: Query, name: string, allowed: string[]): string | undefined {
  const value = text(query, name);
  if (value !== undefined && !allowed.includes(value)) {
    throw new BadRequestException(`${name}: одно из ${allowed.join(', ')}`);
  }
  return value;
}

export function parsePeriod(query: Query): Pick<BetsFilter, 'from' | 'to'> {
  return { from: date(query, 'from'), to: date(query, 'to') };
}

export function parseBetsFilter(query: Query): BetsFilter {
  return {
    betId: text(query, 'betId'),
    playerId: text(query, 'playerId'),
    // currency=EUR,USD
    currencies: text(query, 'currency')
      ?.toUpperCase()
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean),
    status: oneOf(query, 'status', ['settled', 'rolled_back']),
    result: oneOf(query, 'result', ['win', 'loss']),
    stakeMin: num(query, 'stakeMin'),
    stakeMax: num(query, 'stakeMax'),
    winMin: num(query, 'winMin'),
    winMax: num(query, 'winMax'),
    ...parsePeriod(query),
  };
}

export function parsePage(query: Query): Page {
  const sort = oneOf(query, 'sort', Object.keys(SORT_COLUMNS)) ?? 'received';
  const order = oneOf(query, 'order', ['asc', 'desc']) ?? 'desc';
  const limit = num(query, 'limit') ?? DEFAULT_LIMIT;
  const offset = num(query, 'offset') ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new BadRequestException(`limit: целое от 1 до ${MAX_LIMIT}`);
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new BadRequestException('offset: целое от 0');
  }
  return { orderBy: `${SORT_COLUMNS[sort]} ${order.toUpperCase()} NULLS LAST, bet_id`, limit, offset };
}

// Собирает WHERE. Значения уходят только параметрами $1, $2..., в текст SQL не попадают.
export function buildWhere(filter: BetsFilter): { where: string; params: unknown[] } {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const add = (condition: string, value: unknown) => {
    params.push(value);
    conditions.push(condition.replace('$?', `$${params.length}`));
  };

  if (filter.betId) add('strpos(lower(bet_id), lower($?)) > 0', filter.betId);
  if (filter.playerId) add('player_id = $?', filter.playerId);
  if (filter.currencies?.length) add('currency = ANY($?)', filter.currencies);
  if (filter.status) add('status = $?', filter.status);
  if (filter.result === 'win') conditions.push('win_amount > 0');
  if (filter.result === 'loss') conditions.push('win_amount = 0');
  if (filter.stakeMin !== undefined) add('stake * rate >= $?', filter.stakeMin);
  if (filter.stakeMax !== undefined) add('stake * rate <= $?', filter.stakeMax);
  if (filter.winMin !== undefined) add('win_amount * rate >= $?', filter.winMin);
  if (filter.winMax !== undefined) add('win_amount * rate <= $?', filter.winMax);
  if (filter.from) add('settled_at >= $?', filter.from);
  if (filter.to) add('settled_at <= $?', filter.to);

  return { where: conditions.length ? 'WHERE ' + conditions.join(' AND ') : '', params };
}
