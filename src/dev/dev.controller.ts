import { BadRequestException, Body, Controller, Get, Headers, NotFoundException, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DbService } from '../db.service';
import { OutgoingEvent, RabbitService } from '../rabbit.service';
import { demoScenario } from './scenario';

// столько примерно влезает в лимит тела запроса (BODY_LIMIT в main.ts)
const MAX_EVENTS = 1000;
const EVENT_TYPES = ['bet.settled', 'bet.rollback'];

// Симулятор для проверки руками. Без DEV_TOOLS=true все ручки отвечают 404.
@Controller('dev')
export class DevController {
  constructor(
    private readonly rabbit: RabbitService,
    private readonly db: DbService,
    private readonly config: ConfigService,
  ) {}

  // payload не проверяем: симулятор нарочно умеет слать кривые события, их отсеет консьюмер
  @Post('events')
  async send(@Body() events: OutgoingEvent[], @Headers('content-type') contentType?: string) {
    this.checkPost(contentType);
    if (!Array.isArray(events) || events.length === 0 || events.length > MAX_EVENTS) {
      throw new BadRequestException(`Нужен массив от 1 до ${MAX_EVENTS} событий`);
    }
    if (events.some((e) => !EVENT_TYPES.includes(e?.type) || e.payload === undefined)) {
      throw new BadRequestException(`Каждое событие: { type: ${EVENT_TYPES.join(' | ')}, payload }`);
    }
    await this.rabbit.publish(events);
    return { sent: events.length };
  }

  @Post('scenario')
  async scenario(@Headers('content-type') contentType?: string) {
    this.checkPost(contentType);
    const events = demoScenario();
    await this.rabbit.publish(events);
    return { sent: events.length };
  }

  @Get('queues')
  queues() {
    this.checkEnabled();
    return this.rabbit.queueSizes();
  }

  // Удаляет все ставки и чистит обе очереди
  @Post('reset')
  async reset(@Headers('content-type') contentType?: string) {
    this.checkPost(contentType);
    await this.rabbit.purgeQueues();
    await this.db.pool.query('TRUNCATE bets');
    return { ok: true };
  }

  private checkEnabled() {
    if (this.config.get('DEV_TOOLS') !== 'true') throw new NotFoundException();
  }

  // POST без JSON браузер отправит с любого чужого сайта (CSRF). С application/json
  // он сначала спросит разрешения (preflight), а CORS здесь не включён.
  private checkPost(contentType?: string) {
    this.checkEnabled();
    if (!contentType?.startsWith('application/json')) {
      throw new BadRequestException('Нужен Content-Type: application/json');
    }
  }
}
