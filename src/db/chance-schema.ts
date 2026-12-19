import { sql } from "drizzle-orm";
import { check, index, numeric, pgTable, primaryKey, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { users } from "./schema";

/**
 * "Mənim şansım": what a student aims for. Added through its own schema file:
 * drizzle.config.ts → schema: [..., "./src/db/chance-schema.ts"].
 */

/** Which DİM group the student prepares for and the (self-reported) graduation-exam score out of 300. */
export const admissionProfiles = pgTable(
  "admission_profiles",
  {
    userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    /** "1rk", "1ri", "2", "3dt", "3tc" or "4": see PROFILES in lib/chance/rules.ts. */
    profile: varchar("profile", { length: 4 }).notNull(),
    graduationScore: numeric("graduation_score", { precision: 4, scale: 1 }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("admission_profiles_profile_ck", sql`${t.profile} in ('1rk', '1ri', '2', '3dt', '3tc', '4')`),
    check("admission_profiles_grad_ck", sql`${t.graduationScore} is null or ${t.graduationScore} between 0 and 300`),
  ],
);

/** Up to 5 specialties a student aims for. Stored by code + language, resolved against the newest admission year. */
export const admissionTargets = pgTable(
  "admission_targets",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 8 }).notNull(),
    lang: varchar("lang", { length: 2 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.code, t.lang] }), index("admission_targets_user_idx").on(t.userId)],
);
