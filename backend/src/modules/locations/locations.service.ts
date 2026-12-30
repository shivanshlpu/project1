import { Injectable, NotFoundException, ForbiddenException, OnModuleInit, Optional } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseService } from '../../database/database.service';
import { CreateLocationDto } from './dto/locations.dto';
import { NotificationsService } from '../notifications/notifications.module';

export interface SavedLocation {
  id: string;
  name: string;
  clinic: string;
  doctor_name?: string;
  qualification: string;
  specialization: string;
  class: 'A' | 'B' | 'C';
  potential_score: number;
  phone: string;
  address: string;
  latitude: number;
  longitude: number;
  category: 'CLINIC' | 'HOSPITAL' | 'PHARMACY' | 'OFFICE' | 'STOCKAGE' | 'OTHER';
  created_by: string;
  created_by_role: 'ADMIN' | 'MR';
  created_by_name: string;
  area_name: string;
  visit_count: number;
  is_new?: boolean;
  batch_id?: string;
  batch_code?: string;
  batch_name?: string;
  assigned_mr_id?: string;
  assigned_mr_name?: string;
  created_at: string;
}
 
export interface LocationBatchSummaryItem {
  id: string;
  batch_code: string;
  name: string;
  hq_id: string;
  mr_id?: string;
  count: number;
}

export interface LocationBatchSummary {
  total: number;
  unassignedCount: number;
  batches: LocationBatchSummaryItem[];
}

export { encodeBatchInAddress, decodeBatchFromAddress } from '../../database/location-batch.utils';
import { encodeBatchInAddress, decodeBatchFromAddress } from '../../database/location-batch.utils';

@Injectable()
export class LocationsService implements OnModuleInit {
  private locations: SavedLocation[] = [];

  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async onModuleInit() {
    if (this.db.savedLocations) {
      this.locations = this.db.savedLocations.filter(
        (l) => l && !this.db.deletedLocationIds.has(l.id),
      );
    } else {
      this.locations = [];
    }
    await this.syncFromSupabase();
    this.locations = this.locations.filter(
      (l) => l && !this.db.deletedLocationIds.has(l.id),
    );
    this.db.savedLocations = this.locations;
  }

