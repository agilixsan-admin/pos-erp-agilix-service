import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsNormalizedEmail } from '../../../common/validators/password-policy';

export class CreateOutletDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  code?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsNormalizedEmail({ optional: true })
  @MaxLength(255)
  email?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateOutletDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  code?: string;

  /** `null` or empty string clears the address. */
  @IsOptional()
  @IsString()
  address?: string | null;

  /** `null` or empty string clears the phone. */
  @IsOptional()
  @IsString()
  phone?: string | null;

  /** `null` or empty string clears the email. */
  @IsOptional()
  @IsNormalizedEmail({ optional: true })
  @MaxLength(255)
  email?: string | null;

  @IsOptional()
  @IsString()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: string;
}
