import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, primaryKey, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { classGroups, subjects, users } from "./schema";

/**
 * Standalone study-material library (PDF notes, formula sheets, test collections …) shown on /materiallar.
 * Separate from `lesson_materials` (files attached to one lesson) and added through its own schema file:
 * drizzle.config.ts → schema: [..., "./src/db/material-schema.ts"].
 */
export const libraryMaterials = pgTable(
  "library_materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description"),
    /** 1–11, null = all grades. */
    grade: integer("grade"),
    /** "public" = anyone, "members" = signed-in users only. */
    access: varchar("access", { length: 10 }).notNull().default("public"),
    /**
     * Never sent to the browser: downloads go through /materiallar/[id]/yukle, which checks access first.
     * Mirrors the FIRST file of `library_material_files` so older code and single-file downloads keep working.
     */
    fileUrl: text("file_url").notNull(),
    /** Number of files in `library_material_files`. 1 = ordinary material, 2+ = material group. */
    fileCount: integer("file_count").notNull().default(1),
    mimeType: varchar("mime_type", { length: 100 }).notNull().default("application/pdf"),
    sizeBytes: integer("size_bytes"),
    /**
     * true = only the classes in `library_material_classes` (plus the author, the class teachers and admins) can see it.
     * Kept as its own flag so that deleting the last class never turns a restricted material public by accident.
     */
    classOnly: boolean("class_only").notNull().default(false),
    published: boolean("published").notNull().default(true),
    downloads: integer("downloads").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("library_materials_subject_idx").on(t.subjectId),
    index("library_materials_created_idx").on(t.createdAt),
    check("library_materials_access_ck", sql`${t.access} in ('public', 'members')`),
    check("library_materials_grade_ck", sql`${t.grade} is null or ${t.grade} between 1 and 11`),
  ],
);

/** The files of a material. A material with two or more files is shown as a "material group". */
export const libraryMaterialFiles = pgTable(
  "library_material_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    materialId: uuid("material_id").notNull().references(() => libraryMaterials.id, { onDelete: "cascade" }),
    /** Never sent to the browser: downloads go through /materiallar/[id]/yukle?f=<id>. */
    fileUrl: text("file_url").notNull(),
    fileName: varchar("file_name", { length: 200 }).notNull(),
    sizeBytes: integer("size_bytes"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("library_material_files_material_idx").on(t.materialId, t.position)],
);

/** Classes (teacher groups) a restricted material is shown to. */
export const materialClasses = pgTable(
  "library_material_classes",
  {
    materialId: uuid("material_id").notNull().references(() => libraryMaterials.id, { onDelete: "cascade" }),
    classId: uuid("class_id").notNull().references(() => classGroups.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.materialId, t.classId] }), index("library_material_classes_class_idx").on(t.classId)],
);
