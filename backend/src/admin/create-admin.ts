import { randomBytes } from 'crypto';
import { hashPassword } from '../auth/password';
import { getConfig } from '../config/config';
import { UsersService } from '../users/users.service';
import { WalletService } from '../wallet/wallet.service';

export interface CreateAdminInput {
  email: string;
  name?: string;
  institution?: string;
  /** Used only when a new account is created. Generated when omitted. */
  password?: string;
}

export interface CreateAdminResult {
  action: 'created' | 'promoted' | 'unchanged';
  userId: string;
  email: string;
  /** Set only when a new account was created with a generated password. */
  generatedPassword?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_ADMIN_PASSWORD_LENGTH = 12;

/**
 * UNICOM-98: the only way to create the first ADMIN. Self-registration always
 * creates RESEARCHER; later admins are promoted with PATCH /admin/users/:id/role.
 *
 * - Existing account: promoted to ADMIN, password unchanged.
 * - New account: created as ADMIN with starter credits, like a normal sign-up.
 */
export async function createOrPromoteAdmin(
  users: UsersService,
  wallet: WalletService,
  input: CreateAdminInput
): Promise<CreateAdminResult> {
  const email = input.email?.trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email) || email.length > 254) throw new Error('A valid --email is required.');

  const existing = await users.findByEmail(email);
  if (existing) {
    if (existing.role === 'ADMIN') return { action: 'unchanged', userId: existing.id, email };
    await users.setRole(existing.id, 'ADMIN');
    return { action: 'promoted', userId: existing.id, email };
  }

  const name = input.name?.trim();
  const institution = input.institution?.trim();
  if (!name) throw new Error('--name is required when creating a new account.');
  if (!institution) throw new Error('--institution is required when creating a new account.');
  if (input.password !== undefined && input.password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(`The admin password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`);
  }
  const generatedPassword = input.password === undefined ? randomBytes(18).toString('base64url') : undefined;
  const passwordHash = await hashPassword(input.password ?? generatedPassword);

  const user = await users.create({ email, passwordHash, name, institution, role: 'ADMIN' });
  await wallet.grant(user.id, getConfig().starterCredits, 'STARTER', { note: 'Welcome grant' });
  return { action: 'created', userId: user.id, email, generatedPassword };
}
