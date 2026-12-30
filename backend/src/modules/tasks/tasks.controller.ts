import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  Headers,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import { TasksService } from './tasks.service';
import {
  CreateTaskDto,
  VerifyLocationDto,
  UpdateTaskDto,
  SkipOrderDto,
  SubmitOrderDto,
} from './dto/tasks.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { Roles } from '../../common/roles.decorator';
import { CurrentUser } from '../../common/current-user.decorator';

@Controller('tasks')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post()
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async createTask(@Body() dto: CreateTaskDto, @CurrentUser() user: any) {
    return this.tasksService.createTask(dto, user.id);
  }

  @Get('my')
  async getMyTasks(
    @CurrentUser() user: any,
    @Query('userId') queryUserId?: string,
    @Headers('x-user-id') headerUserId?: string,
    @Query('date') date?: string,
  ) {
    
    const isPrivileged = user?.role && ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(user.role);
    const userId = isPrivileged
      ? (queryUserId || headerUserId || user?.id)
      : user?.id;
    if (!userId) {
      throw new UnauthorizedException('User authentication required.');
    }
    return this.tasksService.getMyTasks(userId, date);
  }

  @Get('recent-completions')
  async getRecentCompletions(
    @CurrentUser() user: any,
    @Query('limit') limit?: string,
  ) {
    const lim = parseInt(limit || '10', 10);
    return this.tasksService.getRecentCompletions(lim, user);
  }

  @Get(':id')
  async getTaskById(@Param('id') id: string, @CurrentUser() user: any) {
    return this.tasksService.getTaskById(id, user);
  }

  @Post(':id/start')
  @Patch(':id/start')
  async startTask(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() dto: VerifyLocationDto,
  ) {
    const userId = user?.id;
    if (!userId) throw new UnauthorizedException('User authentication required.');
    return this.tasksService.startTask(id, userId, dto);
  }

  @Post(':id/skip-order')
  async skipOrder(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() dto: SkipOrderDto,
  ) {
    const userId = user?.id;
    if (!userId) throw new UnauthorizedException('User authentication required.');
    return this.tasksService.skipOrder(id, userId, dto);
  }

  @Post(':id/submit-order')
  async submitOrder(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() dto: SubmitOrderDto,
  ) {
    const userId = user?.id;
    if (!userId) throw new UnauthorizedException('User authentication required.');
    return this.tasksService.submitPendingOrder(id, userId, dto);
  }

  @Post(':id/complete')
  @Patch(':id/complete')
  async completeTask(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() dto: VerifyLocationDto,
  ) {
    const userId = user?.id;
    if (!userId) throw new UnauthorizedException('User authentication required.');
    return this.tasksService.completeTask(id, userId, dto);
  }

  @Patch(':id')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async updateTask(@Param('id') id: string, @Body() dto: UpdateTaskDto) {
    return this.tasksService.updateTask(id, dto);
  }

  @Post(':id/update')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async updateTaskPost(@Param('id') id: string, @Body() dto: UpdateTaskDto) {
    return this.tasksService.updateTask(id, dto);
  }

  @Post(':id/unsuspend')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async unsuspendTask(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() body?: { newDate?: string },
  ) {
    return this.tasksService.unsuspendTask(id, user.id, body?.newDate);
  }

  @Get()
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'MR')
  async getAdminTasks(
    @Query('mr_id') mrId?: string,
    @Query('status') status?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('includeSuspendedAt') includeSuspendedAt?: string,
    @CurrentUser() user?: any,
  ) {
    const effectiveMrId = user?.role === 'MR' ? user.id : mrId;
    const isMr = user?.role === 'MR';
    return this.tasksService.getAdminTasks(
      { mr_id: effectiveMrId, status, startDate, endDate },
      {
        excludeStaleSuspended: isMr,
        includeSuspendedAt: includeSuspendedAt === 'true' || includeSuspendedAt === '1',
      },
    );
  }

  @Delete(':id')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async deleteTask(@Param('id') id: string) {
    return this.tasksService.deleteTask(id);
  }

  @Post(':id/delete')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async deleteTaskPost(@Param('id') id: string) {
    return this.tasksService.deleteTask(id);
  }

  @Delete()
  @Roles('SUPER_ADMIN')
  async clearAllTasks(@Query('location') location?: string) {
    if (location) {
      return this.tasksService.deleteTasksByLocation(location);
    }
    return this.tasksService.clearAllTasks();
  }

  @Post('clear-all')
  @Roles('SUPER_ADMIN')
  async clearAllTasksPost() {
    return this.tasksService.clearAllTasks();
  }

  @Post('purge-suspended')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async purgeSuspendedTasks() {
    return this.tasksService.purgeSuspendedTasks();
  }
}
