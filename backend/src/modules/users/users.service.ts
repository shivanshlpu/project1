import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseService } from '../../database/database.service';
import {
  CreateUserDto,
  UpdateUserDto,
  AssignManagerDto,
  AssignTerritoryDto,
  UserFilterDto,
  ReportDeviceHealthDto,
} from './dto/users.dto';

@Injectable()
export class UsersService {
  constructor(private readonly db: DatabaseService) {}

  private revokeUserRefreshTokens(userId: string): void {
    for (const [rt, session] of this.db.refreshTokens.entries()) {
      if (session.userId === userId) {
        this.db.refreshTokens.delete(rt);
      }
    }
    this.db.fcmTokens.delete(userId);
  }

  async getUsers(filter: UserFilterDto) {
    return this.db.users
      .filter((u) => !u.deleted_at)
      .filter((u) => (filter.zone_id ? u.zone_id === filter.zone_id : true))
      .filter((u) => (filter.region_id ? u.region_id === filter.region_id : true))
      .filter((u) => (filter.area_id ? u.area_id === filter.area_id : true))
      .filter((u) => (filter.role ? u.role === filter.role : true))
      .filter((u) => (filter.status ? u.status === filter.status : true))
      .map(({ password_hash, ...userWithoutPassword }) => {
        const u = { ...userWithoutPassword } as any;
        const hqIdentifier = u.hq_id || u.hq_code || u.hq_name || u.area_id || u.zone_id || u.region_id;
        if (hqIdentifier) {
          const hq = this.db.findHeadquarter(hqIdentifier);
          if (hq) {
            u.hq_id = hq.id;
            u.hq_code = hq.code;
            u.hq_name = hq.name;
          }
        }
        if (!u.hq_id && u.area_id && u.area_id.startsWith('HQ-')) {
          u.hq_id = u.area_id;
        }
        if (!u.hq_code && u.zone_id) {
          u.hq_code = u.zone_id;
        }
        if (!u.hq_name && u.region_id) {
          u.hq_name = u.region_id;
        }
        u.assigned_territory = u.assigned_territory || u.territory || (u.hq_name ? `${u.hq_name} HQ Territory` : '');
        u.assigned_route_batches = u.assigned_route_batches || u.route_batches || [];
        return u;
      });
  }

  async getUserById(id: string) {
    const user = this.db.users.find((u) => u.id === id && !u.deleted_at);
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    const { password_hash, ...userWithoutPassword } = user;
    const u = { ...userWithoutPassword } as any;
    const hqIdentifier = u.hq_id || u.hq_code || u.hq_name || u.area_id || u.zone_id || u.region_id;
    if (hqIdentifier) {
      const hq = this.db.findHeadquarter(hqIdentifier);
      if (hq) {
        u.hq_id = hq.id;
        u.hq_code = hq.code;
        u.hq_name = hq.name;
      }
    }
    if (!u.hq_id && u.area_id && u.area_id.startsWith('HQ-')) {
      u.hq_id = u.area_id;
    }
    if (!u.hq_code && u.zone_id) {
      u.hq_code = u.zone_id;
    }
    if (!u.hq_name && u.region_id) {
      u.hq_name = u.region_id;
    }
    u.assigned_territory = u.assigned_territory || u.territory || (u.hq_name ? `${u.hq_name} HQ Territory` : '');
    u.assigned_route_batches = u.assigned_route_batches || u.route_batches || [];
    return u;
  }

