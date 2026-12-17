import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { TerritoriesService } from './territories.service';
import {
  CreateZoneDto,
  CreateRegionDto,
  CreateAreaDto,
  AssignAreaManagerDto,
  AssignAreaMrDto,
  CreateRouteBatchDto,
  UpdateRouteBatchDto,
} from './territories.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { Roles } from '../../common/roles.decorator';
import { CurrentUser } from '../../common/current-user.decorator';

@Controller('territories')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TerritoriesController {
  constructor(private readonly territoriesService: TerritoriesService) {}

  @Get('zones')
  async getZones() {
    return this.territoriesService.getZones();
  }

  @Post('zones')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async createZone(@Body() dto: CreateZoneDto) {
    return this.territoriesService.createZone(dto);
  }

  @Get('regions')
  async getRegions(@Query('zone_id') zoneId?: string) {
    return this.territoriesService.getRegions(zoneId);
  }

  @Post('regions')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async createRegion(@Body() dto: CreateRegionDto) {
    return this.territoriesService.createRegion(dto);
  }

  @Get('areas')
  async getAreas(@Query('region_id') regionId?: string) {
    return this.territoriesService.getAreas(regionId);
  }

  @Post('areas')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async createArea(@Body() dto: CreateAreaDto) {
    return this.territoriesService.createArea(dto);
  }

  @Patch('areas/:id/assign-manager')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async assignManager(@Param('id') areaId: string, @Body() dto: AssignAreaManagerDto) {
    return this.territoriesService.assignAreaManager(areaId, dto);
  }

  @Patch('areas/:id/assign-mr')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async assignMr(@Param('id') areaId: string, @Body() dto: AssignAreaMrDto) {
    return this.territoriesService.assignAreaMr(areaId, dto);
  }

  
  
  

  @Get('route-batches')
  async getRouteBatches(
    @CurrentUser() user: any,
    @Query('hq_id') hqId?: string,
    @Query('mr_id') mrId?: string,
  ) {
    return this.territoriesService.getRouteBatches(user, hqId, mrId);
  }

  @Get('route-batches/with-locations')
  async getRouteBatchesWithLocations(
    @CurrentUser() user: any,
    @Query('hq_id') hqId?: string,
    @Query('mr_id') mrId?: string,
  ) {
    return this.territoriesService.getRouteBatchesWithLocations(user, hqId, mrId);
  }

  @Get('route-batches/suggest')
  async suggestRouteBatches(
    @CurrentUser() user: any,
    @Query('destination') destination: string,
    @Query('hq_id') hqId?: string,
    @Query('mr_id') mrId?: string,
  ) {
    return this.territoriesService.suggestRouteBatches(user, destination, hqId, mrId);
  }

  @Get('route-batches/pending-count')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async getPendingRouteBatchesCount() {
    return this.territoriesService.getPendingBatchesCount();
  }

  @Get('route-batches/:id')
  async getRouteBatchById(
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.territoriesService.getRouteBatchById(id, user);
  }

  @Post('route-batches')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'MR')
  async createRouteBatch(@CurrentUser() user: any, @Body() dto: CreateRouteBatchDto) {
    return this.territoriesService.createRouteBatch(dto, user);
  }

  @Post('route-batches/:id/approve')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async approveRouteBatch(@Param('id') id: string, @CurrentUser() user: any) {
    return this.territoriesService.approveRouteBatch(id, user);
  }

  @Post('route-batches/:id/reject')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async rejectRouteBatch(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() body?: { reason?: string },
  ) {
    return this.territoriesService.rejectRouteBatch(id, user, body?.reason);
  }

  @Post('route-batches/:id/assign-location')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'MR')
  async assignLocationToBatch(
    @Param('id') id: string,
    @Body() body: { location_id: string; action?: 'ASSIGN' | 'REMOVE' },
    @CurrentUser() user: any,
  ) {
    return this.territoriesService.assignLocationToBatch(id, body.location_id, body.action, user);
  }

  @Get('route-batches/settings/rate')
  async getStandardReimbursementRate() {
    return { success: true, rate: this.territoriesService.getStandardRate() };
  }

  @Patch('route-batches/settings/rate')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async updateStandardReimbursementRate(@Body() body: { rate: number }) {
    return this.territoriesService.updateStandardRate(body.rate);
  }

  @Patch('route-batches/:id')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async updateRouteBatch(
    @Param('id') id: string,
    @Body() dto: UpdateRouteBatchDto,
  ) {
    return this.territoriesService.updateRouteBatch(id, dto);
  }

  @Delete('route-batches/:id')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async deleteRouteBatch(@Param('id') id: string) {
    return this.territoriesService.deleteRouteBatch(id);
  }
}
