import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { JobsService } from '../jobs/jobs.service';
import { toPublicUser, UsersService } from '../users/users.service';
import { WalletService } from '../wallet/wallet.service';
import { GrantCreditsDto, SetRoleDto } from './dto/admin.dto';

@Roles('ADMIN')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly users: UsersService,
    private readonly jobs: JobsService,
    private readonly wallet: WalletService
  ) {}

  @Get('users')
  async listUsers() {
    const users = await this.users.list();
    return Promise.all(users.map(async (u) => ({ ...toPublicUser(u), credits: await this.wallet.getBalance(u.id) })));
  }

  @Get('jobs')
  listJobs() {
    return this.jobs.findAllForAdmin();
  }

  @Post('users/:id/grants')
  async grant(@Param('id') id: string, @Body() dto: GrantCreditsDto, @CurrentUser() admin: AuthUser) {
    if (!(await this.users.findById(id))) throw new NotFoundException('User not found');
    await this.wallet.grant(id, dto.amount, 'ADMIN', { note: dto.note ?? `Granted by ${admin.email}` });
    return this.wallet.getBalance(id);
  }

  @Patch('users/:id/role')
  async setRole(@Param('id') id: string, @Body() dto: SetRoleDto, @CurrentUser() admin: AuthUser) {
    if (id === admin.id) throw new BadRequestException('You cannot change your own role.');
    return toPublicUser(await this.users.setRole(id, dto.role));
  }
}