  async createUser(dto: CreateUserDto, currentUser?: any) {
    // Role Hierarchy & Privilege Escalation Prevention (SEC-VULN-008)
    if (currentUser && currentUser.role !== 'SUPER_ADMIN') {
      if (currentUser.role === 'ADMIN') {
        if (dto.role === 'SUPER_ADMIN' || dto.role === 'ADMIN') {
          throw new ForbiddenException('Access denied: Admins cannot create ADMIN or SUPER_ADMIN accounts.');
        }
      } else {
        if (dto.role !== 'MR') {
          throw new ForbiddenException('Access denied: Managers can only create MR accounts.');
        }
      }
    }

    const existing = this.db.users.find(
      (u) =>
        (u.email.toLowerCase() === dto.email.toLowerCase() || u.phone === dto.phone) &&
        !u.deleted_at,
    );
    if (existing) {
      throw new ConflictException('User with this email or phone already exists');
    }

    const password_hash = await bcrypt.hash(dto.password, 10);
    const newUser: any = {
      id: `usr-${uuidv4().substring(0, 8)}`,
      name: dto.name,
      phone: dto.phone,
      email: dto.email.toLowerCase(),
      password_hash,
      role: dto.role,
      zone_id: dto.zone_id,
      region_id: dto.region_id,
      area_id: dto.area_id,
      hq_id: dto.hq_id,
      hq_code: dto.hq_code,
      hq_name: dto.hq_name,
      territory: dto.territory,
      assigned_territory: dto.assigned_territory || dto.territory,
      assigned_route_batches: dto.assigned_route_batches || dto.route_batches || [],
      route_batches: dto.assigned_route_batches || dto.route_batches || [],
      manager_id: dto.manager_id,
      status: 'ACTIVE' as const,
      biometric_enabled: !!dto.biometric_enabled,
      created_at: new Date().toISOString(),
    };

    const foundHq = this.db.findHeadquarter(dto.hq_id || dto.hq_name || dto.hq_code || dto.area_id || dto.zone_id || dto.region_id || '');
    if (foundHq) {
      newUser.hq_id = foundHq.id;
      newUser.hq_code = foundHq.code;
      newUser.hq_name = foundHq.name;
      newUser.area_id = foundHq.id;
      newUser.zone_id = foundHq.code;
      newUser.region_id = foundHq.name;
    } else {
      newUser.area_id = newUser.hq_id || dto.area_id;
      newUser.zone_id = newUser.hq_code || dto.zone_id;
      newUser.region_id = newUser.hq_name || dto.region_id;
    }
    if (!newUser.territory && newUser.hq_name) {
      newUser.territory = `${newUser.hq_name} HQ Territory`;
      newUser.assigned_territory = newUser.territory;
    }

    this.db.users.push(newUser);

    if (this.db.supabase?.isConnected) {
      const client = this.db.supabase.getClient();
      if (client) {
        try {
          await client.from('users').upsert({
            id: newUser.id,
            name: newUser.name,
            email: newUser.email,
            phone: newUser.phone,
            password_hash: newUser.password_hash,
            role: newUser.role,
            status: newUser.status,
            area_id: newUser.area_id || newUser.hq_id || null,
            zone_id: newUser.zone_id || newUser.hq_code || null,
            region_id: newUser.region_id || newUser.hq_name || null,
            biometric_enabled: newUser.biometric_enabled,
            created_at: newUser.created_at,
            updated_at: newUser.created_at,
          }, { onConflict: 'id' });
          this.db.persistToDisk();
        } catch (sbErr: any) {
          console.warn('[UsersService] Failed to insert user into Supabase:', sbErr?.message);
        }
      }
    }

    const { password_hash: _, ...userWithoutPassword } = newUser;
    return userWithoutPassword;
  }

