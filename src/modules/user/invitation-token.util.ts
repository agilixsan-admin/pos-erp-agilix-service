import * as crypto from 'crypto';

/**
 * Hash an invitation token with SHA-256 (hex). Must stay in sync with
 * AuthService.hashToken, which verifies tokens on /auth/set-password.
 */
export function hashInvitationToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Generate a new plain invitation token (32 random bytes, hex) and its hash.
 * Only the hash may be persisted; the plain token goes into the setup URL.
 */
export function generateInvitationToken(): {
  plainToken: string;
  tokenHash: string;
} {
  const plainToken = crypto.randomBytes(32).toString('hex');
  return { plainToken, tokenHash: hashInvitationToken(plainToken) };
}

/**
 * Build the password setup URL consumed by the web frontend.
 */
export function buildSetPasswordUrl(
  frontendUrl: string,
  plainToken: string,
): string {
  return `${frontendUrl.replace(/\/+$/, '')}/auth/set-password?token=${plainToken}`;
}
