import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DbService } from './db.service';
import { RabbitService } from './rabbit.service';
import { BetsService } from './bets/bets.service';
import { BetsConsumer } from './bets/bets.consumer';
import { BetsController } from './bets/bets.controller';
import { LeaderboardService } from './leaderboard/leaderboard.service';
import { LeaderboardController } from './leaderboard/leaderboard.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
  controllers: [LeaderboardController, BetsController],
  providers: [DbService, RabbitService, BetsService, BetsConsumer, LeaderboardService],
})
export class AppModule {}
