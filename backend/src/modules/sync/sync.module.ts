import {
  Injectable,
  Controller,
  Post,
  Get,
  Body,
  Query,
  UseGuards,
  Module,
} from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/current-user.decorator';
import { validateAndSanitizePhoto } from '../../common/file-upload.util';
import { IsArray, IsOptional } from 'class-validator';

export class SyncPushDto {
  @IsArray()
  @IsOptional()
  task_drafts?: any[];

  @IsArray()
  @IsOptional()
  visit_drafts?: any[];

  @IsArray()
  @IsOptional()
  dcr_drafts?: any[];

  @IsArray()
  @IsOptional()
  expense_drafts?: any[];
}

@Injectable()
export class SyncService {
  constructor(private readonly db: DatabaseService) {}

  async pushDrafts(userId: string, dto: SyncPushDto) {
    const user = this.db.users.find((u) => u.id === userId);
    const syncedIds: { [key: string]: string[] } = {
      visits: [],
      dcrs: [],
      expenses: [],
    };
    let mutated = false;

    if (dto.visit_drafts && dto.visit_drafts.length > 0) {
      for (const draft of dto.visit_drafts) {
        if (!draft || !draft.id || !draft.doctor_id) continue;
        const sanitizedSignature = draft.signature_file_key
          ? validateAndSanitizePhoto(String(draft.signature_file_key), 'signature_file_key')
          : undefined;
        const exists = this.db.doctorVisits.find((v) => v.id === draft.id);
        if (!exists) {
          this.db.doctorVisits.push({
            id: draft.id,
            doctor_id: draft.doctor_id,
            mr_id: userId,
            start_time: draft.start_time,
            end_time: draft.end_time,
            start_lat: draft.start_lat,
            start_lng: draft.start_lng,
            end_lat: draft.end_lat,
            end_lng: draft.end_lng,
            duration_seconds: Number(draft.duration_seconds) || 0,
            gps_accuracy_m: Number(draft.gps_accuracy_m) || 10,
            signature_file_key: sanitizedSignature,
            remarks: draft.remarks,
            created_at: draft.created_at || new Date().toISOString(),
          });
          mutated = true;
        }
        syncedIds.visits.push(draft.id);
      }
    }

    if (dto.dcr_drafts && dto.dcr_drafts.length > 0) {
      for (const draft of dto.dcr_drafts) {
        if (!draft || !draft.id || !draft.date) continue;
        const allowedStatus = draft.status === 'SUBMITTED' ? 'SUBMITTED' : 'DRAFT';
        let dcr = this.db.dcrList.find(
          (d) => d.id === draft.id || (d.mr_id === userId && d.date === draft.date),
        );
        if (!dcr) {
          dcr = {
            id: String(draft.id),
            mr_id: userId,
            date: String(draft.date),
            status: allowedStatus,
            ...(allowedStatus === 'SUBMITTED'
              ? { submitted_at: draft.submitted_at || new Date().toISOString() }
              : {}),
          };
          this.db.dcrList.push(dcr);
          mutated = true;
        } else if (dcr.status === 'DRAFT' && allowedStatus === 'SUBMITTED') {
          dcr.status = 'SUBMITTED';
          dcr.submitted_at = draft.submitted_at || new Date().toISOString();
          mutated = true;
        }

        if (Array.isArray(draft.items)) {
          for (const item of draft.items) {
            if (!item || !item.id || !item.visit_id) continue;
            const itemExists = this.db.dcrItems.find(
              (di) => di.id === item.id || (di.dcr_id === dcr!.id && di.visit_id === item.visit_id),
            );
            if (!itemExists) {
              this.db.dcrItems.push({
                id: String(item.id),
                dcr_id: dcr.id,
                visit_id: String(item.visit_id),
                doctor_name: String(item.doctor_name || 'Unknown Doctor'),
                products_discussed: Array.isArray(item.products_discussed) ? item.products_discussed.map(String) : [],
                samples: Number(item.samples) || 0,
                order_taken: Boolean(item.order_taken),
                remarks: item.remarks ? String(item.remarks) : undefined,
              });
              mutated = true;
            }
          }
        }
        syncedIds.dcrs.push(draft.id);
      }
    }

    if (dto.expense_drafts && dto.expense_drafts.length > 0) {
      for (const draft of dto.expense_drafts) {
        if (!draft || !draft.id) continue;
        const parsedAmount = typeof draft.amount === 'number' ? draft.amount : parseFloat(draft.amount);
        if (isNaN(parsedAmount) || parsedAmount < 0 || parsedAmount > 1000000) continue;
        const sanitizedReceipt = draft.receipt_file_key
          ? validateAndSanitizePhoto(String(draft.receipt_file_key), 'receipt_file_key')
          : undefined;
        const exists = this.db.expenses.find((e) => e.id === draft.id);
        if (!exists) {
          this.db.expenses.push({
            id: draft.id,
            mr_id: userId,
            category: draft.category || 'CONVEYANCE',
            amount: Math.round(parsedAmount * 100) / 100,
            receipt_file_key: sanitizedReceipt,
            hq_id: user?.hq_id,
            hq_code: user?.hq_code,
            status: 'PENDING',
            created_at: draft.created_at || new Date().toISOString(),
          });
          mutated = true;
        }
        syncedIds.expenses.push(draft.id);
      }
    }

    if (mutated) {
      this.db.persistToDisk();
    }

    return {
      message: 'Offline sync pushed successfully',
      synced_ids: syncedIds,
      server_timestamp: new Date().toISOString(),
    };
  }

