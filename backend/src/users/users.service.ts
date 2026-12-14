import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Role } from '../common/decorators';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  institution: string;
  role: Role;
  createdAt: string;
}

export const toPublicUser = (u: any): PublicUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  institution: u.institution,
  role: u.role,
  createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : String(u.createdAt),
});

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<any | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  findByEmail(email: string): Promise<any | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  create(data: { email: string; passwordHash: string; name: string; institution: string; role: Role }) {
    return this.prisma.user.create({ data });
  }

  async updateProfile(id: string, data: { name?: string; institution?: string }) {
    return this.prisma.user.update({ where: { id }, data });
  }

  list(): Promise<any[]> {
    return this.prisma.user.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async setRole(id: string, role: Role) {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('User not found');
    return this.prisma.user.update({ where: { id }, data: { role } });
  }
}