  async updateUser(id: string, dto: UpdateUserDto, currentUser?: any) {
    const user = this.db.users.find((u) => u.id === id && !u.deleted_at);
    if (!user) throw new NotFoundException('User not found');

    // Role Hierarchy & Privilege Escalation Prevention (SEC-VULN-001)
    if (currentUser && currentUser.role !== 'SUPER_ADMIN') {
      if (user.role === 'SUPER_ADMIN') {
        throw new ForbiddenException('Access denied: Only SUPER_ADMIN can modify SUPER_ADMIN accounts.');
      }
      if (currentUser.role === 'MANAGER') {
        if (user.role !== 'MR') {
          throw new ForbiddenException('Access denied: Managers can only modify MR accounts.');
        }
        if (dto.status && currentUser.id === id) {
          throw new ForbiddenException('Access denied: Managers cannot change their own account status.');
        }
      }
    }

    if (dto.role) {
      if (currentUser && currentUser.role !== 'SUPER_ADMIN') {
        if (currentUser.role === 'ADMIN') {
          if (dto.role === 'SUPER_ADMIN' || dto.role === 'ADMIN' || user.role === 'ADMIN') {
            throw new ForbiddenException(
              'Access denied: Admins cannot assign ADMIN/SUPER_ADMIN roles or modify ADMIN/SUPER_ADMIN roles.',
            );
          }
        } else {
          throw new ForbiddenException('Access denied: Only Administrators can modify user roles.');
        }
      }
      user.role = dto.role;
    }

    // Secure Password Modification Check (SEC-VULN-001)
    if (dto.password && dto.password.trim()) {
      if (currentUser && currentUser.id === id) {
        if (!dto.current_password || !dto.current_password.trim()) {
          throw new BadRequestException('Current password is required to change your password.');
        }
        const matchesCurrent = user.password_hash
          ? await bcrypt.compare(dto.current_password.trim(), user.password_hash)
          : false;
        if (!matchesCurrent) {
          throw new ForbiddenException('Current password is incorrect.');
        }
      } else if (currentUser && currentUser.role !== 'SUPER_ADMIN') {
        if (currentUser.role === 'ADMIN') {
          if (user.role === 'SUPER_ADMIN' || user.role === 'ADMIN') {
            throw new ForbiddenException('Access denied: Admins cannot reset password for ADMIN or SUPER_ADMIN accounts.');
          }
        } else {
          throw new ForbiddenException('Access denied: You do not have permission to reset passwords for other accounts.');
        }
      }
      user.password_hash = await bcrypt.hash(dto.password.trim(), 10);
    }

    if (dto.name) user.name = dto.name;
    if (dto.phone) user.phone = dto.phone;
    if (dto.email) user.email = dto.email.toLowerCase();
    if (dto.status) user.status = dto.status;
    if (dto.area_id) user.area_id = dto.area_id;
    if (dto.hq_id || dto.hq_name || dto.hq_code || dto.area_id || dto.zone_id || dto.region_id) {
      const foundHq = this.db.findHeadquarter(dto.hq_id || dto.hq_name || dto.hq_code || dto.area_id || dto.zone_id || dto.region_id || '');
      if (foundHq) {
        user.hq_id = foundHq.id;
        user.hq_code = foundHq.code;
        user.hq_name = foundHq.name;
        user.area_id = foundHq.id;
        user.zone_id = foundHq.code;
        user.region_id = foundHq.name;
      } else {
        if (dto.hq_id) user.hq_id = dto.hq_id;
        if (dto.hq_code) user.hq_code = dto.hq_code;
        if (dto.hq_name) user.hq_name = dto.hq_name;
        if (dto.area_id) user.area_id = dto.area_id;
        if (dto.zone_id) user.zone_id = dto.zone_id;
        if (dto.region_id) user.region_id = dto.region_id;
      }
      if (user.hq_name && (!user.territory || user.territory.includes('HQ Territory'))) {
        user.territory = `${user.hq_name} HQ Territory`;
        user.assigned_territory = user.territory;
      }
    }
    if (dto.territory) user.territory = dto.territory;
    if (dto.assigned_territory) user.assigned_territory = dto.assigned_territory;
    if (dto.assigned_route_batches !== undefined) {
      user.assigned_route_batches = dto.assigned_route_batches;
      user.route_batches = dto.assigned_route_batches;
    }
    if (dto.route_batches !== undefined) {
      user.route_batches = dto.route_batches;
      user.assigned_route_batches = dto.route_batches;
    }
    if (dto.biometric_enabled !== undefined) user.biometric_enabled = dto.biometric_enabled;

    // Password hash already updated and validated above

    // Keep in-memory admin aliases synchronized if admin profile changed
    if (user.id === 'usr-admin-01' || user.id === 'usr-admin-owner') {
      for (const otherAdmin of this.db.users) {
        if (otherAdmin.id === 'usr-admin-01' || otherAdmin.id === 'usr-admin-owner') {
          otherAdmin.name = user.name;
          otherAdmin.phone = user.phone;
          otherAdmin.email = user.email;
          if (user.password_hash) otherAdmin.password_hash = user.password_hash;
        }
      }
    }

    // Always synchronize updated user properties to Supabase
    if (this.db.supabase) {
      if (!this.db.supabase.isConnected) {
        await this.db.supabase.initializeClient();
      }
      const client = this.db.supabase.getClient();
      if (client) {
        try {
          const updatePayload: any = {
            id: user.id,
            name: user.name,
            phone: user.phone,
            email: user.email,
            role: user.role,
            status: user.status === 'INACTIVE' ? 'SUSPENDED' : (user.status || 'ACTIVE'),
            area_id: user.area_id || user.hq_id || null,
            zone_id: user.zone_id || user.hq_code || null,
            region_id: user.region_id || user.hq_name || null,
            updated_at: new Date().toISOString(),
          };
          this.db.persistToDisk();
          if (user.password_hash) updatePayload.password_hash = user.password_hash;
          if (user.biometric_enabled !== undefined) updatePayload.biometric_enabled = user.biometric_enabled;

          const { error: upErr } = await client.from('users').upsert(updatePayload, { onConflict: 'id' });
          if (upErr) {
            console.warn(`[UsersService] Failed to sync updated user ${user.id} to Supabase:`, upErr.message);
          } else {
            console.log(`[UsersService] Synced updated user ${user.id} (${user.name}) to Supabase successfully.`);
          }
        } catch (sbErr: any) {
          console.warn('[UsersService] Supabase user sync error:', sbErr?.message);
        }
      }
    }

    await this.db.flushToDisk();

    const { password_hash: _, ...userWithoutPassword } = user;
    return userWithoutPassword;
  }

