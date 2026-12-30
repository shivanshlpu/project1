import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Req,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { LocationsService } from './locations.service';
import { CreateLocationDto } from './dto/locations.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { Roles } from '../../common/roles.decorator';

@Controller('locations')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LocationsController {
  constructor(private readonly locationsService: LocationsService) {}

  @Get()
  async getAllLocations(@Req() req: any, @Query() query: any) {
    const user = req.user || null;
    return this.locationsService.getAllLocations(user, query);
  }

  @Get('recent')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async getRecentUnreadLocations() {
    return this.locationsService.getRecentUnreadLocations();
  }

  @Get('batch-summary')
  async getBatchSummary(@Req() req: any) {
    const user = req.user || null;
    return this.locationsService.getBatchSummary(user);
  }

  @Post()
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'MR')
  @HttpCode(HttpStatus.CREATED)
  async createLocation(@Body() dto: CreateLocationDto, @Req() req: any) {
    const user = req.user || null;
    return this.locationsService.createLocation(dto, user);
  }

  @Put(':id')
  @Patch(':id')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'MR')
  @HttpCode(HttpStatus.OK)
  async updateLocation(@Param('id') id: string, @Body() dto: Partial<CreateLocationDto>, @Req() req: any) {
    const user = req.user || null;
    return this.locationsService.updateLocation(id, dto, user);
  }

  @Delete(':id')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  @HttpCode(HttpStatus.OK)
  async deleteLocation(@Param('id') id: string) {
    return this.locationsService.deleteLocation(id);
  }

  @Post(':id/acknowledge')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  @HttpCode(HttpStatus.OK)
  async acknowledgeLocation(@Param('id') id: string) {
    return this.locationsService.acknowledgeLocation(id);
  }

  @Post('acknowledge-all')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  @HttpCode(HttpStatus.OK)
  async acknowledgeAllLocations() {
    return this.locationsService.acknowledgeAllLocations();
  }
}


