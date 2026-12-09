import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Channel, ChannelModel, ConfirmChannel, connect } from 'amqplib';
import { assertTopology, DEAD_QUEUE, EXCHANGE, QUEUE, toContent } from './rabbit-topology';

export interface OutgoingEvent {
  type: string;
  payload: unknown;
}

@Injectable()
export class RabbitService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitService.name);
  private connection!: ChannelModel;
  private publisher!: ConfirmChannel;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit() {
    this.connection = await connect(this.config.getOrThrow<string>('RABBIT_URL'));
    // Переподключение не пишу: упали — контейнер перезапустится (restart в compose)
    this.connection.on('close', () => this.die('Соединение с RabbitMQ закрыто'));
    this.connection.on('error', (err: Error) => this.die(`Ошибка соединения с RabbitMQ: ${err.message}`));

    this.publisher = this.watch(await this.connection.createConfirmChannel());
    await assertTopology(this.publisher);
  }

  async onModuleDestroy() {
    this.connection.removeAllListeners();
    await this.connection.close();
  }

  async createChannel(): Promise<Channel> {
    return this.watch(await this.connection.createChannel());
  }

  async publish(events: OutgoingEvent[]) {
    for (const { type, payload } of events) {
      this.publisher.publish(EXCHANGE, type, toContent(payload), { persistent: true, contentType: 'application/json' });
    }
    await this.publisher.waitForConfirms();
  }

  async queueSizes() {
    const [main, dead] = await Promise.all([this.publisher.checkQueue(QUEUE), this.publisher.checkQueue(DEAD_QUEUE)]);
    return { queue: main.messageCount, dead: dead.messageCount };
  }

  async purgeQueues() {
    await this.publisher.purgeQueue(QUEUE);
    await this.publisher.purgeQueue(DEAD_QUEUE);
  }

  // Без слушателя 'error' amqplib роняет процесс молча, без лога
  private watch<T extends Channel>(channel: T): T {
    channel.on('error', (err: Error) => this.die(`Ошибка канала RabbitMQ: ${err.message}`));
    return channel;
  }

  private die(reason: string): never {
    this.logger.error(reason);
    process.exit(1);
  }
}