  public mapSupabaseRecordToSavedLocation(d: any): SavedLocation {
    const user = this.db.users.find((u) => u.id === d.created_by);
    const isMr = user?.role === 'MR' || (d.created_by && String(d.created_by).includes('mr'));
    const creatorRole: 'ADMIN' | 'MR' = isMr ? 'MR' : (user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' ? 'ADMIN' : 'MR');
    const creatorName = user ? `${user.name} (${user.id})` : (isMr ? `Field MR (${d.created_by})` : 'System Admin');

    const { cleanAddress, batchId: parsedBatchId, batchCode: parsedBatchCode, batchName: parsedBatchName } = decodeBatchFromAddress(d.address);

    const matchDoc = (this.db.doctors || []).find((doc) => doc.id === d.id);
    const matchBatch = (this.db.routeBatches || []).find((b) => b.location_ids?.includes(d.id));

    // Authoritative batch resolution: Only keep batch if encoded in address, explicitly provided on d,
    // or actively present in routeBatches.location_ids. Never fallback to existingLoc?.batch_id
    // to ensure unlinked locations remain unassigned.
    const batchId = d.batch_id || parsedBatchId || (matchBatch && matchBatch.location_ids?.includes(d.id) ? matchBatch.id : undefined);
    let batchCode = d.batch_code || parsedBatchCode || (matchBatch ? matchBatch.batch_code : undefined);
    let batchName = d.batch_name || parsedBatchName || (matchBatch ? matchBatch.name : undefined);

    if (batchId && (!batchCode || !batchName)) {
      const foundB = (this.db.routeBatches || []).find((b) => b.id === batchId || b.batch_code === batchId);
      if (foundB) {
        batchCode = foundB.batch_code;
        batchName = foundB.name;
      }
    }

    if (batchId) {
      const foundB = (this.db.routeBatches || []).find((b) => b.id === batchId || b.batch_code === batchId);
      if (foundB) {
        if (!foundB.location_ids) foundB.location_ids = [];
        if (!foundB.location_ids.includes(d.id)) foundB.location_ids.push(d.id);
      }
    }

    const assignedMrId = matchDoc?.assigned_mr_id || (user?.role === 'MR' ? user.id : undefined);
    const assignedMrName = matchDoc?.assigned_mr_name || (user?.role === 'MR' ? user.name : undefined);

    return {
      id: d.id,
      name: d.name,
      clinic: d.name,
      doctor_name: d.contact_person || '',
      qualification: d.category === 'HOSPITAL' ? 'Hospital Facility' : d.category === 'PHARMACY' ? 'Chemist / Pharmacy' : 'Registered Practice',
      specialization: d.category === 'PHARMACY' ? 'Pharmacy Depot' : 'General Practice',
      class: 'A',
      potential_score: 85,
      phone: d.contact_phone || 'N/A',
      address: cleanAddress || d.address || '',
      latitude: Number(d.latitude),
      longitude: Number(d.longitude),
      category: d.category || 'CLINIC',
      created_by: d.created_by || 'usr-admin-01',
      created_by_role: creatorRole,
      created_by_name: creatorName,
      area_name: 'Territory',
      visit_count: 0,
      is_new: false,
      batch_id: batchId,
      batch_code: batchCode,
      batch_name: batchName,
      assigned_mr_id: assignedMrId,
      assigned_mr_name: assignedMrName,
      created_at: d.created_at || new Date().toISOString(),
    };
  }

  private async syncFromSupabase() {
    if (!this.db.supabase?.isConnected) return;
    const client = this.db.supabase.getClient();
    if (!client) return;
    try {
      const { data, error } = await client.from('saved_locations').select('*').order('created_at', { ascending: false });
      if (!error && Array.isArray(data)) {
        const remoteLocations = data
          .map((d: any) => this.mapSupabaseRecordToSavedLocation(d))
          .filter((l) => l && !this.db.deletedLocationIds.has(l.id));
        const remoteIds = new Set(remoteLocations.map((l) => l.id));
        const keptLocal = this.locations.filter(
          (l) => !remoteIds.has(l.id) && !this.db.deletedLocationIds.has(l.id),
        );
        this.locations = [...remoteLocations, ...keptLocal];
        this.db.savedLocations = this.locations;
        console.log(`[LocationsService] Loaded ${this.locations.length} live saved locations from data store.`);
      }
    } catch (err: any) {
      console.warn('[LocationsService] Data sync notice:', err?.message);
    }
  }

  private lastSupabaseSync = 0;
  private readonly CACHE_TTL_MS = 60 * 1000; // 60s cache TTL to minimize database queries

  private seedDefaultLocations() {
    this.locations = [];
  }

  private async ensureLocationsFresh(): Promise<void> {
    if (
      this.locations.length === 0 &&
      Array.isArray(this.db.savedLocations) &&
      this.db.savedLocations.length > 0
    ) {
      this.locations = this.db.savedLocations.filter(
        (l) => l && !this.db.deletedLocationIds.has(l.id),
      );
      this.db.savedLocations = this.locations;
    }

    const now = Date.now();
    const isCacheStale = now - this.lastSupabaseSync > this.CACHE_TTL_MS;

    if (this.db.supabase?.isConnected && (isCacheStale || this.locations.length === 0)) {
      const client = this.db.supabase.getClient();
      if (client) {
        try {
          const { data, error } = await client
            .from('saved_locations')
            .select('*')
            .order('created_at', { ascending: false });
          if (!error && Array.isArray(data)) {
            const remoteLocations = data
              .map((d: any) => this.mapSupabaseRecordToSavedLocation(d))
              .filter((l) => l && !this.db.deletedLocationIds.has(l.id));
            const remoteIds = new Set(remoteLocations.map((l) => l.id));
            const keptLocal = this.locations.filter(
              (l) => !remoteIds.has(l.id) && !this.db.deletedLocationIds.has(l.id),
            );
            this.locations = [...remoteLocations, ...keptLocal];
            this.db.savedLocations = this.locations;
            this.lastSupabaseSync = now;
          }
        } catch {}
      }
    }
  }

  private getMrScopeContext(user: any) {
    const mrId = user.id || user.sub;
    const dbUser = this.db.users.find((u) => u.id === mrId) || user;
    const hqLookup = dbUser.hq_id || dbUser.hq_code || dbUser.hq || dbUser.hq_name || dbUser.area_id;
    const foundHq = hqLookup ? this.db.findHeadquarter(hqLookup) : null;
    const userHq = (foundHq?.id || foundHq?.hq_id || dbUser.hq_id || '').toLowerCase().trim();
    const userHqCode = (foundHq?.code || foundHq?.hq_code || dbUser.hq_code || '').toLowerCase().trim();

    const hqBatchIds = new Set<string>();
    const hqBatchCodes = new Set<string>();
    const hqBatchLocIds = new Set<string>();
    const hqBatches = (this.db.routeBatches || []).filter((rb) => {
      const rbHqId = (rb.hq_id || '').toLowerCase().trim();
      const rbHqCode = (rb.hq_code || '').toLowerCase().trim();
      const matchesHq = Boolean(
        (userHq && rbHqId && (rbHqId === userHq || rbHqId.includes(userHq) || userHq.includes(rbHqId))) ||
          (userHqCode && rbHqCode && (rbHqCode === userHqCode || rbHqCode.includes(userHqCode))) ||
          (mrId && rb.mr_id === mrId),
      );
      if (matchesHq) {
        hqBatchIds.add(rb.id);
        if (rb.batch_code) hqBatchCodes.add(rb.batch_code.toLowerCase());
        (rb.location_ids || []).forEach((lid) => hqBatchLocIds.add(lid));
      }
      return matchesHq;
    });

    return { mrId, userHq, userHqCode, hqBatches, hqBatchIds, hqBatchCodes, hqBatchLocIds };
  }

  private getScopedLocations(user?: any, mrIdFilter?: string): SavedLocation[] {
    let result = this.locations.filter((l) => l && !this.db.deletedLocationIds.has(l.id));

    // MR & Shared HQ Scope: Allow MRs in the same HQ to see and coordinate on locations and batch stops
    if (user && user.role === 'MR') {
      const { mrId, userHq, userHqCode, hqBatchIds, hqBatchCodes, hqBatchLocIds } = this.getMrScopeContext(user);

      result = result.filter((l) => {
        const isCreatedByMe = l.created_by === mrId;
        const matchesCreatedName = Boolean(
          user.name && l.created_by_name?.toLowerCase().includes(user.name.toLowerCase()),
        );
        const isAssignedToMe = l.assigned_mr_id === mrId;
        const matchesAssignedName = Boolean(
          user.name && l.assigned_mr_name?.toLowerCase().includes(user.name.toLowerCase()),
        );
        if (isCreatedByMe || matchesCreatedName || isAssignedToMe || matchesAssignedName) return true;

        // Shared HQ coordination:
        if (hqBatchLocIds.has(l.id)) return true;
        if (l.batch_id && (hqBatchIds.has(l.batch_id) || hqBatchCodes.has(l.batch_id.toLowerCase()))) return true;
        if (l.batch_code && (hqBatchCodes.has(l.batch_code.toLowerCase()) || hqBatchIds.has(l.batch_code))) return true;

        const creator = this.db.users.find((u) => u.id === l.created_by);
        if (creator && (userHq || userHqCode)) {
          const creatorHq = (creator.hq_id || creator.area_id || '').toLowerCase().trim();
          const creatorHqCode = (creator.hq_code || '').toLowerCase().trim();
          if (
            (userHq && creatorHq && creatorHq === userHq) ||
            (userHqCode && (creatorHq === userHqCode || creatorHqCode === userHqCode))
          ) {
            return true;
          }
        }

        return false;
      });
    } else if (mrIdFilter && mrIdFilter !== 'ALL') {
      result = result.filter((l) => l.created_by === mrIdFilter);
    }

    return result;
  }

  private getScopedBatches(user?: any) {
    return user && user.role === 'MR'
      ? this.getMrScopeContext(user).hqBatches
      : this.db.routeBatches || [];
  }

  private buildLocationIdBatchMap(
    batches: Array<{ id: string; location_ids?: string[] }>,
  ): Map<string, string> {
    const byLocationId = new Map<string, string>();
    for (const rb of batches) {
      for (const lid of rb.location_ids || []) {
        if (lid && !byLocationId.has(lid)) {
          byLocationId.set(lid, rb.id);
        }
      }
    }
    return byLocationId;
  }

  async getAllLocations(
    user?: any,
    query?: { batch_id?: string; mr_id?: string; category?: string },
  ): Promise<SavedLocation[]> {
    await this.ensureLocationsFresh();
    let result = this.getScopedLocations(user, query?.mr_id);

    // Filter by route batch if requested, matching getBatchSummary membership rules
    if (query?.batch_id && query.batch_id !== 'ALL') {
      const scopedBatches = this.getScopedBatches(user);
      const batchIdByLocationId = this.buildLocationIdBatchMap(scopedBatches);

      if (query.batch_id === 'UNASSIGNED') {
        result = result.filter((l) => {
          const locBatchId = l.batch_id ? String(l.batch_id).trim() : '';
          const locBatchCode = l.batch_code ? String(l.batch_code).trim() : '';
          return !locBatchId && !locBatchCode && !batchIdByLocationId.has(l.id);
        });
      } else {
        const queryBatch = String(query.batch_id).trim();
        const queryBatchLower = queryBatch.toLowerCase();
        const matchedBatch = (this.db.routeBatches || []).find(
          (b) =>
            b.id === queryBatch ||
            (!!b.batch_code && b.batch_code.toLowerCase() === queryBatchLower),
        );
        result = result.filter((l) => {
          const locBatchId = l.batch_id ? String(l.batch_id).trim() : '';
          const locBatchCode = l.batch_code ? String(l.batch_code).trim() : '';
          if (locBatchId || locBatchCode) {
            if (
              locBatchId === queryBatch ||
              locBatchId.toLowerCase() === queryBatchLower ||
              locBatchCode === queryBatch ||
              locBatchCode.toLowerCase() === queryBatchLower
            ) {
              return true;
            }
            if (matchedBatch) {
              return (
                locBatchId === matchedBatch.id ||
                locBatchCode === matchedBatch.id ||
                (!!matchedBatch.batch_code &&
                  (locBatchId.toLowerCase() === matchedBatch.batch_code.toLowerCase() ||
                    locBatchCode.toLowerCase() === matchedBatch.batch_code.toLowerCase()))
              );
            }
            return false;
          }
          return Boolean(matchedBatch && batchIdByLocationId.get(l.id) === matchedBatch.id);
        });
      }
    }

    // Filter by category if requested
    if (query?.category && query.category !== 'ALL') {
      result = result.filter((l) => l.category === query.category);
    }

    return result;
  }

  async getBatchSummary(user?: any): Promise<LocationBatchSummary> {
    await this.ensureLocationsFresh();
    const scopedLocations = this.getScopedLocations(user);
    const scopedBatches = this.getScopedBatches(user);

    const batchMap = new Map<string, LocationBatchSummaryItem>();
    const byCode = new Map<string, LocationBatchSummaryItem>();
    const byLocationId = new Map<string, LocationBatchSummaryItem>();
    const batchIdByLocationId = this.buildLocationIdBatchMap(scopedBatches);

    for (const rb of scopedBatches) {
      if (batchMap.has(rb.id)) continue;
      const item: LocationBatchSummaryItem = {
        id: rb.id,
        batch_code: rb.batch_code || '',
        name: rb.name || rb.batch_code || rb.id,
        hq_id: rb.hq_id || '',
        mr_id: rb.mr_id,
        count: 0,
      };
      batchMap.set(rb.id, item);
      if (rb.batch_code) {
        byCode.set(rb.batch_code.toLowerCase(), item);
      }
    }

    for (const [lid, batchId] of batchIdByLocationId.entries()) {
      const targetItem = batchMap.get(batchId);
      if (targetItem) {
        byLocationId.set(lid, targetItem);
      }
    }

    let unassignedCount = 0;

    for (const loc of scopedLocations) {
      const locBatchId = loc.batch_id ? String(loc.batch_id).trim() : '';
      const locBatchCode = loc.batch_code ? String(loc.batch_code).trim() : '';

      let target: LocationBatchSummaryItem | undefined;
      if (locBatchId || locBatchCode) {
        target =
          (locBatchId ? batchMap.get(locBatchId) : undefined) ||
          (locBatchId ? byCode.get(locBatchId.toLowerCase()) : undefined) ||
          (locBatchCode ? byCode.get(locBatchCode.toLowerCase()) : undefined) ||
          (locBatchCode ? batchMap.get(locBatchCode) : undefined);

        if (!target) {
          const fallbackRb = (this.db.routeBatches || []).find(
            (b) =>
              (locBatchId && (b.id === locBatchId || b.batch_code === locBatchId)) ||
              (locBatchCode &&
                (b.batch_code?.toLowerCase() === locBatchCode.toLowerCase() || b.id === locBatchCode)),
          );
          if (fallbackRb) {
            target = {
              id: fallbackRb.id,
              batch_code: fallbackRb.batch_code || '',
              name: fallbackRb.name || fallbackRb.batch_code || fallbackRb.id,
              hq_id: fallbackRb.hq_id || '',
              mr_id: fallbackRb.mr_id,
              count: 0,
            };
          } else {
            const synthId = locBatchId || locBatchCode;
            const creator = this.db.users.find(
              (u) => u.id === loc.created_by || u.id === loc.assigned_mr_id,
            );
            target = {
              id: synthId,
              batch_code: locBatchCode || locBatchId,
              name: (loc.batch_name && String(loc.batch_name).trim()) || locBatchCode || locBatchId,
              hq_id: creator?.hq_id || '',
              mr_id: loc.assigned_mr_id || (loc.created_by_role === 'MR' ? loc.created_by : undefined),
              count: 0,
            };
          }
          batchMap.set(target.id, target);
          if (target.batch_code) {
            byCode.set(target.batch_code.toLowerCase(), target);
          }
        }
      } else if (byLocationId.has(loc.id)) {
        target = byLocationId.get(loc.id);
      }

      if (target) {
        target.count += 1;
      } else {
        unassignedCount += 1;
      }
    }

    return {
      total: scopedLocations.length,
      unassignedCount,
      batches: Array.from(batchMap.values()),
    };
  }

  async getRecentUnreadLocations(): Promise<SavedLocation[]> {
    return this.locations.filter((loc) => loc.is_new === true);
  }

  async createLocation(dto: CreateLocationDto, authenticatedUser?: any): Promise<SavedLocation> {
    this.lastSupabaseSync = 0;
    const userFromId = dto.mr_id ? this.db.users.find((u) => u.id === dto.mr_id) : null;
    const creatorUser = authenticatedUser || userFromId;
    const creatorRole: 'ADMIN' | 'MR' =
      creatorUser?.role === 'SUPER_ADMIN' || creatorUser?.role === 'ADMIN'
        ? 'ADMIN'
        : 'MR';

    const creatorId = creatorUser?.id || dto.mr_id || 'usr-mr-02';
    const creatorName = creatorUser
      ? `${creatorUser.name} (${creatorId})`
      : dto.mr_name || (creatorRole === 'MR' ? `Field MR (${creatorId})` : 'System Admin');

    const displayName = dto.doctor_name && dto.doctor_name.trim()
      ? (dto.doctor_name.trim().startsWith('Dr.') ? dto.doctor_name.trim() : `Dr. ${dto.doctor_name.trim()}`)
      : dto.name;

    // Duplicate prevention: check if location with same ID already exists
    if ((dto as any).id) {
      const existingById = this.locations.find((l) => l.id === (dto as any).id);
      if (existingById) {
        return this.updateLocation(existingById.id, dto, creatorUser);
      }
    }

    // Only update existing if exact same clinic name AND virtually identical coordinates (< 20m) by same MR
    const existingSameLoc = this.locations.find((l) => {
      if (l.created_by !== creatorId) return false;
      const sameClinic = l.clinic?.trim().toLowerCase() === dto.name.trim().toLowerCase();
      if (!sameClinic) return false;
      const latDiff = Math.abs(l.latitude - dto.latitude);
      const lngDiff = Math.abs(l.longitude - dto.longitude);
      return latDiff < 0.0003 && lngDiff < 0.0003;
    });
    if (existingSameLoc) {
      return this.updateLocation(existingSameLoc.id, dto, creatorUser);
    }

    // Resolve assigned route batch if selected
    let batchId = dto.batch_id;
    let batchCode = dto.batch_code;
    let batchName = dto.batch_name;
    if (batchId) {
      const foundBatch = this.db.routeBatches.find(
        (b) => b.id === batchId || b.batch_code === batchId,
      );
      if (foundBatch) {
        batchId = foundBatch.id;
        batchCode = foundBatch.batch_code;
        batchName = foundBatch.name;
      }
    }

    const rawAddress = (dto.address && dto.address.trim())
      ? dto.address.trim()
      : `${displayName}, Field Territory`;

    const newLocation: SavedLocation = {
      id: `loc-${uuidv4().substring(0, 8)}`,
      name: displayName,
      clinic: dto.name,
      doctor_name: dto.doctor_name || '',
      qualification: dto.category === 'HOSPITAL' ? 'Hospital Facility' : dto.category === 'PHARMACY' ? 'Chemist / Pharmacy' : 'Registered Practice',
      specialization: dto.specialization || (dto.category === 'PHARMACY' ? 'Pharmacy Depot' : 'General Practice'),
      class: 'A',
      potential_score: 85,
      phone: dto.phone || 'N/A',
      address: rawAddress,
      latitude: dto.latitude,
      longitude: dto.longitude,
      category: dto.category || 'CLINIC',
      created_by: creatorId,
      created_by_role: creatorRole,
      created_by_name: creatorName,
      area_name: 'Territory',
      visit_count: 0,
      is_new: creatorRole === 'MR',
      batch_id: batchId,
      batch_code: batchCode,
      batch_name: batchName,
      created_at: new Date().toISOString(),
    };

    this.locations.unshift(newLocation);
    this.db.savedLocations = this.locations;

    // If assigned to a batch, append this location to the batch's location_ids and route_stops
    if (batchId) {
      const targetBatch = this.db.routeBatches.find(
        (b) => b.id === batchId || b.batch_code === batchId,
      );
      if (targetBatch) {
        if (!targetBatch.location_ids) targetBatch.location_ids = [];
        if (!targetBatch.location_ids.includes(newLocation.id)) {
          targetBatch.location_ids.push(newLocation.id);
        }
        if (!targetBatch.route_stops) targetBatch.route_stops = [];
        if (!targetBatch.route_stops.includes(newLocation.clinic || newLocation.name)) {
          targetBatch.route_stops.push(newLocation.clinic || newLocation.name);
        }
      }
      this.db.syncAllRouteBatchesToSupabase(this.db.routeBatches).catch(() => {});
    }

    // Sync to Supabase saved_locations table with batch encoded in address
    if (this.db.supabase?.isConnected) {
      const client = this.db.supabase.getClient();
      if (client) {
        try {
          const encodedAddress = encodeBatchInAddress(newLocation.address, newLocation.batch_id, newLocation.batch_code, newLocation.batch_name);
          await client.from('saved_locations').upsert({
            id: newLocation.id,
            name: newLocation.clinic || newLocation.name,
            address: encodedAddress,
            latitude: newLocation.latitude,
            longitude: newLocation.longitude,
            geofence_radius_m: 50,
            category: newLocation.category,
            contact_person: newLocation.doctor_name || '',
            contact_phone: newLocation.phone || '',
            created_by: creatorId,
            created_at: newLocation.created_at,
            updated_at: newLocation.created_at,
          });
        } catch (sbErr: any) {
          console.warn('[LocationsService] Failed to insert into Supabase:', sbErr?.message);
        }
      }
    }

    // Also register in DatabaseService doctors list (match only by exact ID or exact same clinic & coordinates)
    const existingDoc = this.db.doctors.find((d) => {
      if (d.id === newLocation.id) return true;
      if (d.created_by !== creatorId) return false;
      const sameClinic = d.clinic?.trim().toLowerCase() === newLocation.clinic?.trim().toLowerCase();
      if (!sameClinic) return false;
      const latDiff = Math.abs(d.latitude - newLocation.latitude);
      const lngDiff = Math.abs(d.longitude - newLocation.longitude);
      return latDiff < 0.0003 && lngDiff < 0.0003;
    });
    if (existingDoc) {
      existingDoc.clinic = newLocation.clinic;
      existingDoc.name = newLocation.name;
      existingDoc.address = newLocation.address;
      existingDoc.latitude = newLocation.latitude;
      existingDoc.longitude = newLocation.longitude;
      existingDoc.phone = newLocation.phone;
      if (batchId) {
        existingDoc.batch_id = batchId;
        existingDoc.batch_code = batchCode;
        existingDoc.batch_name = batchName;
      }
    } else {
      this.db.doctors.unshift({
        id: newLocation.id,
        name: newLocation.name,
        qualification: newLocation.qualification,
        specialization: newLocation.specialization,
        class: newLocation.class,
        potential_score: newLocation.potential_score,
        phone: newLocation.phone,
        clinic: newLocation.clinic,
        address: newLocation.address,
        latitude: newLocation.latitude,
        longitude: newLocation.longitude,
        area_id: dto.area_id || 'area-shd-07',
        created_by: creatorId,
        created_by_role: creatorRole,
        created_by_name: creatorName,
        assigned_mr_id: creatorRole === 'MR' ? creatorId : undefined,
        assigned_mr_name: creatorRole === 'MR' ? creatorName : undefined,
        batch_id: batchId,
        batch_code: batchCode,
        batch_name: batchName,
        category: newLocation.category,
        created_at: newLocation.created_at,
      });
    }

    if (creatorRole === 'MR') {
      const locTitle = 'New Location Marked by MR';
      const locBody = `${creatorName} marked new ${newLocation.category.toLowerCase()}: ${newLocation.clinic} at ${newLocation.address}${batchName ? ` (Batch: ${batchName})` : ''}`;
      const locData = {
        location_id: newLocation.id,
        latitude: newLocation.latitude,
        longitude: newLocation.longitude,
        category: newLocation.category,
        batch_name: batchName,
        mr_name: creatorName,
        type: 'NEW_LOCATION_MARKED',
        channelId: 'ahtri_tasks',
      };
      if (this.notificationsService) {
        this.notificationsService
          .broadcastToRoles(['SUPER_ADMIN', 'ADMIN'], locTitle, locBody, locData, `NEW_LOCATION_${newLocation.id}`)
          .catch(() => {});
      } else {
        this.db.notifications.unshift({
          id: uuidv4(),
          user_id: 'usr-admin-01',
          title: locTitle,
          body: locBody,
          type: 'INFO',
          data_json: locData,
          created_at: newLocation.created_at,
        });
      }
    }

    this.db.persistToDisk();
    return newLocation;
  }

  async acknowledgeLocation(id: string): Promise<SavedLocation> {
    const loc = this.locations.find((l) => l.id === id);
    if (!loc) {
      throw new NotFoundException(`Location ${id} not found`);
    }
    loc.is_new = false;
    return loc;
  }

  async updateLocation(id: string, dto: Partial<CreateLocationDto>, user?: any): Promise<SavedLocation> {
    this.lastSupabaseSync = 0; // Invalidate cache immediately on mutation
    let loc = this.locations.find((l) => l.id === id);
    if (!loc) {
      const matchDoc = this.db.doctors.find((d) => d.id === id);
      if (matchDoc) {
        loc = {
          id: matchDoc.id,
          name: matchDoc.clinic || matchDoc.name,
          clinic: matchDoc.clinic || matchDoc.name,
          doctor_name: matchDoc.name,
          qualification: matchDoc.qualification || 'Registered Practice',
          specialization: matchDoc.specialization || 'General Practice',
          class: matchDoc.class || 'A',
          potential_score: matchDoc.potential_score || 85,
          phone: matchDoc.phone || 'N/A',
          address: matchDoc.address,
          latitude: matchDoc.latitude,
          longitude: matchDoc.longitude,
          category: (matchDoc.category as any) || 'CLINIC',
          created_by: matchDoc.created_by || 'usr-mr-01',
          created_by_role: (matchDoc.created_by_role === 'ADMIN' ? 'ADMIN' : 'MR') as 'ADMIN' | 'MR',
          created_by_name: matchDoc.created_by_name || 'Field MR',
          area_name: 'Territory',
          visit_count: 0,
          is_new: false,
          created_at: new Date().toISOString(),
        };
        this.locations.unshift(loc);
      } else {
        throw new NotFoundException(`Location ${id} not found`);
      }
    }

    // IDOR protection: MR can only update locations they created
    if (user && user.role === 'MR') {
      const mrId = user.id || user.sub;
      if (loc.created_by && loc.created_by !== mrId) {
        throw new ForbiddenException('Access denied: You can only edit locations created by your account.');
      }
    }

    if (dto.name !== undefined) loc.name = dto.name;
    if (dto.clinic !== undefined) loc.clinic = dto.clinic;
    if (dto.doctor_name !== undefined) loc.doctor_name = dto.doctor_name;
    if (dto.qualification !== undefined) loc.qualification = dto.qualification;
    if (dto.specialization !== undefined) loc.specialization = dto.specialization;
    if (dto.phone !== undefined) loc.phone = dto.phone;
    if (dto.address !== undefined) loc.address = dto.address;
    if (dto.category !== undefined) loc.category = dto.category;
    if (dto.latitude !== undefined) loc.latitude = dto.latitude;
    if (dto.longitude !== undefined) loc.longitude = dto.longitude;
    if (dto.class !== undefined) loc.class = dto.class as any;

    const oldBatchId = loc.batch_id;
    if (dto.batch_id !== undefined) {
      if (!dto.batch_id || dto.batch_id === '__none__' || dto.batch_id === 'none') {
        loc.batch_id = undefined;
        loc.batch_code = undefined;
        loc.batch_name = undefined;
        if (oldBatchId) {
          const oldBatch = this.db.routeBatches.find((b) => b.id === oldBatchId || b.batch_code === oldBatchId);
          if (oldBatch && oldBatch.location_ids) {
            oldBatch.location_ids = oldBatch.location_ids.filter((lid) => lid !== loc.id);
          }
        }
      } else {
        if (oldBatchId && oldBatchId !== dto.batch_id) {
          const oldBatch = this.db.routeBatches.find((b) => b.id === oldBatchId || b.batch_code === oldBatchId);
          if (oldBatch && oldBatch.location_ids) {
            oldBatch.location_ids = oldBatch.location_ids.filter((lid) => lid !== loc.id);
          }
        }
        loc.batch_id = dto.batch_id;
        const foundBatch = this.db.routeBatches.find(
          (b) => b.id === dto.batch_id || b.batch_code === dto.batch_id,
        );
        if (foundBatch) {
          loc.batch_code = foundBatch.batch_code;
          loc.batch_name = foundBatch.name;
          if (!foundBatch.location_ids) foundBatch.location_ids = [];
          if (!foundBatch.location_ids.includes(loc.id)) {
            foundBatch.location_ids.push(loc.id);
          }
        } else {
          loc.batch_code = dto.batch_code;
          loc.batch_name = dto.batch_name;
        }
      }
    }

    // Sync to Supabase with only columns that exist on the table (with batch encoded into address)
    if (this.db.supabase?.isConnected) {
      const client = this.db.supabase.getClient();
      if (client) {
        try {
          const encodedAddress = encodeBatchInAddress(loc.address, loc.batch_id, loc.batch_code, loc.batch_name);
          await client.from('saved_locations').update({
            name: loc.clinic || loc.name,
            address: encodedAddress,
            latitude: loc.latitude,
            longitude: loc.longitude,
            category: loc.category,
            contact_person: loc.doctor_name,
            contact_phone: loc.phone,
            updated_at: new Date().toISOString(),
          }).eq('id', id);
        } catch (sbErr: any) {
          console.warn('[LocationsService] Failed to update in Supabase:', sbErr?.message);
        }
      }
    }

    const doc = this.db.doctors.find((d) => d.id === id);
    if (doc) {
      if (dto.name !== undefined) doc.name = dto.name;
      if (dto.clinic !== undefined) doc.clinic = dto.clinic;
      if (dto.qualification !== undefined) doc.qualification = dto.qualification;
      if (dto.specialization !== undefined) doc.specialization = dto.specialization;
      if (dto.phone !== undefined) doc.phone = dto.phone;
      if (dto.address !== undefined) doc.address = dto.address;
      if (dto.category !== undefined) doc.category = dto.category;
      if (dto.latitude !== undefined) doc.latitude = dto.latitude;
      if (dto.longitude !== undefined) doc.longitude = dto.longitude;
      if (dto.class !== undefined) doc.class = dto.class as any;
      if (dto.batch_id !== undefined) {
        doc.batch_id = loc.batch_id;
        doc.batch_code = loc.batch_code;
        doc.batch_name = loc.batch_name;
      }
    }

    this.db.savedLocations = this.locations;
    if (dto.batch_id !== undefined) {
      this.db.syncAllRouteBatchesToSupabase(this.db.routeBatches).catch(() => {});
    }
    this.db.persistToDisk();
    return loc;
  }

  async deleteLocation(id: string): Promise<{ success: boolean; message: string; id: string }> {
    this.lastSupabaseSync = 0;
    this.db.deletedLocationIds.add(id);

    const locIndex = this.locations.findIndex((l) => l.id === id);
    if (locIndex !== -1) {
      this.locations.splice(locIndex, 1);
    }

    const docIndex = this.db.doctors.findIndex((d) => d.id === id);
    if (docIndex !== -1) {
      this.db.doctors.splice(docIndex, 1);
    }

    this.db.routeBatches.forEach((b) => {
      if (b.location_ids) {
        b.location_ids = b.location_ids.filter((lid) => lid !== id);
      }
    });

    this.db.savedLocations = this.locations;

    // Delete directly from Supabase saved_locations table
    if (this.db.supabase?.isConnected) {
      const client = this.db.supabase.getClient();
      if (client) {
        try {
          const { error } = await client.from('saved_locations').delete().eq('id', id);
          if (error) {
            console.warn(`[LocationsService] Supabase delete error for ${id}:`, error.message);
          } else {
            console.log(`[LocationsService] Deleted location ${id} from Supabase.`);
          }
        } catch (sbErr: any) {
          console.warn('[LocationsService] Supabase delete exception:', sbErr?.message);
        }
      }
    }

    this.db.persistToDisk();
    return { success: true, message: `Location ${id} deleted successfully`, id };
  }

  async acknowledgeAllLocations(): Promise<{ acknowledged: number }> {
    let count = 0;
    this.locations.forEach((loc) => {
      if (loc.is_new) {
        loc.is_new = false;
        count++;
      }
    });
    return { acknowledged: count };
  }
}

