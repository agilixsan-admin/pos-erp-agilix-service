import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import {
  IsNormalizedEmail,
  IsPasswordPolicy,
} from '../../../common/validators/password-policy';

export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsNormalizedEmail()
  @IsNotEmpty()
  email!: string;

  @IsPasswordPolicy()
  @IsOptional()
  password?: string;

  @IsBoolean()
  @IsOptional()
  @Transform(({ value }: { value: unknown }): boolean | undefined =>
    value === 'true' || value === true
      ? true
      : value === 'false' || value === false
        ? false
        : undefined,
  )
  isSuperAdmin?: boolean;

  @IsUUID()
  @IsOptional()
  roleId?: string;

  @IsUUID()
  @IsOptional()
  outletId?: string;

  @IsArray()
  @IsOptional()
  @IsUUID('4', { each: true })
  outletIds?: string[];

  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: string;
}

export class UpdateUserDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsPasswordPolicy()
  @IsOptional()
  password?: string;

  @IsBoolean()
  @IsOptional()
  @Transform(({ value }: { value: unknown }): boolean | undefined =>
    value === 'true' || value === true
      ? true
      : value === 'false' || value === false
        ? false
        : undefined,
  )
  isSuperAdmin?: boolean;

  @IsUUID()
  @IsOptional()
  roleId?: string;

  @IsUUID()
  @IsOptional()
  outletId?: string;

  @IsArray()
  @IsOptional()
  @IsUUID('4', { each: true })
  outletIds?: string[];

  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: string;
}

export class QueryUserDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsString()
  @IsOptional()
  search?: string;

  @IsUUID()
  @IsOptional()
  outletId?: string;

  @IsUUID()
  @IsOptional()
  roleId?: string;

  @IsBoolean()
  @IsOptional()
  @Transform(({ value }: { value: unknown }): boolean | undefined =>
    value === 'true' || value === true
      ? true
      : value === 'false' || value === false
        ? false
        : undefined,
  )
  isSuperAdmin?: boolean;

  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: string;
}