  async deleteUser(id: string, currentUser?: any) {
    const userIndex = this.db.users.findIndex((u) => u.id === id);
    if (userIndex === -1) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    const deletedUser = this.db.users[userIndex];
    if (currentUser && currentUser.role !== 'SUPER_ADMIN') {
      if (deletedUser.role === 'SUPER_ADMIN' || deletedUser.role === 'ADMIN') {
        throw new ForbiddenException('Access denied: Only SUPER_ADMIN can delete ADMIN or SUPER_ADMIN accounts.');
      }
      if (currentUser.id === id) {
        throw new ForbiddenException('Access denied: You cannot delete your own account.');
      }
    }
    this.db.users = this.db.users.filter((u) => u.id !== id);

    // Reset manager reference if this user was a manager
    for (const u of this.db.users) {
      if (u.manager_id === id) {
        u.manager_id = undefined;
      }
    }

    // Delete directly from Supabase
    if (this.db.supabase) {
      if (!this.db.supabase.isConnected) {
        await this.db.supabase.initializeClient();
      }
      const client = this.db.supabase.getClient();
      if (client) {
        try {
          const { error: delErr } = await client.from('users').delete().eq('id', id);
          if (delErr) {
            console.warn(`[UsersService] Supabase delete warning for ${id}:`, delErr.message);
          } else {
            console.log(`[UsersService] Permanently deleted user ${id} from Supabase.`);
          }
        } catch (sbErr: any) {
          console.warn('[UsersService] Supabase delete user error:', sbErr?.message);
        }
      }
    }

    // Cascade delete all associated data for this user across all in-memory collections
    this.db.tasks = this.db.tasks.filter((t) => t.assigned_mr_id !== id && t.created_by !== id);
    this.db.taskAssignments = this.db.taskAssignments.filter((ta) => ta.mr_id !== id);
    this.db.locationVerifications = this.db.locationVerifications.filter((lv) => lv.user_id !== id);
    this.db.attendance = this.db.attendance.filter((a) => a.user_id !== id);

    const userVisitIds = new Set(this.db.doctorVisits.filter((dv) => dv.mr_id === id).map((dv) => dv.id));
    this.db.doctorVisits = this.db.doctorVisits.filter((dv) => dv.mr_id !== id);
    this.db.visitDetails = this.db.visitDetails.filter((vd) => !userVisitIds.has(vd.visit_id));

    const userDcrIds = new Set(this.db.dcrList.filter((dcr) => dcr.mr_id === id).map((dcr) => dcr.id));
    this.db.dcrList = this.db.dcrList.filter((dcr) => dcr.mr_id !== id);
    this.db.dcrItems = this.db.dcrItems.filter((item) => !userDcrIds.has(item.dcr_id));
    this.db.expenses = this.db.expenses.filter((e) => e.mr_id !== id);
    this.db.leaveRequests = this.db.leaveRequests.filter((lr) => lr.mr_id !== id);
    this.db.leaveQuotas = this.db.leaveQuotas.filter((lq) => lq.mr_id !== id);
    this.db.tourPlans = this.db.tourPlans.filter((tp) => tp.mr_id !== id);
    this.db.monthlyTourPlans = this.db.monthlyTourPlans.filter((mtp) => mtp.mr_id !== id);
    this.db.deviceAuthorizations = this.db.deviceAuthorizations.filter((da) => da.user_id !== id);
    this.revokeUserRefreshTokens(id);
    this.db.rewardClaims = this.db.rewardClaims.filter((rc) => rc.mr_id !== id);
    this.db.notifications = this.db.notifications.filter((n) => n.user_id !== id);

    this.db.persistToDisk();

    // Supabase cascade cleanup
    if (this.db.supabase && this.db.supabase.isConnected) {
      try {
        const client = this.db.supabase.getClient();
        if (client) {
          await client.from('tasks').delete().or(`assigned_mr_id.eq.${id},created_by.eq.${id}`);
          await client.from('attendance').delete().eq('user_id', id);
          await client.from('leave_requests').delete().eq('mr_id', id);
          await client.from('doctor_visits').delete().eq('mr_id', id);
          await client.from('device_authorizations').delete().eq('user_id', id);
          await client.from('users').delete().eq('id', id);
        }
      } catch (err: any) {
        console.warn(`[UsersService] Supabase cascade delete notice for ${id}:`, err?.message);
      }
    }

    return {
      success: true,
      message: `Employee ${deletedUser.name} (${id}) and all associated records deleted successfully.`,
      id,
    };
  }

