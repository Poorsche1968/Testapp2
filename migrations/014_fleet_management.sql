-- Phase 5 adds structured fleet data while retaining all existing vehicle,
-- use, trip, damage, material, upload and audit rows.
ALTER TABLE vehicles
  ADD COLUMN internal_number text,
  ADD COLUMN manufacturer text NOT NULL DEFAULT '',
  ADD COLUMN vin text,
  ADD COLUMN first_registration date,
  ADD COLUMN fuel_type text NOT NULL DEFAULT '',
  ADD COLUMN vehicle_type text NOT NULL DEFAULT '',
  ADD COLUMN image_upload uuid REFERENCES uploads(id) ON DELETE SET NULL,
  ADD COLUMN admin_state text NOT NULL DEFAULT 'ready'
    CHECK (admin_state IN ('ready','maintenance_required','in_maintenance','blocked','archived')),
  ADD COLUMN notes text NOT NULL DEFAULT '',
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT clock_timestamp();

CREATE UNIQUE INDEX vehicles_internal_number_unique
  ON vehicles (upper(btrim(internal_number)))
  WHERE internal_number IS NOT NULL AND btrim(internal_number) <> '';
CREATE UNIQUE INDEX vehicles_vin_unique
  ON vehicles (upper(btrim(vin)))
  WHERE vin IS NOT NULL AND btrim(vin) <> '';
CREATE UNIQUE INDEX vehicles_image_upload_unique
  ON vehicles (image_upload) WHERE image_upload IS NOT NULL;

ALTER TABLE uploads DROP CONSTRAINT uploads_kind_check;
ALTER TABLE uploads ADD CONSTRAINT uploads_kind_check
  CHECK (kind IN ('photo','logo','vehicle_image','vehicle_document'));

CREATE TABLE vehicle_km_corrections (
  id uuid PRIMARY KEY,
  vehicle uuid NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  previous_km integer CHECK (previous_km IS NULL OR previous_km >= 0),
  corrected_km integer NOT NULL CHECK (corrected_km >= 0),
  tachometer_replaced boolean NOT NULL DEFAULT false,
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  editor uuid NOT NULL REFERENCES accounts(id),
  corrected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX vehicle_km_corrections_history
  ON vehicle_km_corrections(vehicle, corrected_at DESC, id DESC);

CREATE TABLE vehicle_maintenance (
  id uuid PRIMARY KEY,
  vehicle uuid NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (category IN ('inspection','service','oil','tires','brakes','repair','other')),
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 1000),
  due_date date,
  due_km integer CHECK (due_km IS NULL OR due_km >= 0),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','completed','cancelled')),
  completed_on date,
  completed_km integer CHECK (completed_km IS NULL OR completed_km >= 0),
  workshop text NOT NULL DEFAULT '',
  cost_eur numeric(12,2) CHECK (cost_eur IS NULL OR cost_eur >= 0),
  created_by uuid NOT NULL REFERENCES accounts(id),
  updated_by uuid NOT NULL REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (status NOT IN ('planned','in_progress') OR due_date IS NOT NULL OR due_km IS NOT NULL),
  CHECK ((status = 'completed') = (completed_on IS NOT NULL))
);
CREATE INDEX vehicle_maintenance_vehicle_due
  ON vehicle_maintenance(vehicle, status, due_date, due_km);
CREATE INDEX vehicle_maintenance_due_date
  ON vehicle_maintenance(due_date) WHERE status IN ('planned','in_progress');

CREATE TABLE vehicle_documents (
  id uuid PRIMARY KEY,
  vehicle uuid NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  upload uuid NOT NULL UNIQUE REFERENCES uploads(id) ON DELETE RESTRICT,
  maintenance uuid REFERENCES vehicle_maintenance(id) ON DELETE RESTRICT,
  document_name text NOT NULL CHECK (length(document_name) BETWEEN 1 AND 160),
  category text NOT NULL CHECK (category IN ('registration','insurance','inspection','maintenance','repair','instruction','other')),
  valid_through date,
  employee_visible boolean NOT NULL DEFAULT false,
  supersedes uuid REFERENCES vehicle_documents(id) ON DELETE RESTRICT,
  superseded_by uuid UNIQUE REFERENCES vehicle_documents(id) ON DELETE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES accounts(id),
  uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  archived_at timestamptz,
  archived_by uuid REFERENCES accounts(id),
  archive_reason text,
  CHECK ((archived_at IS NULL) = (archived_by IS NULL)),
  CHECK (archive_reason IS NULL OR length(archive_reason) BETWEEN 1 AND 500),
  CHECK (supersedes IS NULL OR supersedes <> id),
  CHECK (superseded_by IS NULL OR superseded_by <> id)
);
CREATE INDEX vehicle_documents_visible
  ON vehicle_documents(vehicle, category, uploaded_at DESC)
  WHERE archived_at IS NULL AND superseded_by IS NULL;
CREATE INDEX vehicle_documents_maintenance
  ON vehicle_documents(maintenance) WHERE maintenance IS NOT NULL;

CREATE TABLE vehicle_inventory_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle uuid NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  account uuid NOT NULL REFERENCES accounts(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  snapshot jsonb NOT NULL
);
CREATE INDEX vehicle_inventory_events_latest
  ON vehicle_inventory_events(vehicle, recorded_at DESC, id DESC);

CREATE TABLE fleet_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  warning_days integer NOT NULL DEFAULT 30 CHECK (warning_days BETWEEN 0 AND 365),
  urgent_days integer NOT NULL DEFAULT 7 CHECK (urgent_days BETWEEN 0 AND 90),
  warning_km integer NOT NULL DEFAULT 1000 CHECK (warning_km BETWEEN 0 AND 100000),
  urgent_km integer NOT NULL DEFAULT 500 CHECK (urgent_km BETWEEN 0 AND 100000),
  updated_by uuid REFERENCES accounts(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (urgent_days <= warning_days),
  CHECK (urgent_km <= warning_km)
);
INSERT INTO fleet_settings(singleton) VALUES (true);
