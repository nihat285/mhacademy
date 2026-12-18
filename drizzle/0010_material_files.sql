-- Material qrupu: bir materialda bir neçə PDF. İdempotentdir: təkrar işə salmaq zərər vermir.
-- Mövcud materiallara toxunmur, onların faylı yeni cədvələ köçürülür (1 material = 1 fayl).
CREATE TABLE IF NOT EXISTS "library_material_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"material_id" uuid NOT NULL,
	"file_url" text NOT NULL,
	"file_name" varchar(200) NOT NULL,
	"size_bytes" integer,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
DO $$ BEGIN
  ALTER TABLE "library_material_files" ADD CONSTRAINT "library_material_files_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."library_materials"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "library_material_files_material_idx" ON "library_material_files" USING btree ("material_id","position");
ALTER TABLE "library_materials" ADD COLUMN IF NOT EXISTS "file_count" integer DEFAULT 1 NOT NULL;
-- Köhnə materialların faylını yeni cədvələ əlavə et (yalnız hələ faylı olmayanlar üçün).
INSERT INTO "library_material_files" ("material_id", "file_url", "file_name", "size_bytes", "position")
SELECT m."id", m."file_url", left(m."title", 150), m."size_bytes", 0
FROM "library_materials" m
WHERE NOT EXISTS (SELECT 1 FROM "library_material_files" f WHERE f."material_id" = m."id");
