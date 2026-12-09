import { OutgoingEvent } from '../rabbit.service';

// Набор событий, на котором видны все крайние случаи.
// ID фиксированные — повторный запуск лидерборд не меняет.
export const DEMO_EXPECTED = 'carol 29, bob 11, zoe 11, alice 10, eve 0; dave и frank в топе нет';

const HOUR_MS = 60 * 60 * 1000;

export function demoScenario(now = Date.now()): OutgoingEvent[] {
  const ago = (hours: number) => new Date(now - hours * HOUR_MS).toISOString();
  const settled = (betId: string, playerId: string, currency: string, stake: number, winAmount: number, hoursAgo: number) => ({
    type: 'bet.settled',
    payload: { betId, playerId, currency, stake, winAmount, settledAt: ago(hoursAgo) },
  });
  const rollback = (betId: string) => ({ type: 'bet.rollback', payload: { betId } });

  return [
    settled('b1', 'alice', 'USD', 5, 10, 2), //         +10
    settled('b1', 'alice', 'USD', 5, 10, 2), //         дубль, игнор
    settled('b2', 'bob', 'EUR', 10, 10, 26), //         10 EUR = 11 USD, +11
    settled('b3', 'alice', 'EUR', 10, 0, 72), //        проигрыш, +0
    settled('b4', 'carol', 'USD', 20, 50, 5), //        +50...
    rollback('b4'), //                                  ...и отмена
    settled('b5', 'carol', 'RUB', 1000, 2700, 144), //  29.7 USD, +29
    rollback('b6'), //                                  отмена раньше расчёта
    settled('b6', 'dave', 'USD', 10, 100, 1), //        уже отменена, игнор
    settled('b7', 'eve', 'USD', 10, 0, 48), //          проигрыш, eve с 0 очков
    settled('b8', 'frank', 'JPY', 100, 500, 1), //      нет курса, уйдёт в DLQ
    settled('b9', 'bob', 'USD', 1, 0.99, 3), //         меньше доллара, +0
    settled('b10', 'zoe', 'USD', 5, 11, 4), //          +11, делит место с bob
    { type: 'bet.settled', payload: 'это не json' }, // битое сообщение, в DLQ
  ];
}
