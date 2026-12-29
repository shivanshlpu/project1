import { Test, TestingModule } from '@nestjs/testing';
import { UsersService } from './users.service';
import { TerritoriesService } from '../territories/territories.service';
import { DatabaseModule } from '../../database/database.module';
import { DatabaseService } from '../../database/database.service';

describe('Users & Territories (Node 3 DoD Verification)', () => {
  let usersService: UsersService;
  let territoriesService: TerritoriesService;
  let db: DatabaseService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [DatabaseModule],
      providers: [UsersService, TerritoriesService],
    }).compile();

    usersService = module.get<UsersService>(UsersService);
    territoriesService = module.get<TerritoriesService>(TerritoriesService);
    db = module.get<DatabaseService>(DatabaseService);
    await db.onModuleInit();
  });

  it('should create zone, region, and area hierarchy', async () => {
    const zone = await territoriesService.createZone({ name: 'West Zone' });
    expect(zone.id).toBeDefined();

    const region = await territoriesService.createRegion({
      zone_id: zone.id,
      name: 'Mumbai Metro',
    });
    expect(region.zone_id).toBe(zone.id);

    const area = await territoriesService.createArea({
      region_id: region.id,
      name: 'South Mumbai',
    });
    expect(area.region_id).toBe(region.id);
  });

  it('should create user, list with territory filter, and assign territory', async () => {
    const newUser = await usersService.createUser({
      name: 'Vikram Singh',
      phone: '9988776655',
      email: 'vikram.singh@ahtri.com',
      password: 'Password@123',
      role: 'MR',
      area_id: 'area-sdelhi-1',
    });

    expect(newUser.id).toBeDefined();
    expect(newUser.name).toBe('Vikram Singh');

    const filtered = await usersService.getUsers({ area_id: 'area-sdelhi-1', role: 'MR' });
    expect(filtered.some((u) => u.id === newUser.id)).toBe(true);
  });

  it('should soft-delete user on deactivation', async () => {
    const user = await usersService.createUser({
      name: 'Test Deactivate',
      phone: '9123456780',
      email: 'deactivate@ahtri.com',
      password: 'Password@123',
      role: 'MR',
    });

    await usersService.deactivateUser(user.id);

    
    const activeList = await usersService.getUsers({});
    expect(activeList.find((u) => u.id === user.id)).toBeUndefined();

    
    const dbRecord = db.users.find((u) => u.id === user.id);
    expect(dbRecord?.status).toBe('INACTIVE');
    expect(dbRecord?.deleted_at).toBeDefined();
  });

  it('reports, derives, persists, and clears device security and camera errors cleanly', async () => {
    const user = await usersService.createUser({
      name: 'Aman Security Test',
      phone: '9123456789',
      email: 'aman.sec@ahtri.com',
      password: 'Password@123',
      role: 'MR',
    });

    // Spoofed flags without matching booleans must be ignored
    const res1 = await usersService.reportDeviceHealth(user.id, {
      developer_mode: true,
      is_mocked_gps: false,
      flags: ['FAKE_GPS', 'DEVELOPER_MODE'],
      device_model: 'Redmi Note 12',
    });
    expect(res1.device_security_status).toBe('WARNING');
    expect(res1.device_security_flags).toEqual(['DEVELOPER_MODE']);

    await usersService.reportDeviceHealth(user.id, {
      camera_error: '[CAMERA_START_TIMEOUT] did not start in 7s',
    });
    const afterCamErr = await usersService.getUserById(user.id);
    expect(afterCamErr.device_security_flags).toContain('CAMERA_ERROR');
    expect(afterCamErr.device_last_camera_error).toContain('CAMERA_START_TIMEOUT');

    // Clear camera error once camera recovers
    await usersService.reportDeviceHealth(user.id, { clear_camera_error: true });
    const afterClear = await usersService.getUserById(user.id);
    expect(afterClear.device_last_camera_error).toBeUndefined();
    expect(afterClear.device_security_flags).not.toContain('CAMERA_ERROR');

    // Device reset clears old device-specific security flags too
    await usersService.resetDeviceBinding(user.id, { id: 'usr-admin-01', role: 'SUPER_ADMIN' });
    const afterReset = await usersService.getUserById(user.id);
    expect(afterReset.device_security_flags).toEqual([]);
    expect(afterReset.device_developer_mode).toBe(false);
  });
});
