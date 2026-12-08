CREATE TABLE accounts (
 id uuid PRIMARY KEY, email text NOT NULL, name text NOT NULL,
 role text NOT NULL CHECK (role IN ('admin','employee')),
 password_hash text NOT NULL, disabled boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX accounts_email ON accounts(lower(email));
CREATE TABLE sessions (
 token text PRIMARY KEY, account uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 expires timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires);
CREATE TABLE vehicles (
 id uuid PRIMARY KEY, name text NOT NULL, plate text NOT NULL, model text NOT NULL,
 qr uuid NOT NULL UNIQUE, requirements text[] NOT NULL, baseline integer CHECK (baseline>=0)
);
CREATE UNIQUE INDEX vehicles_plate ON vehicles(upper(plate));
CREATE TABLE jobs (
 id uuid PRIMARY KEY, number text UNIQUE NOT NULL, name text NOT NULL
);
CREATE TABLE uses (
 id uuid PRIMARY KEY, vehicle uuid NOT NULL REFERENCES vehicles, driver uuid NOT NULL REFERENCES accounts,
 start_at timestamptz NOT NULL, end_at timestamptz,
 start_km integer NOT NULL CHECK(start_km>=0), end_km integer CHECK(end_km>=0),
 start_reason text, end_reason text,
 material_snapshot jsonb, CHECK ((end_at IS NULL) = (end_km IS NULL)), CHECK(end_at>=start_at)
);
CREATE UNIQUE INDEX one_open_use_per_bus ON uses(vehicle) WHERE end_at IS NULL;
CREATE UNIQUE INDEX one_open_use_per_driver ON uses(driver) WHERE end_at IS NULL;
CREATE INDEX use_vehicle_history ON uses(vehicle,end_at DESC) WHERE end_at IS NOT NULL;
CREATE TABLE trips (
 id uuid PRIMARY KEY, usage uuid NOT NULL REFERENCES uses,
 job uuid REFERENCES jobs, start_at timestamptz NOT NULL,end_at timestamptz,
 CHECK(end_at>start_at)
);
CREATE UNIQUE INDEX one_running_trip ON trips(usage) WHERE end_at IS NULL;
CREATE INDEX trip_usage ON trips(usage,start_at);
CREATE TABLE material_plan (
 vehicle uuid NOT NULL REFERENCES vehicles, name text NOT NULL, unit text NOT NULL,
 target integer CHECK(target>=0), order_index integer NOT NULL,
 PRIMARY KEY(vehicle,name)
);
CREATE TABLE material_actual (
 vehicle uuid NOT NULL, name text NOT NULL, qty integer CHECK(qty>=0), state text NOT NULL,
 PRIMARY KEY(vehicle,name), FOREIGN KEY(vehicle,name) REFERENCES material_plan ON DELETE CASCADE
);
CREATE TABLE damages (
 id uuid PRIMARY KEY, vehicle uuid NOT NULL REFERENCES vehicles, reporter uuid NOT NULL REFERENCES accounts,
 place text NOT NULL, description text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 closed_at timestamptz, closed_by uuid REFERENCES accounts
);
CREATE TABLE uploads (
 id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES accounts,
 key uuid NOT NULL, digest text NOT NULL, type text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('photo','logo')), created timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner,key)
);
CREATE TABLE use_photos (
 usage uuid NOT NULL REFERENCES uses, slot text NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('return','start_odo','end_odo')),
 upload uuid UNIQUE NOT NULL REFERENCES uploads, PRIMARY KEY(usage,purpose,slot)
);
CREATE TABLE damage_photos (
 damage uuid NOT NULL REFERENCES damages, upload uuid UNIQUE NOT NULL REFERENCES uploads,
 PRIMARY KEY(damage,upload)
);
CREATE TABLE appearance (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), logo uuid REFERENCES uploads
);
INSERT INTO appearance DEFAULT VALUES;
CREATE TABLE km_reviews (
 id uuid PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('take','return')),
 vehicle uuid NOT NULL REFERENCES vehicles, driver uuid NOT NULL REFERENCES accounts,
 usage uuid REFERENCES uses, expected integer NOT NULL, proposed integer NOT NULL, reason text NOT NULL,
 reviewer uuid REFERENCES accounts, resolved_at timestamptz, resolution text, used_at timestamptz
);
CREATE UNIQUE INDEX km_review_take ON km_reviews(vehicle,driver,expected,proposed) WHERE kind='take' AND used_at IS NULL;
CREATE UNIQUE INDEX km_review_return ON km_reviews(usage,expected,proposed) WHERE kind='return' AND used_at IS NULL;
CREATE TABLE audits (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 kind text NOT NULL, subject uuid NOT NULL, old jsonb NOT NULL, new jsonb NOT NULL,
 reason text NOT NULL, at timestamptz NOT NULL DEFAULT now(), editor uuid NOT NULL REFERENCES accounts
);
CREATE TABLE requests (
 account uuid NOT NULL REFERENCES accounts, key uuid NOT NULL, action text NOT NULL, hash text NOT NULL,
 PRIMARY KEY(account,key)
);
CREATE TABLE installations (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), mode text NOT NULL CHECK(mode IN ('production','local-test'))
);