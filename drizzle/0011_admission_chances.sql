-- "Mənim şansım": şagirdin qrupu, buraxılış balı və hədəf ixtisasları. İdempotentdir: təkrar işə salmaq zərər vermir.
CREATE TABLE IF NOT EXISTS "admission_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"profile" varchar(4) NOT NULL,
	"graduation_score" numeric(4, 1),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admission_profiles_profile_ck" CHECK ("profile" in ('1rk', '1ri', '2', '3dt', '3tc', '4')),
	CONSTRAINT "admission_profiles_grad_ck" CHECK ("graduation_score" is null or "graduation_score" between 0 and 300)
);
CREATE TABLE IF NOT EXISTS "admission_targets" (
	"user_id" uuid NOT NULL,
	"code" varchar(8) NOT NULL,
	"lang" varchar(2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admission_targets_user_id_code_lang_pk" PRIMARY KEY("user_id","code","lang")
);
DO $$ BEGIN
  ALTER TABLE "admission_profiles" ADD CONSTRAINT "admission_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "admission_targets" ADD CONSTRAINT "admission_targets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "admission_targets_user_idx" ON "admission_targets" USING btree ("user_id");
