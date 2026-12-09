// Продюсер для проверки из консоли: шлёт демо-сценарий (src/dev/scenario.ts).
// То же самое делает кнопка «Запустить» во вкладке «Симулятор».
import { connect } from 'amqplib';
import { assertTopology, EXCHANGE, toContent } from '../src/rabbit-topology';
import { DEMO_EXPECTED, demoScenario } from '../src/dev/scenario';

const RABBIT_URL = process.env.RABBIT_URL ?? 'amqp://guest:guest@localhost:5672';

async function main() {
  const connection = await connect(RABBIT_URL);
  const channel = await connection.createConfirmChannel();
  await assertTopology(channel);

  const events = demoScenario();
  for (const { type, payload } of events) {
    channel.publish(EXCHANGE, type, toContent(payload), { persistent: true, contentType: 'application/json' });
  }
  await channel.waitForConfirms();
  console.log(`Отправлено событий: ${events.length}`);
  console.log(`Ожидаемо: ${DEMO_EXPECTED}`);
  await connection.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
