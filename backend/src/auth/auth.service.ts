import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService, PublicUser, toPublicUser } from '../users/users.service';
import { WalletService } from '../wallet/wallet.service';
import { getConfig } from '../config/config';
import { DUMMY_HASH, hashPassword, sha256, verifyPassword } from './password';
import { LoginDto, RegisterDto } from './dto/auth.dto';

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: PublicUser;
}

const normalizeEmail = (e: string) => e.trim().toLowerCase();

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly wallet: WalletService,
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponse> {
    const cfg = getConfig();
    const email = normalizeEmail(dto.email);
    const passwordHash = await hashPassword(dto.password);
    let user: any;
    try {
      user = await this.users.create({
        email,
        passwordHash,
        name: dto.name.trim(),
        institution: dto.institution.trim(),
        // UNICOM-98: self-registration never grants ADMIN. Admins are created with
        // `npm run create-admin` or promoted via PATCH /admin/users/:id/role.
        role: 'RESEARCHER',
      });
    } catch (err: any) {
      if (err?.code === 'P2002') throw new ConflictException('An account with this email already exists.');
      throw err;
    }
    await this.wallet.grant(user.id, cfg.starterCredits, 'STARTER', { note: 'Welcome grant' });
    return this.issueTokens(user);
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const user = await this.users.findByEmail(normalizeEmail(dto.email));
    const ok = await verifyPassword(dto.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new UnauthorizedException('Invalid email or password.');
    return this.issueTokens(user);
  }

  /** Refresh tokens are single-use: each refresh rotates the token. */
  async refresh(refreshToken: string): Promise<AuthResponse> {
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(refreshToken) } });
    if (!row) throw new UnauthorizedException('Invalid refresh token.');
    await this.prisma.refreshToken.deleteMany({ where: { id: row.id } });
    if (new Date(row.expiresAt).getTime() < Date.now()) throw new UnauthorizedException('Refresh token expired.');
    const user = await this.users.findById(row.userId);
    if (!user) throw new UnauthorizedException('Account no longer exists.');
    return this.issueTokens(user);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.prisma.refreshToken.deleteMany({ where: { tokenHash: sha256(refreshToken) } });
  }

  private async issueTokens(user: any): Promise<AuthResponse> {
    const cfg = getConfig();
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, role: user.role, email: user.email },
      { secret: cfg.jwtSecret, expiresIn: cfg.accessTtlSeconds }
    );
    const refreshToken = randomBytes(32).toString('base64url');
    await this.prisma.refreshToken.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } });
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + cfg.refreshTtlDays * 86_400_000),
      },
    });
    return { accessToken, refreshToken, tokenType: 'Bearer', expiresIn: cfg.accessTtlSeconds, user: toPublicUser(user) };
  }
}
