import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @Matches(/\S/, { message: 'Name cannot be blank' })
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/\S/, { message: 'Institution cannot be blank' })
  @MaxLength(160)
  institution?: string;
}
