import { Controller, Get, Query } from '@nestjs/common';
import { parseBetsFilter, parsePage } from './bets-filter';
import { BetsService } from './bets.service';

@Controller('bets')
export class BetsController {
  constructor(private readonly bets: BetsService) {}

  @Get()
  list(@Query() query: Record<string, unknown>) {
    return this.bets.list(parseBetsFilter(query), parsePage(query));
  }
}
