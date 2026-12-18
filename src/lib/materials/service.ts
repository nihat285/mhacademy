import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { libraryMaterialFiles, libraryMaterials, materialClasses } from "@/db/material-schema";
import { classGroups, classMembers, subjects, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { can, type Actor } from "@/lib/permissions";
import { MAX_FILES_PER_MATERIAL, escapeLike, totalSize, type MaterialInput } from "./rules";

export class MaterialError extends Error {
  constructor(public code: "not_found" | "forbidden" | "invalid", message: string) {
    super(message);
  }
}

type Who = Pick<Actor, "id" | "role" | "permissions">;
export type Viewer = { id: string; role: string } | null;
type Row = typeof libraryMaterials.$inferSelect;
export interface FileInput { url: string; name: string; size: number | null }

/** Admin: everything. Teacher: needs "lessons.manage" and only their own materials. */
export const canManageLibrary = (actor: Who) => actor.role === "admin" || (actor.role === "teacher" && can(actor, "lessons.manage"));
const canEditRow = (actor: Who, r: Pick<Row, "authorId">) => actor.role === "admin" || (canManageLibrary(actor) && r.authorId === actor.id);

async function loadEditable(actor: Who, id: string): Promise<Row> {
  const [r] = await db.select().from(libraryMaterials).where(eq(libraryMaterials.id, id)).limit(1);
  if (!r || !canEditRow(actor, r)) throw new MaterialError("not_found", "Material tapılmadı.");
  return r;
}

export const PAGE_SIZE = 60;

/**
 * Who sees a material. Open materials: everyone. Class-only materials: admins, the author, teachers of the selected
 * classes and students who are members of one of them. Guests never see class-only materials.
 */
function visibleTo(viewer: Viewer): SQL {
  const open = eq(libraryMaterials.classOnly, false);
  if (!viewer) return open;
  if (viewer.role === "admin") return sql`true`;
  const linked = (cond: SQL) => sql`exists (select 1 from ${materialClasses} where ${materialClasses.materialId} = ${libraryMaterials.id} and ${cond})`;
  const asStudent = linked(sql`${materialClasses.classId} in (select ${classMembers.classId} from ${classMembers} where ${classMembers.studentId} = ${viewer.id})`);
  const asTeacher: SQL[] =
    viewer.role === "teacher"
      ? [eq(libraryMaterials.authorId, viewer.id), linked(sql`${materialClasses.classId} in (select ${classGroups.id} from ${classGroups} where ${classGroups.teacherId} = ${viewer.id})`)]
      : [];
  return or(open, asStudent, ...asTeacher) as SQL;
}

/** Public list. The file url is deliberately NOT selected: it never reaches the browser. */
export async function listPublicMaterials(f: { subjectId?: string; grade?: number; q?: string }, viewer: Viewer = null) {
  const q = f.q?.trim().slice(0, 80);
  const where = and(
    eq(libraryMaterials.published, true),
    visibleTo(viewer),
    f.subjectId ? eq(libraryMaterials.subjectId, f.subjectId) : undefined,
    // A material for "all grades" (null) matches every grade filter.
    f.grade ? or(eq(libraryMaterials.grade, f.grade), sql`${libraryMaterials.grade} is null`) : undefined,
    q ? or(ilike(libraryMaterials.title, `%${escapeLike(q)}%`), ilike(libraryMaterials.description, `%${escapeLike(q)}%`)) : undefined,
  );
  return db
    .select({
      id: libraryMaterials.id, title: libraryMaterials.title, description: libraryMaterials.description, grade: libraryMaterials.grade,
      access: libraryMaterials.access, sizeBytes: libraryMaterials.sizeBytes, downloads: libraryMaterials.downloads, fileCount: libraryMaterials.fileCount,
      subjectName: subjects.name, subjectId: libraryMaterials.subjectId, createdAt: libraryMaterials.createdAt,
    })
    .from(libraryMaterials)
    .innerJoin(subjects, eq(subjects.id, libraryMaterials.subjectId))
    .where(where)
    .orderBy(desc(libraryMaterials.createdAt))
    .limit(PAGE_SIZE);
}

export async function listSubjectOptions() {
  return db.select({ id: subjects.id, name: subjects.name }).from(subjects).orderBy(subjects.sortOrder, subjects.name);
}

/**
 * For the download route. "login": class-only material and no signed-in user; "missing": not found or not for this user.
 * `fileId` picks one file of a material group; without it the first file is returned (single-file materials).
 */
export async function getForDownload(id: string, viewer: Viewer = null, fileId?: string) {
  const [r] = await db
    .select({ id: libraryMaterials.id, fileUrl: libraryMaterials.fileUrl, access: libraryMaterials.access, classOnly: libraryMaterials.classOnly })
    .from(libraryMaterials)
    .where(and(eq(libraryMaterials.id, id), eq(libraryMaterials.published, true)))
    .limit(1);
  if (!r) return { status: "missing" as const };
  if (r.classOnly && !viewer) return { status: "login" as const };
  const [ok] = await db.select({ id: libraryMaterials.id }).from(libraryMaterials).where(and(eq(libraryMaterials.id, id), visibleTo(viewer))).limit(1);
  if (!ok) return { status: "missing" as const };
  let fileUrl = r.fileUrl;
  if (fileId) {
    const [f] = await db
      .select({ fileUrl: libraryMaterialFiles.fileUrl })
      .from(libraryMaterialFiles)
      .where(and(eq(libraryMaterialFiles.id, fileId), eq(libraryMaterialFiles.materialId, id)))
      .limit(1);
    if (!f) return { status: "missing" as const };
    fileUrl = f.fileUrl;
  }
  // Class-only materials are for signed-in class members, so the public/members switch does not apply to them.
  return { status: "ok" as const, id: r.id, fileUrl, access: r.classOnly ? "members" : r.access };
}

/** The page of one material (group): its data and its files WITHOUT urls. Same visibility rules as the download route. */
export async function getGroup(id: string, viewer: Viewer = null) {
  const [m] = await db
    .select({
      id: libraryMaterials.id, title: libraryMaterials.title, description: libraryMaterials.description, grade: libraryMaterials.grade,
      access: libraryMaterials.access, classOnly: libraryMaterials.classOnly, downloads: libraryMaterials.downloads,
      sizeBytes: libraryMaterials.sizeBytes, fileCount: libraryMaterials.fileCount, subjectName: subjects.name,
    })
    .from(libraryMaterials)
    .innerJoin(subjects, eq(subjects.id, libraryMaterials.subjectId))
    .where(and(eq(libraryMaterials.id, id), eq(libraryMaterials.published, true)))
    .limit(1);
  if (!m) return { status: "missing" as const };
  if (m.classOnly && !viewer) return { status: "login" as const };
  const [ok] = await db.select({ id: libraryMaterials.id }).from(libraryMaterials).where(and(eq(libraryMaterials.id, id), visibleTo(viewer))).limit(1);
  if (!ok) return { status: "missing" as const };
  const files = await db
    .select({ id: libraryMaterialFiles.id, name: libraryMaterialFiles.fileName, sizeBytes: libraryMaterialFiles.sizeBytes })
    .from(libraryMaterialFiles)
    .where(eq(libraryMaterialFiles.materialId, id))
    .orderBy(libraryMaterialFiles.position, libraryMaterialFiles.createdAt);
  // A material that has no file rows (created before groups existed and not backfilled) still has its one file.
  const list: { id: string | null; name: string; sizeBytes: number | null }[] = files.length ? files : [{ id: null, name: m.title, sizeBytes: m.sizeBytes }];
  return { status: "ok" as const, material: { ...m, access: m.classOnly ? "members" : m.access }, files: list };
}

/** Files of a material for the edit form (no urls). Call only after getEditable. */
export async function getMaterialFiles(id: string) {
  return db
    .select({ id: libraryMaterialFiles.id, name: libraryMaterialFiles.fileName, sizeBytes: libraryMaterialFiles.sizeBytes })
    .from(libraryMaterialFiles)
    .where(eq(libraryMaterialFiles.materialId, id))
    .orderBy(libraryMaterialFiles.position, libraryMaterialFiles.createdAt);
}

export async function countDownload(id: string) {
  await db.update(libraryMaterials).set({ downloads: sql`${libraryMaterials.downloads} + 1` }).where(eq(libraryMaterials.id, id));
}

export async function listManageMaterials(actor: Who) {
  if (!canManageLibrary(actor)) throw new MaterialError("forbidden", "Bu əməliyyat üçün icazəniz yoxdur.");
  const rows = await db
    .select({
      id: libraryMaterials.id, title: libraryMaterials.title, grade: libraryMaterials.grade, access: libraryMaterials.access,
      published: libraryMaterials.published, downloads: libraryMaterials.downloads, sizeBytes: libraryMaterials.sizeBytes, fileCount: libraryMaterials.fileCount,
      classOnly: libraryMaterials.classOnly, subjectName: subjects.name, createdAt: libraryMaterials.createdAt,
    })
    .from(libraryMaterials)
    .innerJoin(subjects, eq(subjects.id, libraryMaterials.subjectId))
    .where(actor.role === "admin" ? undefined : eq(libraryMaterials.authorId, actor.id))
    .orderBy(desc(libraryMaterials.createdAt))
    .limit(300);
  const classes = rows.length
    ? await db
        .select({ materialId: materialClasses.materialId, name: classGroups.name })
        .from(materialClasses)
        .innerJoin(classGroups, eq(classGroups.id, materialClasses.classId))
        .where(inArray(materialClasses.materialId, rows.map((r) => r.id)))
        .orderBy(classGroups.name)
    : [];
  const names = new Map<string, string[]>();
  for (const c of classes) names.set(c.materialId, [...(names.get(c.materialId) ?? []), c.name]);
  return rows.map((r) => ({ ...r, classNames: names.get(r.id) ?? [] }));
}

export interface ClassOption { id: string; name: string; grade: number | null; teacherName: string }

/** Classes the actor may pick: a teacher's own groups, or every group for an admin. */
export async function listClassOptions(actor: Who): Promise<ClassOption[]> {
  if (!canManageLibrary(actor)) throw new MaterialError("forbidden", "Bu əməliyyat üçün icazəniz yoxdur.");
  return db
    .select({ id: classGroups.id, name: classGroups.name, grade: classGroups.grade, teacherName: users.name })
    .from(classGroups)
    .innerJoin(users, eq(users.id, classGroups.teacherId))
    .where(actor.role === "admin" ? undefined : eq(classGroups.teacherId, actor.id))
    .orderBy(classGroups.grade, classGroups.name)
    .limit(500);
}

export async function getMaterialClassIds(id: string): Promise<string[]> {
  const rows = await db.select({ classId: materialClasses.classId }).from(materialClasses).where(eq(materialClasses.materialId, id));
  return rows.map((r) => r.classId);
}

/** Every requested class must exist, and a teacher may only pick their own. */
async function checkClasses(actor: Who, ids: string[]) {
  if (!ids.length) return;
  const rows = await db.select({ id: classGroups.id, teacherId: classGroups.teacherId }).from(classGroups).where(inArray(classGroups.id, ids));
  if (rows.length !== ids.length) throw new MaterialError("not_found", "Seçilmiş siniflərdən biri tapılmadı.");
  if (actor.role !== "admin" && rows.some((r) => r.teacherId !== actor.id)) throw new MaterialError("forbidden", "Yalnız öz siniflərinizi seçə bilərsiniz.");
}

export async function createMaterial(actor: Who, data: MaterialInput, files: FileInput[], classIds: string[] = []): Promise<string> {
  if (!canManageLibrary(actor)) throw new MaterialError("forbidden", "Bu əməliyyat üçün icazəniz yoxdur.");
  if (files.length < 1) throw new MaterialError("invalid", "Ən azı bir PDF faylı yükləyin.");
  if (files.length > MAX_FILES_PER_MATERIAL) throw new MaterialError("invalid", `Bir materialda ən çox ${MAX_FILES_PER_MATERIAL} fayl ola bilər.`);
  await checkClasses(actor, classIds);
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(libraryMaterials)
      .values({ ...data, authorId: actor.id, fileUrl: files[0].url, sizeBytes: totalSize(files), fileCount: files.length, classOnly: classIds.length > 0 })
      .returning({ id: libraryMaterials.id });
    await tx.insert(libraryMaterialFiles).values(files.map((f, i) => ({ materialId: row.id, fileUrl: f.url, fileName: f.name, sizeBytes: f.size, position: i })));
    if (classIds.length) await tx.insert(materialClasses).values(classIds.map((classId) => ({ materialId: row.id, classId })));
    return row.id;
  });
  await audit(actor.id, "material.create", "library_material", id, { files: files.length });
  return id;
}