  async pullData(userId: string, since?: string) {
    const user = this.db.users.find((u) => u.id === userId);
    const userRole = String(user?.role || '').toUpperCase();
    const isAdmin = userRole === 'SUPER_ADMIN' || userRole === 'ADMIN';
    const isManager = userRole === 'MANAGER';
    const userAreaId = user?.area_id;
    const teamIds = new Set<string>(Array.isArray((user as any)?.team_mr_ids) ? (user as any).team_mr_ids : []);

    let tasks = this.db.tasks.filter((t) => {
      if (t.deleted_at || t.status === 'CANCELLED') return false;
      if (isAdmin) return true;
      if (isManager) return t.assigned_mr_id === userId || teamIds.has(t.assigned_mr_id);
      return t.assigned_mr_id === userId;
    });
    if (since) {
      tasks = tasks.filter((t) => t.created_at >= since);
    }

    const sameHqAreaIds = new Set<string>();
    const sameHqUserIds = new Set<string>([userId]);
    if (userAreaId) sameHqAreaIds.add(userAreaId);
    if (isManager) {
      teamIds.forEach((id) => sameHqUserIds.add(id));
    }
    if (user?.hq_id || user?.hq_code) {
      const hqIdNorm = String(user.hq_id || '').trim().toUpperCase();
      const hqCodeNorm = String(user.hq_code || '').trim().toUpperCase();
      for (const peer of this.db.users) {
        const peerHqId = String(peer.hq_id || '').trim().toUpperCase();
        const peerHqCode = String(peer.hq_code || '').trim().toUpperCase();
        if ((hqIdNorm && peerHqId === hqIdNorm) || (hqCodeNorm && peerHqCode === hqCodeNorm)) {
          sameHqUserIds.add(peer.id);
          if (peer.area_id) sameHqAreaIds.add(peer.area_id);
        }
      }
    }

    let doctors = this.db.doctors.filter((d) => {
      if (d.deleted_at) return false;
      if (isAdmin) return true;
      if (d.assigned_mr_id === userId || d.created_by === userId) return true;
      if (d.area_id && sameHqAreaIds.has(d.area_id)) return true;
      if (d.assigned_mr_id && sameHqUserIds.has(d.assigned_mr_id)) return true;
      if (d.created_by && sameHqUserIds.has(d.created_by)) return true;
      return false;
    });
    if (since) {
      doctors = doctors.filter((d) => d.created_at >= since);
    }

    return {
      server_timestamp: new Date().toISOString(),
      tasks,
      doctors,
    };
  }
}

@Controller('sync')
@UseGuards(JwtAuthGuard)
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Post('push')
  async pushDrafts(@CurrentUser() user: any, @Body() dto: SyncPushDto) {
    return this.syncService.pushDrafts(user.id, dto);
  }

  @Get('pull')
  async pullData(@CurrentUser() user: any, @Query('since') since?: string) {
    return this.syncService.pullData(user.id, since);
  }
}

@Module({
  controllers: [SyncController],
  providers: [SyncService],
  exports: [SyncService],
})
export class SyncModule {}
