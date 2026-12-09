import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BetsService } from './bets/bets.service';
import { DEMO_EXPECTED } from './dev/scenario';

// Что нужно странице при загрузке: курсы, включён ли симулятор и чего ждать от демо-сценария
@Controller('meta')
export class MetaController {
  constructor(
    private readonly bets: BetsService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  get() {
    const devTools = this.config.get('DEV_TOOLS') === 'true';
    return {
      rates: this.bets.rates,
      devTools,
      demoExpected: devTools ? DEMO_EXPECTED : undefined,
    };
  }
}
