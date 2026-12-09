import { BadMessageError } from './events';

export type Rates = Record<string, number>;

// очки пишутся в integer-колонку
const MAX_POINTS = 2_147_483_647;
// запас на погрешность float: 100 * 0.29 в JS = 28.999999999999996
const EPSILON = 1e-9;

// "USD:1,EUR:1.1" -> { USD: 1, EUR: 1.1 }
export function parseRates(raw: string): Rates {
  const rates: Rates = {};
  for (const pair of raw.split(',')) {
    const [currency, rate] = pair.split(':').map((s) => s.trim());
    if (!currency || !rate || !(Number(rate) > 0)) {
      throw new Error(`Кривой курс в CURRENCY_RATES: "${pair}"`);
    }
    rates[currency.toUpperCase()] = Number(rate);
  }
  return rates;
}

// currency уже в верхнем регистре (см. parseSettled)
export function calcPoints(winAmount: number, currency: string, rates: Rates): number {
  const rate = rates[currency];
  if (rate === undefined) {
    throw new BadMessageError(`Нет курса для валюты ${currency}`);
  }
  const points = Math.floor(winAmount * rate + EPSILON);
  if (points > MAX_POINTS) {
    throw new BadMessageError(`Слишком большой выигрыш: ${winAmount} ${currency}`);
  }
  return points;
}
