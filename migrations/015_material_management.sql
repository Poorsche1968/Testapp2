CREATE TABLE material_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Sonstiges',
  unit text NOT NULL DEFAULT 'Stk.',
  precision smallint NOT NULL DEFAULT 0 CHECK (precision BETWEEN 0 AND 3),
  archived boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid REFERENCES accounts(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX material_catalog_name ON material_catalog(lower(name));

INSERT INTO material_catalog(name, unit)
SELECT DISTINCT ON (lower(name)) name, unit
FROM material_plan
ORDER BY lower(name), name, unit
ON CONFLICT DO NOTHING;

ALTER TABLE material_plan ADD COLUMN catalog_id uuid;
UPDATE material_plan p SET catalog_id=c.id
FROM material_catalog c WHERE lower(c.name)=lower(p.name);
ALTER TABLE material_plan ALTER COLUMN catalog_id SET NOT NULL;
ALTER TABLE material_plan ADD CONSTRAINT material_plan_catalog_fk
  FOREIGN KEY (catalog_id) REFERENCES material_catalog(id) ON DELETE RESTRICT;
CREATE INDEX material_plan_catalog ON material_plan(catalog_id, vehicle);

ALTER TABLE material_plan ALTER COLUMN target TYPE numeric(14,3) USING target::numeric;
ALTER TABLE material_actual ALTER COLUMN qty TYPE numeric(14,3) USING qty::numeric;

CREATE TABLE material_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_key uuid NOT NULL,
  material_id uuid NOT NULL REFERENCES material_catalog(id) ON DELETE RESTRICT,
  material_name text NOT NULL,
  unit text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('withdrawal','refill','transfer','correction','inventory','return')),
  vehicle uuid NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  related_vehicle uuid REFERENCES vehicles(id) ON DELETE RESTRICT,
  amount numeric(14,3) NOT NULL CHECK (amount >= 0),
  before_qty numeric(14,3),
  after_qty numeric(14,3),
  related_before_qty numeric(14,3),
  related_after_qty numeric(14,3),
  reason text NOT NULL,
  job uuid REFERENCES jobs(id) ON DELETE SET NULL,
  reference text,
  actor uuid NOT NULL REFERENCES accounts(id),
  actor_name text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (related_vehicle IS NULL OR related_vehicle <> vehicle),
  CHECK ((kind='transfer') = (related_vehicle IS NOT NULL)),
  CHECK (before_qty IS NULL OR before_qty >= 0),
  CHECK (after_qty IS NULL OR after_qty >= 0),
  CHECK (related_before_qty IS NULL OR related_before_qty >= 0),
  CHECK (related_after_qty IS NULL OR related_after_qty >= 0)
);
CREATE UNIQUE INDEX material_movements_idempotent_item
  ON material_movements(request_key, material_id, vehicle);
CREATE INDEX material_movements_vehicle_time ON material_movements(vehicle, recorded_at DESC, id DESC);
CREATE INDEX material_movements_related_time ON material_movements(related_vehicle, recorded_at DESC, id DESC)
  WHERE related_vehicle IS NOT NULL;
CREATE INDEX material_movements_material_time ON material_movements(material_id, recorded_at DESC, id DESC);

ALTER TABLE vehicle_inventory_events ADD COLUMN account_name text;
UPDATE vehicle_inventory_events e SET account_name=a.name FROM accounts a WHERE a.id=e.account;
ALTER TABLE vehicle_inventory_events ALTER COLUMN account_name SET NOT NULL;

CREATE FUNCTION reject_material_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Materialhistorie ist unveränderlich';
END;
$$;
CREATE TRIGGER material_movements_immutable
  BEFORE UPDATE OR DELETE ON material_movements
  FOR EACH ROW EXECUTE FUNCTION reject_material_history_change();
CREATE TRIGGER vehicle_inventory_events_immutable
  BEFORE UPDATE OR DELETE ON vehicle_inventory_events
  FOR EACH ROW EXECUTE FUNCTION reject_material_history_change();
