-- ==============================================================================
-- AHTRI Field Force Automation (FFA) - Complete Supabase PostgreSQL Schema
-- Run this script in the Supabase SQL Editor (Dashboard > SQL Editor > New query)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ==============================================================================
-- 1. USERS & ACCESS CONTROL
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.users (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  phone VARCHAR(20) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(50) NOT NULL DEFAULT 'MR' CHECK (
    role IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'MR')
  ),
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'PENDING')),
  zone_id VARCHAR(64),
  region_id VARCHAR(64),
  area_id VARCHAR(64),
  manager_id VARCHAR(64),
  device_id VARCHAR(128),
  device_model VARCHAR(128),
  device_bound_at TIMESTAMPTZ,
  biometric_enabled BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- 2. SAVED LOCATIONS (Clinics, Hospitals, Pharmacies)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.saved_locations (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  address TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  geofence_radius_m INT NOT NULL DEFAULT 50,
  category VARCHAR(50) DEFAULT 'CLINIC',
  contact_person VARCHAR(255),
  contact_phone VARCHAR(50),
  created_by VARCHAR(64),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- 3. DOCTORS DIRECTORY
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.doctors (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  specialty VARCHAR(100) NOT NULL,
  qualification VARCHAR(100),
  clinic_name VARCHAR(255),
  phone VARCHAR(20),
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  address TEXT,
  visiting_hours VARCHAR(100),
  priority VARCHAR(20) DEFAULT 'CORE',
  assigned_mr_id VARCHAR(64),
  assigned_mr_name VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- 4. TASKS & FIELD CALLS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.tasks (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  assigned_mr_id VARCHAR(64),
  assigned_mr_name VARCHAR(255),
  created_by VARCHAR(64),
  date VARCHAR(50) NOT NULL,
  time VARCHAR(50),
  location_name VARCHAR(255),
  address TEXT,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  geofence_radius_m INT DEFAULT 50,
  status VARCHAR(50) DEFAULT 'ASSIGNED' CHECK (
    status IN ('ASSIGNED', 'IN_PROGRESS', 'ORDER_PENDING', 'COMPLETED', 'SUSPENDED', 'CANCELLED')
  ),
  priority VARCHAR(20) DEFAULT 'MEDIUM' CHECK (priority IN ('HIGH', 'MEDIUM', 'LOW')),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  duration_seconds INT DEFAULT 0,
  outcome TEXT,
  orders JSONB,
  visit_photo TEXT,
  visit_photo_captured_at TIMESTAMPTZ,
  verification_photo_key TEXT,
  verification_photo_source VARCHAR(50),
  device_integrity_status VARCHAR(50) DEFAULT 'VERIFIED',
  suspended_at TIMESTAMPTZ,
  suspended_reason TEXT,
  unsuspended_at TIMESTAMPTZ,
  unsuspended_by VARCHAR(64),
  hq_id VARCHAR(64),
  hq_name VARCHAR(255),
  stocker_id VARCHAR(64),
  stocker_name VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- 5. ATTENDANCE & SHIFT RECORDS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.attendance (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) REFERENCES public.users(id) ON DELETE CASCADE,
  user_name VARCHAR(255),
  date VARCHAR(50) NOT NULL,
  check_in_at TIMESTAMPTZ,
  check_in_lat DOUBLE PRECISION,
  check_in_lng DOUBLE PRECISION,
  check_in_location_name VARCHAR(255),
  check_in_photo TEXT,
  photo_captured_at TIMESTAMPTZ,
  photo_purged BOOLEAN DEFAULT FALSE,
  check_out_at TIMESTAMPTZ,
  check_out_lat DOUBLE PRECISION,
  check_out_lng DOUBLE PRECISION,
  check_out_location_name VARCHAR(255),
  distance_meters DOUBLE PRECISION,
  is_verified_location BOOLEAN DEFAULT TRUE,
  status VARCHAR(50) DEFAULT 'PRESENT',
  punch_in_photo_key TEXT,
  punch_in_photo_source VARCHAR(50) DEFAULT 'CAMERA',
  punch_out_photo_key TEXT,
  punch_out_photo_source VARCHAR(50) DEFAULT 'CAMERA',
  late_minutes INT DEFAULT 0,
  early_minutes INT DEFAULT 0,
  working_hours DOUBLE PRECISION DEFAULT 0,
  device_integrity_status VARCHAR(50) DEFAULT 'VERIFIED',
  is_mocked BOOLEAN DEFAULT FALSE,
  hq_id VARCHAR(64),
  hq_name VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- 6. ATTENDANCE SETTINGS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.attendance_settings (
  id VARCHAR(64) PRIMARY KEY,
  expected_punch_in_time VARCHAR(20) DEFAULT '10:00:00',
  allowed_punch_in_window_minutes INT DEFAULT 30,
  expected_punch_out_time VARCHAR(20) DEFAULT '18:00:00',
  allowed_punch_out_window_minutes INT DEFAULT 30,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- 7. DOCTOR VISITS & DETAILING DETAILS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.doctor_visits (
  id VARCHAR(64) PRIMARY KEY,
  doctor_id VARCHAR(64) REFERENCES public.doctors(id) ON DELETE CASCADE,
  mr_id VARCHAR(64) REFERENCES public.users(id) ON DELETE CASCADE,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ,
  start_lat DOUBLE PRECISION,
  start_lng DOUBLE PRECISION,
  end_lat DOUBLE PRECISION,
  end_lng DOUBLE PRECISION,
  duration_seconds INT DEFAULT 0,
  gps_accuracy_m DOUBLE PRECISION DEFAULT 10,
  signature_file_key TEXT,
  remarks TEXT,
  follow_up_date VARCHAR(50),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.visit_details (
  id VARCHAR(64) PRIMARY KEY,
  visit_id VARCHAR(64) REFERENCES public.doctor_visits(id) ON DELETE CASCADE,
  product_id VARCHAR(64),
  product_name VARCHAR(255),
  samples_given INT DEFAULT 0,
  notes TEXT
);

-- ==============================================================================
-- 8. HEADQUARTERS, STOCKERS & MEDICINES
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.headquarters (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  state VARCHAR(100) DEFAULT 'Madhya Pradesh',
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stockers (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  hq_id VARCHAR(64) REFERENCES public.headquarters(id) ON DELETE CASCADE,
  address TEXT,
  phone VARCHAR(50),
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.medicines (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  sku VARCHAR(64) UNIQUE,
  composition TEXT,
  category VARCHAR(100),
  pack_size VARCHAR(50),
  unit_price NUMERIC(10, 2),
  mrp NUMERIC(10, 2),
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- 9. EXPENSES, LEAVES & TOUR PLANS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.expenses (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) REFERENCES public.users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  category VARCHAR(50) NOT NULL,
  amount NUMERIC(10, 2) NOT NULL,
  description TEXT,
  receipt_url TEXT,
  status VARCHAR(50) DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.leave_requests (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) REFERENCES public.users(id) ON DELETE CASCADE,
  leave_type VARCHAR(50) NOT NULL,
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  total_days INT NOT NULL,
  reason TEXT,
  status VARCHAR(50) DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  approved_by VARCHAR(64),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.monthly_tour_plans (
  id VARCHAR(64) PRIMARY KEY,
  mr_id VARCHAR(64) REFERENCES public.users(id) ON DELETE CASCADE,
  mr_name VARCHAR(255),
  month VARCHAR(20) NOT NULL,
  status VARCHAR(50) DEFAULT 'SUBMITTED',
  entries JSONB,
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- 9B. ORDERS & DELIVERIES (Persistent Store)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.orders (
  id VARCHAR(64) PRIMARY KEY,
  order_number VARCHAR(64) NOT NULL,
  task_id VARCHAR(64),
  mr_id VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  mr_name VARCHAR(255),
  customer_name VARCHAR(255),
  location_name VARCHAR(255),
  hq_id VARCHAR(64),
  hq_name VARCHAR(255),
  stocker_id VARCHAR(64),
  stocker_name VARCHAR(255),
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_units INT DEFAULT 0,
  total_amount NUMERIC(10, 2) DEFAULT 0,
  delivery_status VARCHAR(50) DEFAULT 'PENDING',
  delivered_at TIMESTAMPTZ,
  delivered_by_user_id VARCHAR(64),
  delivery_notes TEXT,
  hq_accepted BOOLEAN DEFAULT FALSE,
  accepted_at TIMESTAMPTZ,
  accepted_by_user_id VARCHAR(64),
  inventory_deducted BOOLEAN DEFAULT FALSE,
  inventory_deducted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_mr_id ON public.orders(mr_id);
CREATE INDEX IF NOT EXISTS idx_orders_task_id ON public.orders(task_id);
CREATE INDEX IF NOT EXISTS idx_orders_delivery_status ON public.orders(delivery_status);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role full access on orders" ON public.orders;
CREATE POLICY "Service role full access on orders" ON public.orders FOR ALL TO service_role USING (true) WITH CHECK (true);


-- ==============================================================================
-- 10. DEVICE AUTHORIZATIONS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.device_authorizations (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) REFERENCES public.users(id) ON DELETE CASCADE,
  user_name VARCHAR(255) NOT NULL,
  user_phone VARCHAR(20) NOT NULL,
  user_email VARCHAR(255) NOT NULL,
  device_id VARCHAR(128) NOT NULL,
  device_model VARCHAR(128) NOT NULL,
  otp VARCHAR(6) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (
    status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED')
  ),
  expires_at TIMESTAMPTZ NOT NULL,
  approved_at TIMESTAMPTZ,
  approved_by VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- 11. INDEXES FOR HIGH-SPEED QUERYING
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users(email);
CREATE INDEX IF NOT EXISTS idx_tasks_mr ON public.tasks(assigned_mr_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON public.tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_date ON public.tasks(date);
CREATE INDEX IF NOT EXISTS idx_attendance_user_date ON public.attendance(user_id, date);
CREATE INDEX IF NOT EXISTS idx_doctors_specialty ON public.doctors(specialty);

-- ==============================================================================
-- 12. INITIAL PRIMARY SEED DATA
-- Default seed administrative and field accounts
-- ==============================================================================
INSERT INTO public.users (id, name, email, phone, password_hash, role, status, biometric_enabled, created_at)
VALUES 
  ('usr-admin-01', 'Shivansh', 'admin@ahtri.com', '9876543210', '$2a$10$nxHXckHXdo.upM5CaeF4AerTQYiKRA7Y.M0WjHQ8cKpJX16PnPTYG', 'SUPER_ADMIN', 'ACTIVE', FALSE, NOW()),
  ('usr-mr-01', 'Amar Dwivedi', 'amar.dwivedi@ahtri.com', '9876543212', '$2a$10$nxHXckHXdo.upM5CaeF4AerTQYiKRA7Y.M0WjHQ8cKpJX16PnPTYG', 'MR', 'ACTIVE', TRUE, NOW()),
  ('usr-mr-02', 'Aman Rathore', 'aman.rathore@ahtri.com', '9876543213', '$2a$10$nxHXckHXdo.upM5CaeF4AerTQYiKRA7Y.M0WjHQ8cKpJX16PnPTYG', 'MR', 'ACTIVE', TRUE, NOW()),
  ('usr-mr-03', 'Ashish Soni', 'ashish.soni@ahtri.com', '9876543214', '$2a$10$nxHXckHXdo.upM5CaeF4AerTQYiKRA7Y.M0WjHQ8cKpJX16PnPTYG', 'MR', 'ACTIVE', TRUE, NOW())
ON CONFLICT (email) DO UPDATE 
SET name = EXCLUDED.name, role = EXCLUDED.role, status = EXCLUDED.status;

-- Default Attendance Settings
INSERT INTO public.attendance_settings (id, expected_punch_in_time, allowed_punch_in_window_minutes, expected_punch_out_time, allowed_punch_out_window_minutes)
VALUES ('att-settings-default', '10:00:00', 30, '18:00:00', 30)
ON CONFLICT (id) DO NOTHING;

-- Headquarters
INSERT INTO public.headquarters (id, name, state)
VALUES 
  ('HQ-SHD-001', 'Shahdol', 'Madhya Pradesh'),
  ('HQ-KOT-001', 'Kotma', 'Madhya Pradesh'),
  ('HQ-AMB-001', 'Ambikapur', 'Chhattisgarh')
ON CONFLICT (id) DO NOTHING;

-- Stockers
INSERT INTO public.stockers (id, name, hq_id, address, phone)
VALUES 
  ('stk-shd-01', 'Central Pharma Stockist - Shahdol', 'HQ-SHD-001', 'Station Road, Shahdol', '9893012345'),
  ('stk-kot-01', 'Kotma Medico Stockists - Kotma', 'HQ-KOT-001', 'Main Market, Kotma', '9893054321')
ON CONFLICT (id) DO NOTHING;

-- Medicines (17 AHTRI Catalog Products)
INSERT INTO public.medicines (id, name, sku, composition, category, pack_size, unit_price, mrp)
VALUES 
  ('med-01', 'AHTRI-S', 'AHTRI-S', NULL, 'General', '200 ML', 38.40, NULL),
  ('med-02', 'AHTRI-A A2Z', 'AHTRI-A-A2Z', NULL, 'General', '200 ML', 36.80, NULL),
  ('med-03', 'AHTYME', 'AHTYME', NULL, 'General', '200 ML', 36.80, NULL),
  ('med-04', 'ATHRIMOX CV 625', 'ATHRIMOX-CV-625', NULL, 'Antibiotic', '10*1*10', 68.00, NULL),
  ('med-05', 'AHTRI-P', 'AHTRI-P', NULL, 'Analgesic', '20*10', 12.00, NULL),
  ('med-06', 'TRIPAN DSR', 'TRIPAN-DSR', NULL, 'Gastro', '10*10', 20.80, NULL),
  ('med-07', 'AHTRI SP', 'AHTRI-SP', NULL, 'Anti-inflammatory', '10*10', 19.80, NULL),
  ('med-08', 'TRIZOLE OC', 'TRIZOLE-OC', NULL, 'Dermatology', '30 GM', 37.80, NULL),
  ('med-09', 'TRIZOLE 200', 'TRIZOLE-200', NULL, 'Antifungal', '10*10', 64.20, NULL),
  ('med-10', 'AHTRI K27', 'AHTRI-K27', NULL, 'Nutraceutical', '10*1*10', 38.20, NULL),
  ('med-11', 'TRIDIC GEL', 'TRIDIC-GEL', NULL, 'Pain Relief', '30 GM', 55.20, NULL),
  ('med-12', 'AHTRI STRETCH MARK CREAM', 'AHTRI-SMC', NULL, 'Cosmeceutical', '50 GM', 357.37, NULL),
  ('med-13', 'AHTRI 5G SYP', 'AHTRI-5G-SYP', NULL, 'Syrup', '200 ML', 157.00, NULL),
  ('med-14', 'TRIRAB DSR', 'TRIRAB-DSR', NULL, 'Gastro', '10*10', 80.46, NULL),
  ('med-15', 'AHTRIMOX CV SUSPENSION', 'AHTRIMOX-CV-SUSP', NULL, 'Pediatric', '30 ML', 42.00, NULL),
  ('med-16', 'MAFTRI P', 'MAFTRI-P', NULL, 'Pediatric', '60 ML', 63.70, NULL),
  ('med-17', 'AHTRI 9G', 'AHTRI-9G', NULL, 'Syrup', '200 ML', 147.50, NULL)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  sku = EXCLUDED.sku,
  pack_size = EXCLUDED.pack_size,
  unit_price = EXCLUDED.unit_price;

-- ==============================================================================
-- 13. ROW LEVEL SECURITY (RLS) POLICIES
-- Service Role (backend SUPABASE_SECRET_KEY) has unrestricted access.
-- ==============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visit_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.headquarters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stockers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_tour_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_authorizations ENABLE ROW LEVEL SECURITY;

-- Allow full access to service_role (used by backend)
DROP POLICY IF EXISTS "Service role full access on users" ON public.users;
CREATE POLICY "Service role full access on users" ON public.users FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on saved_locations" ON public.saved_locations;
CREATE POLICY "Service role full access on saved_locations" ON public.saved_locations FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on doctors" ON public.doctors;
CREATE POLICY "Service role full access on doctors" ON public.doctors FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on tasks" ON public.tasks;
CREATE POLICY "Service role full access on tasks" ON public.tasks FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on attendance" ON public.attendance;
CREATE POLICY "Service role full access on attendance" ON public.attendance FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on attendance_settings" ON public.attendance_settings;
CREATE POLICY "Service role full access on attendance_settings" ON public.attendance_settings FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on doctor_visits" ON public.doctor_visits;
CREATE POLICY "Service role full access on doctor_visits" ON public.doctor_visits FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on visit_details" ON public.visit_details;
CREATE POLICY "Service role full access on visit_details" ON public.visit_details FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on headquarters" ON public.headquarters;
CREATE POLICY "Service role full access on headquarters" ON public.headquarters FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on stockers" ON public.stockers;
CREATE POLICY "Service role full access on stockers" ON public.stockers FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on medicines" ON public.medicines;
CREATE POLICY "Service role full access on medicines" ON public.medicines FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on expenses" ON public.expenses;
CREATE POLICY "Service role full access on expenses" ON public.expenses FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on leave_requests" ON public.leave_requests;
CREATE POLICY "Service role full access on leave_requests" ON public.leave_requests FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on monthly_tour_plans" ON public.monthly_tour_plans;
CREATE POLICY "Service role full access on monthly_tour_plans" ON public.monthly_tour_plans FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on device_authorizations" ON public.device_authorizations;
CREATE POLICY "Service role full access on device_authorizations" ON public.device_authorizations FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ==============================================================================
-- 14. HIGH-PERFORMANCE PRODUCTION INDEXES (OPTIMIZED FOR 100K+ CONCURRENCY)
-- Eliminates full table scans on high-traffic mobile and admin query paths.
-- ==============================================================================

-- Tasks: Core workload for field MRs and daily tracking
CREATE INDEX IF NOT EXISTS idx_tasks_mr_date_status ON public.tasks (assigned_mr_id, date, status);
CREATE INDEX IF NOT EXISTS idx_tasks_date ON public.tasks (date);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON public.tasks (status);
CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON public.tasks (created_at DESC);

-- Attendance: Daily check-in/out and manager team tracking
CREATE INDEX IF NOT EXISTS idx_attendance_user_date ON public.attendance (user_id, date);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON public.attendance (date);

-- Doctors & Visits: Territory mapping and daily call reporting
CREATE INDEX IF NOT EXISTS idx_doctors_mr ON public.doctors (assigned_mr_id);
CREATE INDEX IF NOT EXISTS idx_doctors_specialty ON public.doctors (specialty);
CREATE INDEX IF NOT EXISTS idx_doctor_visits_mr_start ON public.doctor_visits (mr_id, start_time);
CREATE INDEX IF NOT EXISTS idx_doctor_visits_doctor ON public.doctor_visits (doctor_id);

-- Operational Workflows: Expenses, Leave & Tour Plans
CREATE INDEX IF NOT EXISTS idx_expenses_user_status ON public.expenses (user_id, status);
CREATE INDEX IF NOT EXISTS idx_leave_requests_user_status ON public.leave_requests (user_id, status);
CREATE INDEX IF NOT EXISTS idx_mtp_mr_month ON public.monthly_tour_plans (mr_id, month);

-- Security & Device Binding: Fast auth validation & approval lookups
CREATE INDEX IF NOT EXISTS idx_device_auth_lookup ON public.device_authorizations (user_id, device_id, status);
CREATE INDEX IF NOT EXISTS idx_device_auth_pending ON public.device_authorizations (status, expires_at) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_users_role_status ON public.users (role, status);
CREATE INDEX IF NOT EXISTS idx_users_device ON public.users (device_id) WHERE device_id IS NOT NULL;

-- ==============================================================================
-- 15. PACKAGING VARIANTS & MONTHLY STOCKAGE WORKFLOW
-- ==============================================================================
ALTER TABLE public.medicines ADD COLUMN IF NOT EXISTS pts_rate NUMERIC(10, 2);
ALTER TABLE public.medicines ADD COLUMN IF NOT EXISTS mrp NUMERIC(10, 2);

CREATE TABLE IF NOT EXISTS public.medicine_packaging_variants (
  id VARCHAR(64) PRIMARY KEY,
  medicine_id VARCHAR(64) NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
  size NUMERIC(10, 2) NOT NULL,
  unit VARCHAR(50) NOT NULL,
  display_name VARCHAR(100) NOT NULL,
  pts_rate NUMERIC(10, 2) NOT NULL,
  mrp NUMERIC(10, 2) NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.monthly_stockage_permissions (
  id VARCHAR(64) PRIMARY KEY,
  mr_id VARCHAR(64) NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mr_name VARCHAR(255) NOT NULL,
  month_year VARCHAR(7) NOT NULL,
  stocker_id VARCHAR(64),
  hq_id VARCHAR(64),
  status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE' CHECK (
    status IN ('AVAILABLE', 'RESERVED', 'CONSUMED', 'REVOKED', 'EXPIRED')
  ),
  granted_by_admin_id VARCHAR(64) NOT NULL,
  granted_by_admin_name VARCHAR(255) NOT NULL,
  notes TEXT,
  revoked_at TIMESTAMPTZ,
  revoked_by_admin_id VARCHAR(64),
  consumed_at TIMESTAMPTZ,
  reserved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stockage_submission_requests (
  id VARCHAR(64) PRIMARY KEY,
  permission_id VARCHAR(64) NOT NULL REFERENCES public.monthly_stockage_permissions(id),
  mr_id VARCHAR(64) NOT NULL REFERENCES public.users(id),
  mr_name VARCHAR(255) NOT NULL,
  month_year VARCHAR(7) NOT NULL,
  stocker_id VARCHAR(64) NOT NULL,
  hq_id VARCHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'SUBMITTED' CHECK (
    status IN ('PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'APPLIED')
  ),
  total_items INT NOT NULL DEFAULT 0,
  total_quantity NUMERIC(12, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by_admin_id VARCHAR(64),
  reviewed_by_admin_name VARCHAR(255),
  admin_notes TEXT,
  applied_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stockage_submission_items (
  id VARCHAR(64) PRIMARY KEY,
  request_id VARCHAR(64) NOT NULL REFERENCES public.stockage_submission_requests(id) ON DELETE CASCADE,
  medicine_id VARCHAR(64) NOT NULL REFERENCES public.medicines(id),
  medicine_name VARCHAR(255) NOT NULL,
  packaging_id VARCHAR(64),
  packaging_size VARCHAR(100),
  packaging_unit VARCHAR(50),
  submitted_quantity NUMERIC(10, 2) NOT NULL,
  approved_quantity NUMERIC(10, 2),
  previous_stock NUMERIC(10, 2),
  final_stock NUMERIC(10, 2),
  pts_rate NUMERIC(10, 2),
  mrp NUMERIC(10, 2),
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_stockage_permissions_mr_month ON public.monthly_stockage_permissions(mr_id, month_year, status);
CREATE INDEX IF NOT EXISTS idx_stockage_requests_mr_month ON public.stockage_submission_requests(mr_id, month_year, status);

ALTER TABLE public.medicine_packaging_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_stockage_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stockage_submission_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stockage_submission_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on medicine_packaging_variants" ON public.medicine_packaging_variants;
CREATE POLICY "Service role full access on medicine_packaging_variants" ON public.medicine_packaging_variants FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on monthly_stockage_permissions" ON public.monthly_stockage_permissions;
CREATE POLICY "Service role full access on monthly_stockage_permissions" ON public.monthly_stockage_permissions FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on stockage_submission_requests" ON public.stockage_submission_requests;
CREATE POLICY "Service role full access on stockage_submission_requests" ON public.stockage_submission_requests FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on stockage_submission_items" ON public.stockage_submission_items;
CREATE POLICY "Service role full access on stockage_submission_items" ON public.stockage_submission_items FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ==============================================================================
-- 13. PERSISTENT AUTH SESSIONS, FCM PUSH TOKENS & NOTIFICATIONS
-- ==============================================================================
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS logged_out BOOLEAN DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.fcm_tokens (
  user_id VARCHAR(64) PRIMARY KEY,
  fcm_token TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.refresh_tokens (
  token VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON public.refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at ON public.refresh_tokens(expires_at);

CREATE TABLE IF NOT EXISTS public.notifications (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  type VARCHAR(64) DEFAULT 'GENERAL',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  data_json JSONB DEFAULT '{}'::jsonb,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON public.notifications(user_id, created_at DESC);

ALTER TABLE public.fcm_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on fcm_tokens" ON public.fcm_tokens;
CREATE POLICY "Service role full access on fcm_tokens" ON public.fcm_tokens FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on refresh_tokens" ON public.refresh_tokens;
CREATE POLICY "Service role full access on refresh_tokens" ON public.refresh_tokens FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on notifications" ON public.notifications;
CREATE POLICY "Service role full access on notifications" ON public.notifications FOR ALL TO service_role USING (true) WITH CHECK (true);