-- Materialları siniflərə görə məhdudlaşdırmaq üçün (Neon SQL Editor-da işlədin, təkrar işlətmək olar).
ALTER TABLE "library_materials" ADD COLUMN IF NOT EXISTS "class_only" boolean DEFAULT false NOT NULL;

CREATE TABLE IF NOT EXISTS "library_material_classes" (
	"material_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	CONSTRAINT "library_material_classes_material_id_class_id_pk" PRIMARY KEY("material_id","class_id")
);

DO $$ BEGIN
  ALTER TABLE "library_material_classes" ADD CONSTRAINT "library_material_classes_material_id_library_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."library_materials"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "library_material_classes" ADD CONSTRAINT "library_material_classes_class_id_class_groups_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."class_groups"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "library_material_classes_class_idx" ON "library_material_classes" USING btree ("class_id");
