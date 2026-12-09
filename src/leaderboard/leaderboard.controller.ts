import { BadRequestException, Controller, Get, Headers, Query } from '@nestjs/common';
import { parsePeriod } from '../bets/bets-filter';
import { LeaderboardService } from './leaderboard.service';

@Controller('leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboard: LeaderboardService) {}

  // from / to — необязательный период по settledAt
  @Get()
  async get(@Query() query: Record<string, unknown>, @Headers('x-player-id') header?: string) {
    const period = parsePeriod(query);
    const playerId = header ? decodeHeader(header) : undefined;
    const [top, me] = await Promise.all([
      this.leaderboard.getTop(period),
      playerId ? this.leaderboard.getPlayer(playerId, period) : null,
    ]);
    return { top, me };
  }
}

// В заголовке можно передать только latin1, поэтому кириллицу шлют через encodeURIComponent.
// Пробелы обрезаем, как и у playerId в событиях.
function decodeHeader(value: string): string {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // не закодирован — берём как есть
  }
  if (decoded.includes('\0')) throw new BadRequestException('X-Player-Id: недопустимый символ');
  return decoded.trim();
}
