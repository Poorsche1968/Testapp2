-- Phase 4.1 adds work-order metadata and a separate, auditable activity ledger.
-- Existing vehicle/trip jobs remain in place and receive safe defaults.
ALTER TABLE jobs
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN location text,
  ADD COLUMN status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','in_progress','completed','archived')),
  ADD COLUMN planned_minutes integer CHECK (planned_minutes BETWEEN 1 AND 1000000),
  ADD COLUMN general_visible boolean NOT NULL DEFAULT false,
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN created_by uuid REFERENCES accounts(id);

CREATE TABLE job_assignments (
  job uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  account uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  assigned_by uuid NOT NULL REFERENCES accounts(id),
  assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (job, account)
);
CREATE INDEX job_assignments_account ON job_assignments(account, job);

CREATE TABLE work_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  allow_other boolean NOT NULL DEFAULT false
);
INSERT INTO work_settings DEFAULT VALUES;

CREATE TABLE work_activities (
  id uuid PRIMARY KEY,
  account uuid NOT NULL REFERENCES accounts(id),
  job uuid REFERENCES jobs(id) ON DELETE RESTRICT,
  day date NOT NULL,
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 1000),
  minutes integer NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  created_by uuid NOT NULL REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  deleted_by uuid REFERENCES accounts(id),
  CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);
CREATE INDEX work_activities_account_day ON work_activities(account,day,id) WHERE deleted_at IS NULL;
CREATE INDEX work_activities_job_day ON work_activities(job,day,id) WHERE deleted_at IS NULL;

CREATE TABLE work_period_locks (
  account uuid NOT NULL REFERENCES accounts(id),
  period_start date NOT NULL CHECK (period_start = date_trunc('month', period_start)::date),
  locked boolean NOT NULL DEFAULT true,
  locked_at timestamptz,
  locked_by uuid REFERENCES accounts(id),
  lock_reason text,
  reopened_at timestamptz,
  reopened_by uuid REFERENCES accounts(id),
  reopen_reason text,
  PRIMARY KEY (account, period_start),
  CHECK ((locked_at IS NULL) = (locked_by IS NULL)),
  CHECK ((reopened_at IS NULL) = (reopened_by IS NULL)),
  CHECK (lock_reason IS NULL OR length(lock_reason) BETWEEN 1 AND 500),
  CHECK (reopen_reason IS NULL OR length(reopen_reason) BETWEEN 1 AND 500)
);

ALTER TABLE work_rules
  ADD COLUMN regular_minutes integer NOT NULL DEFAULT 480 CHECK (regular_minutes BETWEEN 1 AND 1440),
  ADD COLUMN maximum_minutes integer NOT NULL DEFAULT 600 CHECK (maximum_minutes BETWEEN 1 AND 1440),
  ADD COLUMN pause_over_six_minutes integer NOT NULL DEFAULT 30 CHECK (pause_over_six_minutes BETWEEN 0 AND 1440),
  ADD COLUMN pause_over_nine_minutes integer NOT NULL DEFAULT 45 CHECK (pause_over_nine_minutes BETWEEN 0 AND 1440),
  ADD COLUMN pause_segment_minutes integer NOT NULL DEFAULT 15 CHECK (pause_segment_minutes BETWEEN 1 AND 240),
  ADD COLUMN continuous_work_minutes integer NOT NULL DEFAULT 360 CHECK (continuous_work_minutes BETWEEN 1 AND 1440),
  ADD COLUMN rest_minutes integer NOT NULL DEFAULT 660 CHECK (rest_minutes BETWEEN 1 AND 1440);
UPDATE work_rules SET long_minutes=480,pause_after_minutes=360,min_pause_minutes=30
  WHERE long_minutes IS NULL AND pause_after_minutes IS NULL AND min_pause_minutes IS NULL;

ALTER TABLE work_audit DROP CONSTRAINT work_audit_kind_check;
ALTER TABLE work_audit ADD CONSTRAINT work_audit_kind_check
  CHECK (kind IN ('model','rules','correction','pause','job','assignment','activity','period','other_activity'));

ALTER TABLE work_rules ADD COLUMN automatic_pause_cutover timestamptz NOT NULL DEFAULT clock_timestamp();
-- Phase 4 automatically wrote planned breaks as stamps. Keep pre-cutover data
-- exactly as it was; from cutover onward only manually recorded pauses enter
-- authoritative net time. The historic planned events remain visible in the
-- original effective view for audit and timeline purposes.
CREATE VIEW recorded_work_stamps AS
SELECT s.* FROM effective_work_stamps s CROSS JOIN work_rules r
WHERE NOT (s.automatic AND s.event IN ('pause','resume') AND s.stamped_at >= r.automatic_pause_cutover);
