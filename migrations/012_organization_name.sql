ALTER TABLE appearance
  ADD COLUMN organization_name text NOT NULL DEFAULT ''
    CHECK (length(organization_name) <= 120);
