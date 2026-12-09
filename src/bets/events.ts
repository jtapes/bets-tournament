// Ставка раньше 2000 года — почти наверняка ошибка продюсера (0 или пустая дата)
const MIN_YEAR = 2000;
// Длинные строки Postgres не кладёт в индексы bets_pkey и bets_player_idx (ошибка 54000)
const MAX_TEXT_LENGTH = 255;
// Больше любой реальной ставки. Без границы сводка SUM(stake * rate)::float8 переполняется
const MAX_AMOUNT = 1e12;
// Дата или дата со временем и часовым поясом. Время без пояса JS читает в поясе сервера,
// а new Date() без проверки формата принимает и мусор: "1" превращается в 2001 год
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

// Ошибка в самом сообщении: повторять обработку бессмысленно
export class BadMessageError extends Error {}

export interface BetSettled {
  betId: string;
  playerId: string;
  currency: string;
  stake: number;
  winAmount: number;
  settledAt: Date;
}

export interface BetRollback {
  betId: string;
}

// null, если строка не ISO-дата
export function parseIsoDate(value: string): Date | null {
  if (!ISO_DATE.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function str(body: any, field: string): string {
  const value = body?.[field];
  // \0 Postgres в text не принимает
  if (typeof value !== 'string' || value.trim() === '' || value.includes('\0')) {
    throw new BadMessageError(`Поле ${field} должно быть непустой строкой`);
  }
  // пробелы по краям обрезаем, иначе " bob" и "bob" будут разными игроками
  const trimmed = value.trim();
  if (trimmed.length > MAX_TEXT_LENGTH) {
    throw new BadMessageError(`Поле ${field} длиннее ${MAX_TEXT_LENGTH} символов`);
  }
  return trimmed;
}

function amount(body: any, field: string): number {
  const value = body?.[field];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_AMOUNT) {
    throw new BadMessageError(`Поле ${field} должно быть числом от 0 до ${MAX_AMOUNT}`);
  }
  return value;
}

export function parseSettled(body: any): BetSettled {
  const settledAt = parseIsoDate(str(body, 'settledAt'));
  if (!settledAt || settledAt.getUTCFullYear() < MIN_YEAR) {
    throw new BadMessageError(`settledAt должен быть ISO-датой с часовым поясом не раньше ${MIN_YEAR} года`);
  }
  return {
    betId: str(body, 'betId'),
    playerId: str(body, 'playerId'),
    currency: str(body, 'currency').toUpperCase(),
    stake: amount(body, 'stake'),
    winAmount: amount(body, 'winAmount'),
    settledAt,
  };
}

export function parseRollback(body: any): BetRollback {
  return { betId: str(body, 'betId') };
}
