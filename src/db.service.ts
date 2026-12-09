import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';

@Injectable()
export class DbService implements OnModuleDestroy {
  readonly pool: Pool;
  private readonly logger = new Logger(DbService.name);

  constructor(config: ConfigService) {
    this.pool = new Pool({ connectionString: config.getOrThrow<string>('DATABASE_URL') });
    // Без слушателя обрыв простаивающего соединения (например, рестарт базы) роняет процесс
    this.pool.on('error', (err) => this.logger.warn(`Соединение с Postgres оборвалось: ${err.message}`));
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
