-- I qrup iki altqrupa bölündü: RK (riyaziyyat-kimya) və Rİ (riyaziyyat-informatika).
-- 0011-i artıq işə salmısansa, bu fayl köhnə "1" seçimini "1rk"-ya çevirir və qaydanı yeniləyir. İdempotentdir.
ALTER TABLE "admission_profiles" DROP CONSTRAINT IF EXISTS "admission_profiles_profile_ck";
UPDATE "admission_profiles" SET "profile" = '1rk' WHERE "profile" = '1';
DO $$ BEGIN
  ALTER TABLE "admission_profiles" ADD CONSTRAINT "admission_profiles_profile_ck" CHECK ("profile" in ('1rk', '1ri', '2', '3dt', '3tc', '4'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
