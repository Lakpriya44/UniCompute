import { Body, Controller, ForbiddenException, Get, HttpCode, Post } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { getConfig } from '../config/config';
import { CREDIT_PACKAGES } from './credit-packages';
import { DemoTopupDto } from './dto/demo-topup.dto';
import { CreditBalance, GrantView, WalletService } from './wallet.service';

@Controller('wallet')
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  /** Balance + grant history (the frontend derives its ledger from grants + jobs). */
  @Get()
  async get(@CurrentUser() user: AuthUser): Promise<{ credits: CreditBalance; grants: GrantView[] }> {
    const [credits, grants] = await Promise.all([this.wallet.getBalance(user.id), this.wallet.listGrants(user.id)]);
    return { credits, grants };
  }

  @Get('packages')
  packages() {
    const { currency } = getConfig();
    return CREDIT_PACKAGES.map((p) => ({ ...p, currency }));
  }

  /** Free credits for development only. Disabled unless ENABLE_DEMO_TOPUP=true. */
  @Post('demo-topup')
  @HttpCode(201)
  async demoTopup(@CurrentUser() user: AuthUser, @Body() dto: DemoTopupDto) {
    if (!getConfig().enableDemoTopup) throw new ForbiddenException('Demo top-ups are disabled. Purchase credits instead.');
    await this.wallet.grant(user.id, dto.amount, 'DEMO', { note: 'Demo top-up' });
    return this.get(user);
  }
}