  async deactivateUser(id: string, currentUser?: any) {
    const user = this.db.users.find((u) => u.id === id && !u.deleted_at);
    if (!user) throw new NotFoundException('User not found');

    if (currentUser && currentUser.role !== 'SUPER_ADMIN') {
      if (user.role === 'SUPER_ADMIN' || user.role === 'ADMIN') {
        throw new ForbiddenException('Access denied: Only SUPER_ADMIN can deactivate ADMIN or SUPER_ADMIN accounts.');
      }
    }

    user.status = 'INACTIVE';
    user.logged_out = true;
    user.deleted_at = new Date().toISOString(); // Soft-delete per Section 2
    this.revokeUserRefreshTokens(user.id);
    this.db.persistToDisk();
    if (this.db.supabase?.isConnected) {
      await this.db.supabase.upsertUser({
        id: user.id,
        email: user.email,
        status: 'SUSPENDED',
      });
    }
    return { message: 'User deactivated and soft-deleted successfully' };
  }

  async assignManager(id: string, dto: AssignManagerDto, currentUser?: any) {
    const user = this.db.users.find((u) => u.id === id && !u.deleted_at);
    if (!user) throw new NotFoundException('User not found');

    if (currentUser && currentUser.role !== 'SUPER_ADMIN' && user.role === 'SUPER_ADMIN') {
      throw new ForbiddenException('Access denied: Only SUPER_ADMIN can reassign SUPER_ADMIN accounts.');
    }

    const manager = this.db.users.find(
      (u) => u.id === dto.manager_id && u.role === 'MANAGER' && !u.deleted_at,
    );
    if (!manager) throw new NotFoundException('Manager user not found');

    user.manager_id = dto.manager_id;
    this.db.persistToDisk();
    return { message: 'Manager assigned successfully', user_id: id, manager_id: dto.manager_id };
  }

