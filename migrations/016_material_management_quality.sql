CREATE TABLE material_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  sort_order integer NOT NULL DEFAULT 0,
  archived boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES accounts(id),
  updated_by uuid REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX material_categories_name ON material_categories(lower(btrim(name)));

INSERT INTO material_categories(name, sort_order)
SELECT category, row_number() OVER (ORDER BY lower(category)) - 1
FROM (SELECT DISTINCT btrim(category) AS category FROM material_catalog WHERE btrim(category) <> '') existing
ON CONFLICT DO NOTHING;

ALTER TABLE material_catalog
  ADD COLUMN category_id uuid REFERENCES material_categories(id) ON DELETE RESTRICT,
  ADD COLUMN article_number text,
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN image_upload uuid REFERENCES uploads(id) ON DELETE SET NULL,
  ADD COLUMN active boolean NOT NULL DEFAULT true;
UPDATE material_catalog c SET category_id=k.id
FROM material_categories k WHERE lower(btrim(k.name))=lower(btrim(c.category));
ALTER TABLE material_catalog ALTER COLUMN category_id SET NOT NULL;
CREATE INDEX material_catalog_category ON material_catalog(category_id, archived, active, name);
CREATE UNIQUE INDEX material_catalog_article_number
  ON material_catalog(lower(btrim(article_number)))
  WHERE article_number IS NOT NULL AND btrim(article_number) <> '';
CREATE UNIQUE INDEX material_catalog_image_upload
  ON material_catalog(image_upload) WHERE image_upload IS NOT NULL;

ALTER TABLE uploads DROP CONSTRAINT uploads_kind_check;
ALTER TABLE uploads ADD CONSTRAINT uploads_kind_check
  CHECK (kind IN ('photo','logo','vehicle_image','vehicle_document','material_image'));

ALTER TABLE vehicle_inventory_events
  ADD COLUMN previous_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN notes text NOT NULL DEFAULT '',
  ADD COLUMN origin text NOT NULL DEFAULT 'manual'
    CHECK (origin IN ('manual','takeover','return','correction'));

ALTER TABLE material_movements
  ADD COLUMN purpose text NOT NULL DEFAULT 'other'
    CHECK (purpose IN ('consumption','other'));
CREATE INDEX material_movements_kind_time ON material_movements(kind, recorded_at DESC);

CREATE UNIQUE INDEX material_plan_vehicle_catalog_unique ON material_plan(vehicle, catalog_id);
