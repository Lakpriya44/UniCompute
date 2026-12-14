import { Body, Controller, Get, Patch } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { PublicUser, toPublicUser, UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<PublicUser> {
    return toPublicUser(await this.users.findById(user.id));
  }

  @Patch('me')
  async updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto): Promise<PublicUser> {
    const data = {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.institution !== undefined ? { institution: dto.institution.trim() } : {}),
    };
    return toPublicUser(await this.users.updateProfile(user.id, data));
  }
}