  async assignTerritory(id: string, dto: AssignTerritoryDto, currentUser?: any) {
    const user = this.db.users.find((u) => u.id === id && !u.deleted_at);
    if (!user) throw new NotFoundException('User not found');

    if (currentUser && currentUser.role !== 'SUPER_ADMIN') {
      if (user.role === 'SUPER_ADMIN') {
        throw new ForbiddenException('Access denied: Only SUPER_ADMIN can update SUPER_ADMIN territory.');
      }
      if (currentUser.role === 'MANAGER' && user.role !== 'MR') {
        throw new ForbiddenException('Access denied: Managers can only assign territories to MR accounts.');
      }
    }

    user.area_id = dto.area_id;
    if (dto.region_id) user.region_id = dto.region_id;
    if (dto.zone_id) user.zone_id = dto.zone_id;

    if (user.role === 'MR') {
      this.db.territories.push({
        id: `terr-${uuidv4().substring(0, 8)}`,
        area_id: dto.area_id,
        mr_user_id: user.id,
      });
    }

    this.db.persistToDisk();
    return { message: 'Territory assigned successfully', user_id: id, area_id: dto.area_id };
  }

  async resetDeviceBinding(id: string, currentUser?: any) {
    const user = this.db.users.find((u) => u.id === id && !u.deleted_at);
    if (!user) throw new NotFoundException('User not found');

    if (currentUser && currentUser.role !== 'SUPER_ADMIN') {
      if (user.role === 'SUPER_ADMIN') {
        throw new ForbiddenException('Access denied: Only SUPER_ADMIN can reset device locks on SUPER_ADMIN accounts.');
      }
      if (currentUser.role === 'MANAGER' && user.role === 'ADMIN') {
        throw new ForbiddenException('Access denied: Managers cannot reset device locks for Admin accounts.');
      }
    }

    const previousDevice = user.device_model || user.device_id || 'None';
    user.device_id = undefined;
    user.device_model = undefined;
    user.device_bound_at = undefined;
    user.device_security_status = undefined;
    user.device_security_flags = [];
    user.device_developer_mode = false;
    user.device_adb_enabled = false;
    user.device_mock_gps = false;
    user.device_rooted = false;
    user.device_security_checked_at = undefined;
    user.device_last_camera_error = undefined;
    user.device_last_camera_error_at = undefined;
    user.requires_device_otp_on_login = true;
    user.logged_out = true;

    // Invalidate any pending or stored device authorizations and refresh tokens for this employee
    this.db.deviceAuthorizations = this.db.deviceAuthorizations.filter(
      (r) => r.user_id !== user.id,
    );
    this.revokeUserRefreshTokens(user.id);

    this.db.persistToDisk();

    if (this.db.supabase) {
      if (!this.db.supabase.isConnected) {
        await this.db.supabase.initializeClient();
      }
      await this.db.supabase.upsertUser({
        id: user.id,
        email: user.email,
        device_id: null,
        device_model: null,
        device_bound_at: null,
      });
    }

    await this.db.persistUserDeviceSecurity(user.id, {
      device_security_status: null,
      device_security_flags: [],
      device_developer_mode: false,
      device_adb_enabled: false,
      device_mock_gps: false,
      device_rooted: false,
      device_security_checked_at: null,
      device_last_camera_error: null,
      device_last_camera_error_at: null,
    });

    return {
      success: true,
      message: `Device binding successfully reset for ${user.name}. The user can now pair a new designated phone on their next login.`,
      user_id: id,
      previous_device: previousDevice,
    };
  }

