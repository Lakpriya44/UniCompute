import { IsIn, IsInt, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { CREDIT_PACKAGES } from '../../wallet/credit-packages';

export class CreatePaymentDto {
  @IsInt()
  @IsIn(CREDIT_PACKAGES.map((p) => p.credits), { message: 'Choose one of the available credit packages.' })
  credits: number;
}

export class CapturePayPalDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  orderId: string;
}
