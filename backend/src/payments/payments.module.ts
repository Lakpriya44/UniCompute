import { Module } from '@nestjs/common';
import { WalletModule } from '../wallet/wallet.module';
import { PayPalClient } from './paypal.client';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [WalletModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, PayPalClient],
  exports: [PaymentsService],
})
export class PaymentsModule {}
