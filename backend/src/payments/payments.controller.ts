import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Post, RawBodyRequest, Req } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Request } from 'express';
import { AuthUser, CurrentUser, Public } from '../common/decorators';
import { CapturePayPalDto, CreatePaymentDto } from './dto/payments.dto';
import { PaymentsService } from './payments.service';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.payments.list(user.id);
  }

  /** Returns { checkoutUrl }: redirect the browser there. */
  @Post('stripe/checkout')
  stripeCheckout(@CurrentUser() user: AuthUser, @Body() dto: CreatePaymentDto) {
    return this.payments.createStripeCheckout(user.id, dto.credits);
  }

  /** Returns { approvalUrl }: redirect the browser there, then call /paypal/capture on return. */
  @Post('paypal/order')
  paypalOrder(@CurrentUser() user: AuthUser, @Body() dto: CreatePaymentDto) {
    return this.payments.createPayPalOrder(user.id, dto.credits);
  }

  @Post('paypal/capture')
  @HttpCode(200)
  paypalCapture(@CurrentUser() user: AuthUser, @Body() dto: CapturePayPalDto) {
    return this.payments.capturePayPalOrder(user.id, dto.orderId);
  }

  // ---- webhooks: called by Stripe / PayPal, authenticated by their signatures (not JWT) ----

  @Public()
  @SkipThrottle()
  @Post('stripe/webhook')
  @HttpCode(200)
  stripeWebhook(@Req() req: RawBodyRequest<Request>, @Headers('stripe-signature') signature?: string) {
    if (!req.rawBody) throw new BadRequestException('Raw body unavailable.');
    return this.payments.handleStripeWebhook(req.rawBody, signature);
  }

  @Public()
  @SkipThrottle()
  @Post('paypal/webhook')
  @HttpCode(200)
  paypalWebhook(@Req() req: Request, @Body() event: any) {
    return this.payments.handlePayPalWebhook(req.headers, event);
  }
}
