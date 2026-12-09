import { calcPoints } from './points';

const rates = { USD: 1, EUR: 1.1, XXX: 0.29 };

describe('calcPoints', () => {
  it('переводит в USD и отбрасывает дробную часть', () => {
    expect(calcPoints(10, 'EUR', rates)).toBe(11);
    expect(calcPoints(27.27, 'EUR', rates)).toBe(29); // 29.997 USD
  });

  it('не теряет очко на погрешности float', () => {
    // 100 * 0.29 в JS = 28.999999999999996
    expect(calcPoints(100, 'XXX', rates)).toBe(29);
  });

  it('падает на неизвестной валюте', () => {
    expect(() => calcPoints(10, 'JPY', rates)).toThrow();
  });
});
