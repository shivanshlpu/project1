import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { PATH_METADATA } from '@nestjs/common/constants';
import { LocationsController } from './locations.controller';
import { LocationsService } from './locations.service';
import { DatabaseModule } from '../../database/database.module';
import { DatabaseService } from '../../database/database.service';

describe('LocationsService & LocationsController (Batch Summary & Unassigned Filter)', () => {
  let app: INestApplication;
  let service: LocationsService;
  let db: DatabaseService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [DatabaseModule],
      controllers: [LocationsController],
      providers: [LocationsService],
    }).compile();

    app = module.createNestApplication();
    await app.init();

    service = module.get<LocationsService>(LocationsService);
    db = module.get<DatabaseService>(DatabaseService);

    jest.spyOn(db, 'persistToDisk').mockImplementation(() => {});
    jest.spyOn(db.supabase, 'getClient').mockReturnValue(null as any);

    db.headquarters = [
      {
        id: 'HQ-KOT-001',
        hq_id: 'HQ-KOT-001',
        name: 'Kotma',
        code: 'KOT',
        hq_code: 'KOT',
        state: 'MP',
        status: 'ACTIVE',
        created_at: new Date().toISOString(),
      } as any,
      {
        id: 'HQ-SHD-001',
        hq_id: 'HQ-SHD-001',
        name: 'Shahdol',
        code: 'SHD',
        hq_code: 'SHD',
        state: 'MP',
        status: 'ACTIVE',
        created_at: new Date().toISOString(),
      } as any,
    ];

    db.users = [
      {
        id: 'usr-admin-01',
        name: 'Owner',
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
      } as any,
      {
        id: 'usr-mr-01',
        name: 'Amar Dwivedi',
        role: 'MR',
        hq_id: 'HQ-KOT-001',
        hq_code: 'KOT',
        hq_name: 'Kotma',
        status: 'ACTIVE',
      } as any,
      {
        id: 'usr-mr-02',
        name: 'Aman Rathore',
        role: 'MR',
        hq_id: 'HQ-SHD-001',
        hq_code: 'SHD',
        hq_name: 'Shahdol',
        status: 'ACTIVE',
      } as any,
    ];

    db.routeBatches = [
      {
        id: 'rb-kot-b01',
        batch_code: 'KOT-B01',
        name: 'Kotma - Marwahi',
        hq_id: 'HQ-KOT-001',
        hq_code: 'KOT',
        hq_name: 'Kotma',
        mr_id: 'usr-mr-01',
        route_stops: ['Kotma', 'Marwahi'],
        areas: ['Kotma'],
        distance_km: 85,
        status: 'ACTIVE',
        location_ids: ['loc-1'],
        created_at: new Date().toISOString(),
      } as any,
      {
        id: 'rb-kot-b02',
        batch_code: 'KOT-B02',
        name: 'Kotma - Kelhari',
        hq_id: 'HQ-KOT-001',
        hq_code: 'KOT',
        hq_name: 'Kotma',
        mr_id: 'usr-mr-01',
        route_stops: ['Kotma', 'Kelhari'],
        areas: ['Kotma'],
        distance_km: 95,
        status: 'ACTIVE',
        location_ids: [],
        created_at: new Date().toISOString(),
      } as any,
      {
        id: 'rb-shd-b01',
        batch_code: 'SHD-B01',
        name: 'Shahdol - Budhar',
        hq_id: 'HQ-SHD-001',
        hq_code: 'SHD',
        hq_name: 'Shahdol',
        mr_id: 'usr-mr-02',
        route_stops: ['Shahdol', 'Budhar'],
        areas: ['Shahdol'],
        distance_km: 55,
        status: 'ACTIVE',
        location_ids: ['loc-2'],
        created_at: new Date().toISOString(),
      } as any,
    ];

    const seedLocations = [
      {
        id: 'loc-1',
        name: 'Kotma Clinic',
        clinic: 'Kotma Clinic',
        qualification: 'Registered Practice',
        specialization: 'General Practice',
        class: 'A',
        potential_score: 85,
        phone: '9999999991',
        address: 'Kotma Road',
        latitude: 23.2,
        longitude: 81.9,
        category: 'CLINIC',
        created_by: 'usr-mr-01',
        created_by_role: 'MR',
        created_by_name: 'Amar Dwivedi (usr-mr-01)',
        area_name: 'Kotma',
        visit_count: 0,
        batch_id: 'rb-kot-b01',
        batch_code: 'KOT-B01',
        batch_name: 'Kotma - Marwahi',
        created_at: new Date().toISOString(),
      },
      {
        id: 'loc-2',
        name: 'Shahdol Pharmacy',
        clinic: 'Shahdol Pharmacy',
        qualification: 'Chemist / Pharmacy',
        specialization: 'Pharmacy Depot',
        class: 'A',
        potential_score: 85,
        phone: '9999999992',
        address: 'Shahdol Main',
        latitude: 23.3,
        longitude: 81.35,
        category: 'PHARMACY',
        created_by: 'usr-mr-02',
        created_by_role: 'MR',
        created_by_name: 'Aman Rathore (usr-mr-02)',
        area_name: 'Shahdol',
        visit_count: 0,
        batch_id: 'rb-shd-b01',
        batch_code: 'SHD-B01',
        batch_name: 'Shahdol - Budhar',
        created_at: new Date().toISOString(),
      },
      {
        id: 'loc-3',
        name: 'Standalone Kotma Clinic',
        clinic: 'Standalone Kotma Clinic',
        qualification: 'Registered Practice',
        specialization: 'General Practice',
        class: 'A',
        potential_score: 85,
        phone: '9999999993',
        address: 'Kotma Market',
        latitude: 23.21,
        longitude: 81.95,
        category: 'CLINIC',
        created_by: 'usr-mr-01',
        created_by_role: 'MR',
        created_by_name: 'Amar Dwivedi (usr-mr-01)',
        area_name: 'Kotma',
        visit_count: 0,
        created_at: new Date().toISOString(),
      },
      {
        id: 'loc-4',
        name: 'Custom Batch Hospital',
        clinic: 'Custom Batch Hospital',
        qualification: 'Hospital Facility',
        specialization: 'General Practice',
        class: 'A',
        potential_score: 85,
        phone: '9999999994',
        address: 'Shahdol Bypass',
        latitude: 23.31,
        longitude: 81.36,
        category: 'HOSPITAL',
        created_by: 'usr-admin-01',
        created_by_role: 'ADMIN',
        created_by_name: 'Owner (usr-admin-01)',
        area_name: 'Shahdol',
        visit_count: 0,
        batch_id: 'rb-custom-99',
        batch_code: 'CUST-99',
        batch_name: 'Custom Outstation Route',
        created_at: new Date().toISOString(),
      },
    ] as any[];

    db.savedLocations = seedLocations;
    (service as any).locations = [...seedLocations];
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('registers GET batch-summary before parameterized :id routes on LocationsController', () => {
    const methodNames = Object.getOwnPropertyNames(LocationsController.prototype).filter(
      (name) => name !== 'constructor',
    );
    const routes = methodNames.map((name) => ({
      name,
      path: Reflect.getMetadata(PATH_METADATA, LocationsController.prototype[name]),
    }));

    const batchSummaryIdx = routes.findIndex((r) => r.path === 'batch-summary');
    const firstParamIdx = routes.findIndex((r) => typeof r.path === 'string' && r.path.includes(':'));
    expect(batchSummaryIdx).toBeGreaterThanOrEqual(0);
    expect(firstParamIdx).toBeGreaterThan(batchSummaryIdx);
  });

  it('computes full batch summary for admin including zero-count batches, unassigned locations, and missing routeBatches', async () => {
    const summary = await service.getBatchSummary({ id: 'usr-admin-01', role: 'SUPER_ADMIN' });

    expect(summary.total).toBe(4);
    expect(summary.unassignedCount).toBe(1);
    expect(summary.batches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'rb-kot-b01',
          batch_code: 'KOT-B01',
          name: 'Kotma - Marwahi',
          hq_id: 'HQ-KOT-001',
          mr_id: 'usr-mr-01',
          count: 1,
        }),
        expect.objectContaining({
          id: 'rb-kot-b02',
          batch_code: 'KOT-B02',
          name: 'Kotma - Kelhari',
          hq_id: 'HQ-KOT-001',
          mr_id: 'usr-mr-01',
          count: 0,
        }),
        expect.objectContaining({
          id: 'rb-shd-b01',
          batch_code: 'SHD-B01',
          name: 'Shahdol - Budhar',
          hq_id: 'HQ-SHD-001',
          mr_id: 'usr-mr-02',
          count: 1,
        }),
        expect.objectContaining({
          id: 'rb-custom-99',
          batch_code: 'CUST-99',
          name: 'Custom Outstation Route',
          count: 1,
        }),
      ]),
    );
  });

  it('scopes getBatchSummary to MR HQ and excludes other HQs batches and locations', async () => {
    const summary = await service.getBatchSummary({
      id: 'usr-mr-01',
      role: 'MR',
      name: 'Amar Dwivedi',
      hq_id: 'HQ-KOT-001',
    });

    expect(summary.total).toBe(2);
    expect(summary.unassignedCount).toBe(1);
    expect(summary.batches.map((b) => b.id)).toEqual(['rb-kot-b01', 'rb-kot-b02']);
    expect(summary.batches.find((b) => b.id === 'rb-kot-b01')?.count).toBe(1);
    expect(summary.batches.find((b) => b.id === 'rb-kot-b02')?.count).toBe(0);
  });

  it('filters UNASSIGNED locations in getAllLocations while preserving HQ scope and category filters', async () => {
    const adminUnassigned = await service.getAllLocations(
      { id: 'usr-admin-01', role: 'ADMIN' },
      { batch_id: 'UNASSIGNED' },
    );
    expect(adminUnassigned.map((l) => l.id)).toEqual(['loc-3']);

    const mrUnassigned = await service.getAllLocations(
      { id: 'usr-mr-01', role: 'MR', name: 'Amar Dwivedi', hq_id: 'HQ-KOT-001' },
      { batch_id: 'UNASSIGNED' },
    );
    expect(mrUnassigned.map((l) => l.id)).toEqual(['loc-3']);

    const mrUnassignedPharmacy = await service.getAllLocations(
      { id: 'usr-mr-01', role: 'MR', name: 'Amar Dwivedi', hq_id: 'HQ-KOT-001' },
      { batch_id: 'UNASSIGNED', category: 'PHARMACY' },
    );
    expect(mrUnassignedPharmacy).toEqual([]);
  });

  it('serves GET /locations/batch-summary and GET /locations?batch_id=UNASSIGNED over HTTP', async () => {
    const summaryRes = await request(app.getHttpServer())
      .get('/locations/batch-summary')
      .set('x-user-id', 'usr-admin-01')
      .expect(200);

    expect(summaryRes.body.total).toBe(4);
    expect(summaryRes.body.unassignedCount).toBe(1);
    expect(summaryRes.body.batches.length).toBe(4);

    const mrSummaryRes = await request(app.getHttpServer())
      .get('/locations/batch-summary')
      .set('x-user-id', 'usr-mr-01')
      .expect(200);

    expect(mrSummaryRes.body.total).toBe(2);
    expect(mrSummaryRes.body.unassignedCount).toBe(1);
    expect(mrSummaryRes.body.batches.map((b: any) => b.id)).toEqual(['rb-kot-b01', 'rb-kot-b02']);

    const unassignedRes = await request(app.getHttpServer())
      .get('/locations?batch_id=UNASSIGNED')
      .set('x-user-id', 'usr-admin-01')
      .expect(200);

    expect(unassignedRes.body.map((l: any) => l.id)).toEqual(['loc-3']);
  });

  it('maintains parity between getBatchSummary and getAllLocations when membership relies on routeBatches.location_ids', async () => {
    const loc5 = {
      id: 'loc-5',
      name: 'Kelhari Rural Clinic',
      clinic: 'Kelhari Rural Clinic',
      qualification: 'Registered Practice',
      specialization: 'General Practice',
      class: 'A',
      potential_score: 80,
      phone: '9999999995',
      address: 'Kelhari Main',
      latitude: 23.25,
      longitude: 81.92,
      category: 'CLINIC',
      created_by: 'usr-mr-01',
      created_by_role: 'MR',
      created_by_name: 'Amar Dwivedi (usr-mr-01)',
      area_name: 'Kelhari',
      visit_count: 0,
      created_at: new Date().toISOString(),
    } as any;

    const loc6 = {
      id: 'loc-6',
      name: 'Transferred Kelhari Clinic',
      clinic: 'Transferred Kelhari Clinic',
      qualification: 'Registered Practice',
      specialization: 'General Practice',
      class: 'A',
      potential_score: 80,
      phone: '9999999996',
      address: 'Kelhari Bypass',
      latitude: 23.26,
      longitude: 81.93,
      category: 'CLINIC',
      created_by: 'usr-mr-01',
      created_by_role: 'MR',
      created_by_name: 'Amar Dwivedi (usr-mr-01)',
      area_name: 'Kelhari',
      visit_count: 0,
      batch_id: 'rb-kot-b02',
      batch_code: 'KOT-B02',
      batch_name: 'Kotma - Kelhari',
      created_at: new Date().toISOString(),
    } as any;

    // Link loc-5 solely via rb-kot-b02.location_ids, and simulate stale loc-6 entry in rb-kot-b01.location_ids
    db.routeBatches[0].location_ids.push('loc-6');
    db.routeBatches[1].location_ids.push('loc-5', 'loc-6');
    db.savedLocations.push(loc5, loc6);
    (service as any).locations.push(loc5, loc6);

    const mrUser = { id: 'usr-mr-01', role: 'MR', name: 'Amar Dwivedi', hq_id: 'HQ-KOT-001' };
    const summary = await service.getBatchSummary(mrUser);
    expect(summary.unassignedCount).toBe(1);
    expect(summary.batches.find((b) => b.id === 'rb-kot-b01')?.count).toBe(1);
    expect(summary.batches.find((b) => b.id === 'rb-kot-b02')?.count).toBe(2);

    const unassigned = await service.getAllLocations(mrUser, { batch_id: 'UNASSIGNED' });
    expect(unassigned.map((l) => l.id)).toEqual(['loc-3']);

    const b01 = await service.getAllLocations(mrUser, { batch_id: 'rb-kot-b01' });
    expect(b01.map((l) => l.id)).toEqual(['loc-1']);

    const b02ById = await service.getAllLocations(mrUser, { batch_id: 'rb-kot-b02' });
    expect(b02ById.map((l) => l.id)).toEqual(['loc-5', 'loc-6']);

    const b02ViaHttp = await request(app.getHttpServer())
      .get('/locations?batch_id=kot-b02')
      .set('x-user-id', 'usr-mr-01')
      .expect(200);
    expect(b02ViaHttp.body.map((l: any) => l.id)).toEqual(['loc-5', 'loc-6']);
  });
});
