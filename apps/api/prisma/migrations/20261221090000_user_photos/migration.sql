-- Profile photos (Batch 3, B). One row per hospital user (user_photos) and per HQ person (hq_user_photos). The picture bytes
-- live in StorageService, never in the database; the row keeps the key, type, size and sha256.
--   * Remove deletes the stored bytes and sets the storage columns to NULL. The row is never deleted (no DELETE grant).
--   * user_photos: forced RLS on tenant_id. The hospital's own database role may SELECT, INSERT and UPDATE five columns.
--   * hq_user_photos: HQ people belong to no hospital. Only hospigo_hq may read and write it.
-- Standard grants of a new table, approved for this batch. No existing grant or role is changed.

CREATE TABLE "user_photos" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "storage_key" TEXT,
    "content_type" TEXT,
    "byte_size" INTEGER,
    "sha256" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_photos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_photos_type_chk" CHECK ("content_type" IS NULL OR "content_type" IN ('image/jpeg', 'image/png')),
    CONSTRAINT "user_photos_size_chk" CHECK ("byte_size" IS NULL OR ("byte_size" > 0 AND "byte_size" <= 2097152)),
    CONSTRAINT "user_photos_whole_chk" CHECK (
      ("storage_key" IS NULL AND "content_type" IS NULL AND "byte_size" IS NULL AND "sha256" IS NULL)
      OR ("storage_key" IS NOT NULL AND "content_type" IS NOT NULL AND "byte_size" IS NOT NULL AND "sha256" IS NOT NULL)
    )
);
CREATE UNIQUE INDEX "user_photos_tenant_user_key" ON "user_photos"("tenant_id", "user_id");
ALTER TABLE "user_photos" ADD CONSTRAINT "user_photos_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_photos" ADD CONSTRAINT "user_photos_user_fkey"
  FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TRIGGER user_photos_refuse_delete BEFORE DELETE ON user_photos FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER user_photos_refuse_truncate BEFORE TRUNCATE ON user_photos FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

ALTER TABLE "user_photos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_photos" FORCE ROW LEVEL SECURITY;
CREATE POLICY user_photos_app_all ON user_photos
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE user_photos TO hospigo_app;
GRANT UPDATE ("storage_key", "content_type", "byte_size", "sha256", "updated_at") ON TABLE user_photos TO hospigo_app;
GRANT ALL ON TABLE user_photos TO hospigo_owner;

CREATE TABLE "hq_user_photos" (
    "id" TEXT NOT NULL,
    "hq_user_id" TEXT NOT NULL,
    "storage_key" TEXT,
    "content_type" TEXT,
    "byte_size" INTEGER,
    "sha256" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hq_user_photos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hq_user_photos_type_chk" CHECK ("content_type" IS NULL OR "content_type" IN ('image/jpeg', 'image/png')),
    CONSTRAINT "hq_user_photos_size_chk" CHECK ("byte_size" IS NULL OR ("byte_size" > 0 AND "byte_size" <= 2097152)),
    CONSTRAINT "hq_user_photos_whole_chk" CHECK (
      ("storage_key" IS NULL AND "content_type" IS NULL AND "byte_size" IS NULL AND "sha256" IS NULL)
      OR ("storage_key" IS NOT NULL AND "content_type" IS NOT NULL AND "byte_size" IS NOT NULL AND "sha256" IS NOT NULL)
    )
);
CREATE UNIQUE INDEX "hq_user_photos_hq_user_id_key" ON "hq_user_photos"("hq_user_id");
ALTER TABLE "hq_user_photos" ADD CONSTRAINT "hq_user_photos_hq_user_id_fkey"
  FOREIGN KEY ("hq_user_id") REFERENCES "hq_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TRIGGER hq_user_photos_refuse_delete BEFORE DELETE ON hq_user_photos FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER hq_user_photos_refuse_truncate BEFORE TRUNCATE ON hq_user_photos FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

GRANT SELECT, INSERT ON TABLE hq_user_photos TO hospigo_hq;
GRANT UPDATE ("storage_key", "content_type", "byte_size", "sha256", "updated_at") ON TABLE hq_user_photos TO hospigo_hq;
GRANT ALL ON TABLE hq_user_photos TO hospigo_owner;
