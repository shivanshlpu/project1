import {
  IsString,
  IsNotEmpty,
  IsEmail,
  IsOptional,
  IsEnum,
  IsBoolean,
  IsArray,
  ArrayMaxSize,
  IsISO8601,
  MaxLength,
} from 'class-validator';

export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  phone: string;

  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  password: string;

  @IsEnum(['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'MR'])
  role: 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER' | 'MR';

  @IsString()
  @IsOptional()
  zone_id?: string;

  @IsString()
  @IsOptional()
  region_id?: string;

  @IsString()
  @IsOptional()
  area_id?: string;

  @IsString()
  @IsOptional()
  manager_id?: string;

  @IsString()
  @IsOptional()
  hq_id?: string;

  @IsString()
  @IsOptional()
  hq_code?: string;

  @IsString()
  @IsOptional()
  hq_name?: string;

  @IsString()
  @IsOptional()
  territory?: string;

  @IsString()
  @IsOptional()
  assigned_territory?: string;

  @IsOptional()
  assigned_route_batches?: string[];

  @IsOptional()
  route_batches?: string[];

  @IsBoolean()
  @IsOptional()
  biometric_enabled?: boolean;
}

export class UpdateUserDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsEmail()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  password?: string;

  @IsString()
  @IsOptional()
  current_password?: string;

  @IsEnum(['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'MR'])
  @IsOptional()
  role?: 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER' | 'MR';

  @IsEnum(['ACTIVE', 'INACTIVE'])
  @IsOptional()
  status?: 'ACTIVE' | 'INACTIVE';

  @IsString()
  @IsOptional()
  hq_id?: string;

  @IsString()
  @IsOptional()
  hq_code?: string;

  @IsString()
  @IsOptional()
  hq_name?: string;

  @IsString()
  @IsOptional()
  area_id?: string;

  @IsString()
  @IsOptional()
  zone_id?: string;

  @IsString()
  @IsOptional()
  region_id?: string;

  @IsString()
  @IsOptional()
  territory?: string;

  @IsString()
  @IsOptional()
  assigned_territory?: string;

  @IsOptional()
  assigned_route_batches?: string[];

  @IsOptional()
  route_batches?: string[];

  @IsBoolean()
  @IsOptional()
  biometric_enabled?: boolean;
}

export class AssignManagerDto {
  @IsString()
  @IsNotEmpty()
  manager_id: string;
}

export class AssignTerritoryDto {
  @IsString()
  @IsOptional()
  zone_id?: string;

  @IsString()
  @IsOptional()
  region_id?: string;

  @IsString()
  @IsNotEmpty()
  area_id: string;
}

export class UserFilterDto {
  zone_id?: string;
  region_id?: string;
  area_id?: string;
  role?: string;
  status?: string;
}

export class ReportDeviceHealthDto {
  @IsBoolean()
  @IsOptional()
  developer_mode?: boolean;

  @IsBoolean()
  @IsOptional()
  adb_enabled?: boolean;

  @IsBoolean()
  @IsOptional()
  is_mocked_gps?: boolean;

  @IsBoolean()
  @IsOptional()
  is_rooted?: boolean;

  @IsBoolean()
  @IsOptional()
  is_emulator?: boolean;

  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @IsOptional()
  flags?: string[];

  @IsEnum(['VERIFIED', 'WARNING', 'CRITICAL'])
  @IsOptional()
  status?: 'VERIFIED' | 'WARNING' | 'CRITICAL';

  @IsString()
  @MaxLength(160)
  @IsOptional()
  device_model?: string;

  @IsString()
  @MaxLength(80)
  @IsOptional()
  os_version?: string;

  @IsISO8601()
  @MaxLength(64)
  @IsOptional()
  checked_at?: string;

  @IsString()
  @MaxLength(500)
  @IsOptional()
  camera_error?: string;

  @IsISO8601()
  @MaxLength(64)
  @IsOptional()
  camera_error_at?: string;

  @IsBoolean()
  @IsOptional()
  clear_camera_error?: boolean;
}
