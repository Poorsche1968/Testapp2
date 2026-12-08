ALTER TABLE accounts
  ADD COLUMN auto_pause_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN auto_pause_after_minutes integer NOT NULL DEFAULT 360 CHECK (auto_pause_after_minutes BETWEEN 1 AND 1440),
  ADD COLUMN auto_pause_duration_minutes integer NOT NULL DEFAULT 30 CHECK (auto_pause_duration_minutes BETWEEN 1 AND 240);

ALTER TABLE work_stamps ADD COLUMN automatic boolean NOT NULL DEFAULT false;

CREATE TABLE work_pause_plans (
  account uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  phase text NOT NULL CHECK (phase IN ('waiting', 'paused')),
  due_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 240)
);
CREATE INDEX work_pause_plans_due ON work_pause_plans (due_at);