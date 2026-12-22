import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ChangePasswordDto,
  LoginDto,
  SetPasswordDto,
} from '../../modules/auth/dto/auth.dto';
import { CreateUserDto, UpdateUserDto } from '../../modules/user/dto/user.dto';
import { CreateSupplierDto } from '../../modules/supplier/dto/supplier.dto';
import {
  EMAIL_INVALID_MESSAGE,
  PASSWORD_POLICY_MESSAGE,
  isValidPassword,
} from './password-policy';

const VALID = 'Abcd123!';

async function errorsFor<T extends object>(
  cls: new () => T,
  plain: Record<string, unknown>,
) {
  const instance = plainToInstance(cls, plain);
  const errors = await validate(instance);
  return { instance, errors };
}

function messages(errors: Awaited<ReturnType<typeof validate>>): string[] {
  return errors.flatMap((e) => Object.values(e.constraints ?? {}));
}

describe('password policy', () => {
  it.each([
    ['abcdefgh', false],
    ['12345678', false],
    ['abcd1234', false],
    ['abc!@#$%', false],
    ['1234!@#$', false],
    ['Abc12!x', false], // 7 chars
    ['Abcd123!', true],
    ['a1!aaaaa', true],
    ['a1 aaaaa', true], // space counts as symbol
    [`a1!${'x'.repeat(125)}`, true], // 128 chars
    [`a1!${'x'.repeat(126)}`, false], // 129 chars
  ])('%s -> %s', (pw, expected) => {
    expect(isValidPassword(pw)).toBe(expected);
  });

  it('rejects non-strings', () => {
    expect(isValidPassword(undefined)).toBe(false);
    expect(isValidPassword(12345678)).toBe(false);
  });
});

describe('DTO validation', () => {
  describe('SetPasswordDto', () => {
    it('accepts a strong password', async () => {
      const { errors } = await errorsFor(SetPasswordDto, {
        token: 't',
        password: VALID,
      });
      expect(errors).toHaveLength(0);
    });

    it.each(['abcdefgh', '12345678', 'abcd1234', 'Ab1!'])(
      'rejects %s with the policy message',
      async (password) => {
        const { errors } = await errorsFor(SetPasswordDto, {
          token: 't',
          password,
        });
        expect(messages(errors)).toContain(PASSWORD_POLICY_MESSAGE);
      },
    );
  });

  describe('ChangePasswordDto', () => {
    it('accepts a strong password', async () => {
      const { errors } = await errorsFor(ChangePasswordDto, {
        newPassword: VALID,
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects a weak password', async () => {
      const { errors } = await errorsFor(ChangePasswordDto, {
        newPassword: 'abcd1234',
      });
      expect(messages(errors)).toContain(PASSWORD_POLICY_MESSAGE);
    });
  });

  describe('LoginDto', () => {
    it('does not apply the password policy (legacy passwords still log in)', async () => {
      const { errors } = await errorsFor(LoginDto, {
        email: 'kasir@test.com',
        password: 'kasir123',
      });
      expect(errors).toHaveLength(0);
    });

    it('normalizes and validates the email', async () => {
      const { instance, errors } = await errorsFor(LoginDto, {
        email: '  Kasir@Test.COM ',
        password: 'x',
      });
      expect(errors).toHaveLength(0);
      expect(instance.email).toBe('kasir@test.com');

      const bad = await errorsFor(LoginDto, { email: 'abc', password: 'x' });
      expect(messages(bad.errors)).toContain(EMAIL_INVALID_MESSAGE);
    });
  });

  describe('CreateUserDto', () => {
    it('accepts a valid user without password (invitation flow)', async () => {
      const { instance, errors } = await errorsFor(CreateUserDto, {
        name: 'Budi',
        email: ' Budi@Saji.ID ',
      });
      expect(errors).toHaveLength(0);
      expect(instance.email).toBe('budi@saji.id');
    });

    it('accepts a strong password', async () => {
      const { errors } = await errorsFor(CreateUserDto, {
        name: 'Budi',
        email: 'budi@saji.id',
        password: VALID,
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects a weak password', async () => {
      const { errors } = await errorsFor(CreateUserDto, {
        name: 'Budi',
        email: 'budi@saji.id',
        password: 'password',
      });
      expect(messages(errors)).toContain(PASSWORD_POLICY_MESSAGE);
    });

    it.each(['abc', 'budi@saji', 'budi @saji.id', 'budi@saji.c'])(
      'rejects invalid email %s',
      async (email) => {
        const { errors } = await errorsFor(CreateUserDto, {
          name: 'Budi',
          email,
        });
        expect(messages(errors)).toContain(EMAIL_INVALID_MESSAGE);
      },
    );
  });

  describe('UpdateUserDto', () => {
    it('rejects a weak password', async () => {
      const { errors } = await errorsFor(UpdateUserDto, {
        password: '12345678',
      });
      expect(messages(errors)).toContain(PASSWORD_POLICY_MESSAGE);
    });

    it('allows omitting the password', async () => {
      const { errors } = await errorsFor(UpdateUserDto, { name: 'Budi' });
      expect(errors).toHaveLength(0);
    });
  });

  describe('CreateSupplierDto (optional email)', () => {
    it('allows empty email', async () => {
      const { errors } = await errorsFor(CreateSupplierDto, {
        name: 'PT A',
        email: '',
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects an invalid email', async () => {
      const { errors } = await errorsFor(CreateSupplierDto, {
        name: 'PT A',
        email: 'not-an-email',
      });
      expect(messages(errors)).toContain(EMAIL_INVALID_MESSAGE);
    });
  });
});
