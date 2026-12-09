import 'reflect-metadata';
import { join } from 'path';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

// симулятор шлёт пачки событий, стандартных 100 КБ не хватает
const BODY_LIMIT = '1mb';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableShutdownHooks();
  app.useBodyParser('json', { limit: BODY_LIMIT });
  app.useStaticAssets(join(__dirname, '..', '..', 'public'));
  await app.listen(process.env.PORT ?? 3000);
}

bootstrap();
