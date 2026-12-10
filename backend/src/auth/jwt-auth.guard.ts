import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AuthUser, IS_PUBLIC_KEY } from '../common/decorators';
import { getConfig } from '../config/config';
import { UsersService } from '../users/users.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly users: UsersService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const [scheme, token] = String(req.headers['authorization'] ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException('Missing bearer token.');

    let payload: { sub: string };
    try {
      payload = await this.jwt.verifyAsync(token, { secret: getConfig().jwtSecret });
    } catch {
      throw new UnauthorizedException('Invalid or expired token.');
    }
    const user = await this.users.findById(payload.sub);
    if (!user) throw new UnauthorizedException('Account no longer exists.');
    const authUser: AuthUser = { id: user.id, email: user.email, name: user.name, institution: user.institution, role: user.role };
    req.user = authUser;
    return true;
  }
}
