-- Esse tapşırıqları. İdempotentdir: təkrar işə salmaq zərər vermir.
CREATE TABLE IF NOT EXISTS "essay_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid,
	"class_id" uuid NOT NULL,
	"title" varchar(200) NOT NULL,
	"instructions" text,
	"max_score" integer DEFAULT 10 NOT NULL,
	"due_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "essay_tasks_max_ck" CHECK ("max_score" between 1 and 100)
);
CREATE TABLE IF NOT EXISTS "essay_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"body" text,
	"file_url" text,
	"file_name" varchar(200),
	"file_size" integer,
	"status" varchar(12) DEFAULT 'submitted' NOT NULL,
	"score" integer,
	"feedback" text,
	"graded_by" uuid,
	"graded_at" timestamp with time zone,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "essay_submissions_status_ck" CHECK ("status" in ('submitted', 'graded')),
	CONSTRAINT "essay_submissions_content_ck" CHECK ("body" is not null or "file_url" is not null),
	CONSTRAINT "essay_submissions_score_ck" CHECK ("score" is null or "score" >= 0)
);
DO $$ BEGIN
  ALTER TABLE "essay_tasks" ADD CONSTRAINT "essay_tasks_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "essay_tasks" ADD CONSTRAINT "essay_tasks_class_id_class_groups_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."class_groups"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "essay_submissions" ADD CONSTRAINT "essay_submissions_task_id_essay_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."essay_tasks"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "essay_submissions" ADD CONSTRAINT "essay_submissions_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "essay_submissions" ADD CONSTRAINT "essay_submissions_graded_by_users_id_fk" FOREIGN KEY ("graded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "essay_tasks_class_idx" ON "essay_tasks" USING btree ("class_id");
CREATE INDEX IF NOT EXISTS "essay_tasks_teacher_idx" ON "essay_tasks" USING btree ("teacher_id");
CREATE UNIQUE INDEX IF NOT EXISTS "essay_submissions_task_student_uq" ON "essay_submissions" USING btree ("task_id","student_id");
CREATE INDEX IF NOT EXISTS "essay_submissions_student_idx" ON "essay_submissions" USING btree ("student_id");
