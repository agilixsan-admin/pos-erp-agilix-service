import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, ValidateIf } from 'class-validator';

/**
 * Password policy for any password a user CHOOSES (invitation setup,
 * change/reset password, user create/update). Must stay identical to the
 * web app (src/domain/utils/validators.ts) and the Console app.
 *
 * - 8–128 characters
 * - at least one letter (A–Z / a–z)
 * - at least one digit
 * - at least one symbol (any character that is not a letter or digit)
 *
 * NOT applied to login (existing passwords must keep working), the
 * tenant.created webhook (random owner password) or dev seeds.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_POLICY_REGEX =
  /^(?=.*[A-Za-z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,128}$/;
export const PASSWORD_POLICY_MESSAGE =
  'Password minimal 8 karakter dan harus mengandung huruf, angka, dan simbol';

export const EMAIL_INVALID_MESSAGE = 'Format email tidak valid';

export function isValidPassword(value: unknown): boolean {
  return typeof value === 'string' && PASSWORD_POLICY_REGEX.test(value);
}

/** class-validator decorator applying the password policy. */
export function IsPasswordPolicy(): PropertyDecorator {
  return applyDecorators(
    IsString({ message: PASSWORD_POLICY_MESSAGE }),
    Matches(PASSWORD_POLICY_REGEX, { message: PASSWORD_POLICY_MESSAGE }),
  );
}

const normalizeEmail = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/**
 * Trims + lowercases the email and validates its format.
 * With `optional: true`, null/undefined/empty string skip validation.
 */
export function IsNormalizedEmail(
  opts: { optional?: boolean } = {},
): PropertyDecorator {
  const decorators = [
    Transform(normalizeEmail),
    IsEmail({}, { message: EMAIL_INVALID_MESSAGE }),
  ];
  if (opts.optional) {
    decorators.unshift(
      ValidateIf(
        (_o: unknown, v: unknown) => v !== undefined && v !== null && v !== '',
      ),
    );
  }
  return applyDecorators(...decorators);
}
