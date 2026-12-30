import { Test, TestingModule } from '@nestjs/testing';
import { AttendanceService } from './attendance.service';
import { AttendanceFilterDto } from './dto/attendance.dto';
import { DatabaseModule } from '../../database/database.module';
import { DatabaseService } from '../../database/database.service';
import { ConflictException, BadRequestException, ValidationPipe } from '@nestjs/common';

describe('Attendance (Node 5 DoD Verification)', () => {
  let service: AttendanceService;
  let db: DatabaseService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [DatabaseModule],
      providers: [AttendanceService],
    }).compile();

    service = module.get<AttendanceService>(AttendanceService);
    db = module.get<DatabaseService>(DatabaseService);
    await db.onModuleInit();
    db.attendance = [];
  });

  it('should record check-in with coordinates', async () => {
    const res = await service.checkIn('usr-mr-01', {
      latitude: 28.5245,
      longitude: 77.2066,
    });

    expect(res.attendance).toBeDefined();
    expect(res.attendance.check_in_lat).toBe(28.5245);
    expect(res.attendance.check_in_lng).toBe(77.2066);
    expect(res.attendance.status).toBeDefined();
  });

  it('should prevent duplicate check-in on the same day', async () => {
    await service.checkIn('usr-mr-01', {
      latitude: 28.5245,
      longitude: 77.2066,
    });
    const res = await service.checkIn('usr-mr-01', {
      latitude: 28.5245,
      longitude: 77.2066,
    });
    expect(res.message).toContain('already recorded');
  });

  it('should record check-out with coordinates', async () => {
    await service.checkIn('usr-mr-01', {
      latitude: 28.5245,
      longitude: 77.2066,
    });

    const res = await service.checkOut('usr-mr-01', {
      latitude: 28.5300,
      longitude: 77.2100,
    });

    expect(res.attendance.check_out_at).toBeDefined();
    expect(res.attendance.check_out_lat).toBe(28.5300);
  });

  it('should reject check-out if user has not checked in today', async () => {
    await expect(
      service.checkOut('usr-mr-not-checked-in', {
        latitude: 28.53,
        longitude: 77.21,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('filters getAdminAttendance by month (YYYY-MM) alongside startDate/endDate and preserves month in ValidationPipe', async () => {
    db.attendance = [
      {
        id: 'att-nov',
        user_id: 'usr-mr-01',
        date: '2026-11-28',
        check_in_at: '2026-11-28T09:00:00.000Z',
        check_out_at: '2026-11-28T18:00:00.000Z',
        check_in_lat: 23.2,
        check_in_lng: 81.9,
        status: 'PRESENT',
      } as any,
      {
        id: 'att-dec-05',
        user_id: 'usr-mr-01',
        date: '2026-12-05',
        check_in_at: '2026-12-05T09:00:00.000Z',
        check_out_at: '2026-12-05T18:00:00.000Z',
        check_in_lat: 23.2,
        check_in_lng: 81.9,
        status: 'PRESENT',
      } as any,
      {
        id: 'att-dec-15',
        user_id: 'usr-mr-01',
        date: '2026-12-15',
        check_in_at: '2026-12-15T09:00:00.000Z',
        check_out_at: '2026-12-15T18:00:00.000Z',
        check_in_lat: 23.2,
        check_in_lng: 81.9,
        status: 'PRESENT',
      } as any,
    ];

    const decOnly = await service.getAdminAttendance({ month: '2026-12' });
    expect(decOnly.map((r) => r.id)).toEqual(['att-dec-15', 'att-dec-05']);

    const decRange = await service.getAdminAttendance({
      month: '2026-12',
      startDate: '2026-12-10',
      endDate: '2026-12-20',
    });
    expect(decRange.map((r) => r.id)).toEqual(['att-dec-15']);

    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const dto = await pipe.transform(
      { month: '2026-12', startDate: '2026-12-01' },
      { type: 'query', metatype: AttendanceFilterDto },
    );
    expect(dto.month).toBe('2026-12');
  });
});
