CREATE TABLE work_models (
  account uuid NOT NULL REFERENCES accounts(id),
  valid_from date NOT NULL,
  minutes integer[] NOT NULL CHECK (
    array_ndims(minutes) = 1 AND array_lower(minutes, 1) = 1 AND cardinality(minutes) = 7
    AND array_position(minutes, NULL) IS NULL AND 0 <= ALL(minutes) AND 1440 >= ALL(minutes)
  ),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
  editor uuid NOT NULL REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (account, valid_from)
);
CREATE TABLE work_rules (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  long_minutes integer CHECK(long_minutes BETWEEN 1 AND 1440),
  pause_after_minutes integer CHECK(pause_after_minutes BETWEEN 1 AND 1440),
  min_pause_minutes integer CHECK(min_pause_minutes BETWEEN 1 AND 1440),
  CHECK ((pause_after_minutes IS NULL) = (min_pause_minutes IS NULL))
);
INSERT INTO work_rules DEFAULT VALUES;
CREATE TABLE work_corrections (
  id uuid PRIMARY KEY,
  account uuid NOT NULL REFERENCES accounts(id),
  requester uuid NOT NULL REFERENCES accounts(id),
  day date NOT NULL,
  stamp bigint REFERENCES work_stamps(id),
  event text NOT NULL CHECK(event IN ('arrive','pause','resume','location','leave')),
  location text NOT NULL CHECK(location IN ('office','field')),
  old_at timestamptz,
  proposed_at timestamptz NOT NULL,
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','approved','rejected')),
  decision text,
  decided_at timestamptz,
  reviewer uuid REFERENCES accounts(id),
  CHECK ((stamp IS NULL) = (old_at IS NULL)),
  CHECK ((status = 'open') = (decided_at IS NULL AND reviewer IS NULL))
);
CREATE INDEX work_corrections_account_day ON work_corrections(account, day);
CREATE INDEX work_corrections_stamp_approved ON work_corrections(stamp, decided_at DESC) WHERE status='approved';
CREATE UNIQUE INDEX work_corrections_stamp_open ON work_corrections(stamp) WHERE status='open' AND stamp IS NOT NULL;
ALTER TABLE work_stamps ADD COLUMN correction_id uuid UNIQUE REFERENCES work_corrections(id);
CREATE VIEW effective_work_stamps AS
SELECT s.id,s.account,s.event,s.location,coalesce(a.proposed_at,s.stamped_at) AS stamped_at,
  s.automatic,coalesce(a.id,s.correction_id) AS correction_id,s.correction_id AS source_correction_id
FROM work_stamps s LEFT JOIN LATERAL (
  SELECT id,proposed_at FROM work_corrections
  WHERE stamp=s.id AND status='approved' ORDER BY decided_at DESC,id DESC LIMIT 1
) a ON true;
CREATE TABLE work_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account uuid REFERENCES accounts(id),
  actor uuid NOT NULL REFERENCES accounts(id),
  kind text NOT NULL CHECK(kind IN ('model','rules','correction','pause')),
  correction uuid REFERENCES work_corrections(id),
  old_value jsonb,
  new_value jsonb,
  reason text NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX work_audit_account ON work_audit(account, at DESC);