  async reportDeviceHealth(userId: string, dto: ReportDeviceHealthDto) {
    const user = this.db.users.find((u) => u.id === userId && !u.deleted_at);
    if (!user) {
      throw new NotFoundException(`User with ID ${userId} not found`);
    }

    const now = new Date().toISOString();
    const persistPayload: Record<string, any> = {};

    const hasSecurityCheck =
      dto.developer_mode !== undefined ||
      dto.adb_enabled !== undefined ||
      dto.is_mocked_gps !== undefined ||
      dto.is_rooted !== undefined;

    if (hasSecurityCheck) {
      const devMode = Boolean(dto.developer_mode);
      const adb = Boolean(dto.adb_enabled);
      const mockGps = Boolean(dto.is_mocked_gps);
      const rooted = Boolean(dto.is_rooted);

      // Derive flags purely from authoritative boolean fields (ignore spoofed client flags array)
      const flagSet = new Set<string>();
      if (devMode) flagSet.add('DEVELOPER_MODE');
      if (adb) flagSet.add('USB_DEBUGGING');
      if (mockGps) flagSet.add('FAKE_GPS');
      if (rooted) flagSet.add('ROOTED_DEVICE');
      if (user.device_last_camera_error && !dto.clear_camera_error) flagSet.add('CAMERA_ERROR');

      const computedStatus: 'VERIFIED' | 'WARNING' | 'CRITICAL' =
        mockGps || rooted
          ? 'CRITICAL'
          : devMode || adb
          ? 'WARNING'
          : 'VERIFIED';

      user.device_developer_mode = devMode;
      user.device_adb_enabled = adb;
      user.device_mock_gps = mockGps;
      user.device_rooted = rooted;
      user.device_security_flags = Array.from(flagSet);
      user.device_security_status = computedStatus;
      user.device_security_checked_at = dto.checked_at || now;

      persistPayload.device_developer_mode = devMode;
      persistPayload.device_adb_enabled = adb;
      persistPayload.device_mock_gps = mockGps;
      persistPayload.device_rooted = rooted;
      persistPayload.device_security_flags = user.device_security_flags;
      persistPayload.device_security_status = computedStatus;
      persistPayload.device_security_checked_at = user.device_security_checked_at;
    }

    const hasCameraError = typeof dto.camera_error === 'string' && dto.camera_error.trim().length > 0;
    if (dto.clear_camera_error && !hasCameraError) {
      if (user.device_last_camera_error || user.device_security_flags?.includes('CAMERA_ERROR')) {
        user.device_last_camera_error = undefined;
        user.device_last_camera_error_at = undefined;
        user.device_security_flags = (user.device_security_flags || []).filter((f) => f !== 'CAMERA_ERROR');
        persistPayload.device_last_camera_error = null;
        persistPayload.device_last_camera_error_at = null;
        persistPayload.device_security_flags = user.device_security_flags;
      }
    } else if (hasCameraError) {
      user.device_last_camera_error = dto.camera_error!.trim().slice(0, 500);
      user.device_last_camera_error_at = dto.camera_error_at || now;
      const flags = new Set(user.device_security_flags || []);
      flags.add('CAMERA_ERROR');
      user.device_security_flags = Array.from(flags);

      persistPayload.device_last_camera_error = user.device_last_camera_error;
      persistPayload.device_last_camera_error_at = user.device_last_camera_error_at;
      persistPayload.device_security_flags = user.device_security_flags;
    }

    let deviceModelToPersist: string | undefined;
    if (dto.device_model && dto.device_model.trim() && !user.device_model) {
      user.device_model = dto.device_model.trim().slice(0, 160);
      deviceModelToPersist = user.device_model;
    }

    if (Object.keys(persistPayload).length > 0 || deviceModelToPersist) {
      this.db.persistToDisk();
      if (Object.keys(persistPayload).length > 0) {
        this.db.persistUserDeviceSecurity(user.id, persistPayload).catch(() => {});
      }
      if (deviceModelToPersist) {
        this.db.persistUserDeviceModel(user.id, deviceModelToPersist).catch(() => {});
      }
    }

    return {
      ok: true,
      device_security_status: user.device_security_status || 'VERIFIED',
      device_security_flags: user.device_security_flags || [],
    };
  }
}
