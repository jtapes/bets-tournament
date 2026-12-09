import { Channel } from 'amqplib';

// Exchange и очереди объявляет и сервис, и консольный продюсер:
// если продюсер запустить раньше сервиса, события всё равно не потеряются.
export const EXCHANGE = 'bets';
export const QUEUE = 'tournament.bets';
export const DEAD_QUEUE = 'tournament.bets.dead';
const DEAD_EXCHANGE = 'bets.dead';

export async function assertTopology(channel: Channel) {
  await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
  await channel.assertExchange(DEAD_EXCHANGE, 'fanout', { durable: true });
  await channel.assertQueue(DEAD_QUEUE, { durable: true });
  await channel.bindQueue(DEAD_QUEUE, DEAD_EXCHANGE, '');
  await channel.assertQueue(QUEUE, { durable: true, deadLetterExchange: DEAD_EXCHANGE });
  await channel.bindQueue(QUEUE, EXCHANGE, 'bet.*');
}

// Строку отправляем как есть — так можно проверить, что битый JSON уйдёт в DLQ
export function toContent(payload: unknown): Buffer {
  return Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload));
}
