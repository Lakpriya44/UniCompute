import { IsIn, IsInt } from 'class-validator';
import { CREDIT_PACKAGES } from '../credit-packages';

export class DemoTopupDto {
  @IsInt()
  @IsIn(CREDIT_PACKAGES.map((p) => p.credits), { message: 'Choose one of the available credit amounts.' })
  amount: number;
}
