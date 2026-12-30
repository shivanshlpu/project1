import {
  IsNumber,
  Min,
  Max,
  IsOptional,
  IsString,
  IsEnum,
} from 'class-validator';

export class CheckInDto {
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude: number;

  @IsNumber()
  @IsOptional()
  gps_accuracy_m?: number;

  @IsString()
  @IsOptional()
  check_in_photo?: string;

  @IsString()
  @IsOptional()
  location_name?: string;

  @IsString()
  @IsOptional()
  photo_key?: string;

  @IsString()
  @IsOptional()
  punch_out_photo_key?: string;

  @IsEnum(['CAMERA', 'GALLERY'])
  @IsOptional()
  photo_source?: 'CAMERA' | 'GALLERY';

  @IsOptional()
  is_mocked?: boolean;

  @IsOptional()
  developer_mode?: boolean;

  @IsString()
  @IsOptional()
  hq_id?: string;

  @IsString()
  @IsOptional()
  check_in_at?: string;
}

export class CheckOutDto {
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude: number;

  @IsNumber()
  @IsOptional()
  gps_accuracy_m?: number;

  @IsString()
  @IsOptional()
  photo_key?: string;

  @IsString()
  @IsOptional()
  punch_out_photo_key?: string;

  @IsEnum(['CAMERA', 'GALLERY'])
  @IsOptional()
  photo_source?: 'CAMERA' | 'GALLERY';

  @IsOptional()
  is_mocked?: boolean;

  @IsOptional()
  developer_mode?: boolean;

  @IsString()
  @IsOptional()
  check_out_at?: string;
}

export class AttendanceFilterDto {
  @IsString()
  @IsOptional()
  user_id?: string;

  @IsString()
  @IsOptional()
  mr_id?: string;

  @IsString()
  @IsOptional()
  startDate?: string;

  @IsString()
  @IsOptional()
  date_from?: string;

  @IsString()
  @IsOptional()
  endDate?: string;

  @IsString()
  @IsOptional()
  date_to?: string;

  @IsString()
  @IsOptional()
  month?: string;

  @IsString()
  @IsOptional()
  hq_id?: string;

  @IsString()
  @IsOptional()
  status?: string;

  @IsString()
  @IsOptional()
  is_late?: string; 

  @IsString()
  @IsOptional()
  is_early?: string; 

  @IsString()
  @IsOptional()
  missing_punchout?: string; 

  @IsString()
  @IsOptional()
  is_missing_punchout?: string; 

  @IsString()
  @IsOptional()
  suspicious?: string; 

  @IsString()
  @IsOptional()
  is_suspicious?: string; 
}

export class UpdateAttendanceSettingsDto {
  @IsString()
  @IsOptional()
  expected_punch_in_time?: string; 

  @IsNumber()
  @IsOptional()
  @Min(0)
  allowed_punch_in_window_minutes?: number; 

  @IsString()
  @IsOptional()
  expected_punch_out_time?: string; 

  @IsNumber()
  @IsOptional()
  @Min(0)
  allowed_punch_out_window_minutes?: number; 

  @IsNumber()
  @IsOptional()
  @Min(0)
  reimbursement_rate_per_km?: number; 
}
