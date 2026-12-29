import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { UsersService } from './users.service';
import {
  CreateUserDto,
  UpdateUserDto,
  AssignManagerDto,
  AssignTerritoryDto,
  UserFilterDto,
  ReportDeviceHealthDto,
} from './dto/users.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { Roles } from '../../common/roles.decorator';
import { CurrentUser } from '../../common/current-user.decorator';

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async getUsers(@Query() filter: UserFilterDto) {
    return this.usersService.getUsers(filter);
  }

  @Post()
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async createUser(
    @Body() dto: CreateUserDto,
    @CurrentUser() currentUser: any,
  ) {
    return this.usersService.createUser(dto, currentUser);
  }

  @Post('device-health')
  async reportDeviceHealth(
    @Body() dto: ReportDeviceHealthDto,
    @CurrentUser() currentUser: any,
  ) {
    return this.usersService.reportDeviceHealth(currentUser.id, dto);
  }

  @Get(':id')
  async getUserById(@Param('id') id: string, @CurrentUser() user: any) {
    const isPrivileged = user?.role && ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(user.role);
    if (!isPrivileged && user?.id !== id) {
      throw new ForbiddenException('Access denied: You can only view your own user profile.');
    }
    return this.usersService.getUserById(id);
  }

  @Patch(':id')
  @Put(':id')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async updateUser(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() currentUser: any,
  ) {
    return this.usersService.updateUser(id, dto, currentUser);
  }

  @Delete(':id')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async deleteUser(@Param('id') id: string, @CurrentUser() currentUser: any) {
    return this.usersService.deleteUser(id, currentUser);
  }

  @Patch(':id/deactivate')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async deactivateUser(@Param('id') id: string, @CurrentUser() currentUser: any) {
    return this.usersService.deactivateUser(id, currentUser);
  }

  @Patch(':id/assign-manager')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async assignManager(
    @Param('id') id: string,
    @Body() dto: AssignManagerDto,
    @CurrentUser() currentUser: any,
  ) {
    return this.usersService.assignManager(id, dto, currentUser);
  }

  @Patch(':id/assign-territory')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async assignTerritory(
    @Param('id') id: string,
    @Body() dto: AssignTerritoryDto,
    @CurrentUser() currentUser: any,
  ) {
    return this.usersService.assignTerritory(id, dto, currentUser);
  }

  @Patch(':id/reset-device')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async resetDevice(
    @Param('id') id: string,
    @CurrentUser() currentUser: any,
  ) {
    return this.usersService.resetDeviceBinding(id, currentUser);
  }
}
