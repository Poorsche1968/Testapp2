CREATE TABLE work_stamps (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account uuid NOT NULL REFERENCES accounts(id),
  event text NOT NULL CHECK (event IN ('arrive', 'pause', 'resume', 'location', 'leave')),
  location text NOT NULL CHECK (location IN ('office', 'field')),
  stamped_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX work_stamps_account_latest ON work_stamps (account, id DESC);