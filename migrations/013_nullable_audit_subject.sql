-- Global settings changes have no employee or vehicle subject; keep their audit record without inventing a UUID.
ALTER TABLE audits ALTER COLUMN subject DROP NOT NULL;
