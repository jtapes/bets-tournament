import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConsumeMessage } from 'amqplib';
import { DEAD_QUEUE, QUEUE } from '../rabbit-topology';
import { RabbitService } from '../rabbit.service';
import { BetsService } from './bets.service';
import { BadMessageError, parseRollback, parseSettled } from './events';

const PREFETCH = 10;

@Injectable()
export class BetsConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(BetsConsumer.name);

  constructor(
    private readonly bets: BetsService,
    private readonly rabbit: RabbitService,
  ) {}

  async onApplicationBootstrap() {
    const channel = await this.rabbit.createChannel();
    await channel.prefetch(PREFETCH);

    await channel.consume(QUEUE, async (msg) => {
      // null приходит, если брокер отменил подписку (например, удалили очередь)
      if (!msg) {
        this.logger.error('RabbitMQ отменил подписку');
        process.exit(1);
      }
      try {
        await this.handle(msg);
        // ack только после записи в базу, иначе при падении событие потеряется
        channel.ack(msg);
      } catch (err) {
        const message = (err as Error).message;
        if (isBadMessage(err)) {
          this.logger.warn(`Сообщение отброшено в ${DEAD_QUEUE}: ${message}`);
          channel.nack(msg, false, false);
        } else {
          // база недоступна или что-то временное — вернём в очередь
          this.logger.error(`Ошибка обработки: ${message}`);
          channel.nack(msg, false, true);
        }
      }
    });
    this.logger.log(`Слушаю очередь ${QUEUE}`);
  }

  private async handle(msg: ConsumeMessage) {
    let body: unknown;
    try {
      body = JSON.parse(msg.content.toString());
    } catch {
      throw new BadMessageError('Не JSON');
    }

    switch (msg.fields.routingKey) {
      case 'bet.settled':
        return this.bets.settle(parseSettled(body));
      case 'bet.rollback':
        return this.bets.rollback(parseRollback(body));
      default:
        throw new BadMessageError(`Неизвестное событие ${msg.fields.routingKey}`);
    }
  }
}

// Ошибки Postgres класса 22 (переполнение, кривая дата и т.п.) повторять бесполезно
function isBadMessage(err: unknown): boolean {
  return err instanceof BadMessageError || String((err as { code?: string })?.code).startsWith('22');
}
