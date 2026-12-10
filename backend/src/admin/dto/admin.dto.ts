import { IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class GrantCreditsDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100000)
  amount: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

export class SetRoleDto {
  @IsIn(['RESEARCHER', 'ADMIN'])
  role: 'RESEARCHER' | 'ADMIN';
}
