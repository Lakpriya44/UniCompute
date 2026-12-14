import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from './common/decorators';
import { getConfig } from './config/config';
import { PrismaService } from './prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @SkipThrottle()
  @Get()
  health() {
    return {
      status: 'ok',
      database: this.prisma.isPostgresActive ? 'postgres' : 'memory',
      scheduler: getConfig().schedulerMode,
    };
  }
}
