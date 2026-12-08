ALTER TABLE use_photos DROP CONSTRAINT use_photos_purpose_check;
ALTER TABLE use_photos ADD CONSTRAINT use_photos_purpose_check CHECK(purpose IN ('return','start_odo','end_odo','start_condition'));