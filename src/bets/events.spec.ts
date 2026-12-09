import { BadMessageError, parseSettled } from './events';

const valid = {
  betId: ' b1 ',
  playerId: ' bob ',
  currency: 'eur',
  stake: 10,
  winAmount: 25.5,
  settledAt: '2026-01-02T10:00:00+03:00',
};

describe('parseSettled', () => {
  it('обрезает пробелы в id и приводит валюту к верхнему регистру', () => {
    expect(parseSettled(valid)).toEqual({
      betId: 'b1',
      playerId: 'bob',
      currency: 'EUR',
      stake: 10,
      winAmount: 25.5,
      settledAt: new Date('2026-01-02T07:00:00Z'),
    });
  });

  it.each([
    ['нет playerId', { playerId: undefined }],
    ['сумма строкой', { stake: '10' }],
    ['отрицательный выигрыш', { winAmount: -1 }],
    ['сумма больше 1e12', { stake: 1e300 }],
    ['betId длиннее 255 символов', { betId: 'x'.repeat(256) }],
    ['время без часового пояса', { settledAt: '2026-01-02T10:00:00' }],
    ['мусор, который new Date() принял бы', { settledAt: '1' }],
    ['дата раньше 2000 года', { settledAt: '1999-12-31T00:00:00Z' }],
  ])('отбрасывает в DLQ: %s', (_, patch) => {
    expect(() => parseSettled({ ...valid, ...patch })).toThrow(BadMessageError);
  });
});