export async function getEditable(actor: Who, id: string) {
  return loadEditable(actor, id);
}

/**
 * Saves the material. `change.add` are new files (already verified), `change.removeIds` are ids of files to drop.
 * Returns the urls of the removed files so the caller can delete them from storage.
 */
export async function updateMaterial(actor: Who, id: string, data: MaterialInput, change: { add: FileInput[]; removeIds: string[] } = { add: [], removeIds: [] }, classIds: string[] = []): Promise<string[]> {
  const old = await loadEditable(actor, id);
  await checkClasses(actor, classIds);
  let finalIds = classIds;
  if (actor.role !== "admin") {
    // A teacher only sees their own classes in the form, so links to someone else's class (set by an admin) must survive the save.
    const own = new Set((await db.select({ id: classGroups.id }).from(classGroups).where(eq(classGroups.teacherId, actor.id))).map((r) => r.id));
    const kept = (await getMaterialClassIds(id)).filter((c) => !own.has(c));
    finalIds = [...new Set([...classIds, ...kept])];
  }
  const removedUrls = await db.transaction(async (tx) => {
    let existing = await tx.select().from(libraryMaterialFiles).where(eq(libraryMaterialFiles.materialId, id)).orderBy(libraryMaterialFiles.position, libraryMaterialFiles.createdAt);
    if (!existing.length) {
      // Created before groups existed and not backfilled: register its one file first.
      existing = await tx.insert(libraryMaterialFiles).values({ materialId: id, fileUrl: old.fileUrl, fileName: old.title.slice(0, 150), sizeBytes: old.sizeBytes, position: 0 }).returning();
    }
    const drop = new Set(change.removeIds);
    const removed = existing.filter((f) => drop.has(f.id));
    const kept = existing.filter((f) => !drop.has(f.id));
    const total = kept.length + change.add.length;
    if (total < 1) throw new MaterialError("invalid", "Materialda ən azı bir fayl qalmalıdır.");
    if (total > MAX_FILES_PER_MATERIAL) throw new MaterialError("invalid", `Bir materialda ən çox ${MAX_FILES_PER_MATERIAL} fayl ola bilər.`);
    if (removed.length) await tx.delete(libraryMaterialFiles).where(and(eq(libraryMaterialFiles.materialId, id), inArray(libraryMaterialFiles.id, removed.map((f) => f.id))));
    const start = kept.length ? Math.max(...kept.map((f) => f.position)) + 1 : 0;
    if (change.add.length) await tx.insert(libraryMaterialFiles).values(change.add.map((f, i) => ({ materialId: id, fileUrl: f.url, fileName: f.name, sizeBytes: f.size, position: start + i })));
    const all = [...kept.map((f) => ({ url: f.fileUrl, size: f.sizeBytes })), ...change.add.map((f) => ({ url: f.url, size: f.size }))];
    await tx
      .update(libraryMaterials)
      .set({ ...data, fileUrl: all[0].url, sizeBytes: totalSize(all), fileCount: all.length, classOnly: finalIds.length > 0, updatedAt: new Date() })
      .where(eq(libraryMaterials.id, id));
    await tx.delete(materialClasses).where(eq(materialClasses.materialId, id));
    if (finalIds.length) await tx.insert(materialClasses).values(finalIds.map((classId) => ({ materialId: id, classId })));
    return removed.map((f) => f.fileUrl);
  });
  await audit(actor.id, "material.update", "library_material", id, { added: change.add.length, removed: removedUrls.length });
  return removedUrls;
}

/** Returns every file url of the material so the caller can delete the files from storage. */
export async function deleteMaterial(actor: Who, id: string): Promise<string[]> {
  const old = await loadEditable(actor, id);
  const files = await db.select({ fileUrl: libraryMaterialFiles.fileUrl }).from(libraryMaterialFiles).where(eq(libraryMaterialFiles.materialId, id));
  await db.delete(libraryMaterials).where(eq(libraryMaterials.id, id));
  await audit(actor.id, "material.delete", "library_material", id);
  return [...new Set([old.fileUrl, ...files.map((f) => f.fileUrl)])];
}
