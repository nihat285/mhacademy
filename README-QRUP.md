# Material qrupu (bir materialda bir neçə PDF)

## Nə dəyişir
- Müəllim/admin materialı yükləyəndə **bir neçə PDF** seçə bilər (və ya ardıcıl əlavə edə bilər). Tək fayl = əvvəlki kimi material, "Yüklə" düyməsi birbaşa yükləyir.
- 2 və daha çox fayl = **material qrupu**. Kartda "Material qrupunu aç" yazılır, qrup səhifəsində (`/materiallar/[id]`) bütün fayllar siyahı ilə görünür və hər biri ayrıca yüklənir.
- Redaktə zamanı qrupa fayl əlavə etmək və ya ayrı-ayrı faylları silmək olur (ən azı 1 fayl qalmalıdır, ən çoxu 30).
- Sinif seçimi, giriş (hamı/qeydiyyatlı), "gizli" qaydaları qrup səviyyəsində əvvəlki kimidir. Fayl linkləri heç vaxt səhifəyə yazılmır, hər yükləmə giriş yoxlamasından keçir.
- Forma mətnindəki səhv "10 MB" xəbərdarlığı düzəldildi (limit 50 MB idi).

## Quraşdırma (bu ardıcıllıqla)
1. **Əvvəl SQL:** Neon SQL Editor-də `drizzle/0010_material_files.sql` faylını işə sal. Təkrar işə salmaq zərərsizdir. Köhnə materialların faylı yeni cədvələ avtomatik köçürülür, onlara toxunulmur.
2. Faylları eyni yollara at (11 fayl, hamısı bu zipdədir). `drizzle.config.ts`-ə toxunma, `material-schema.ts` artıq siyahıdadır.
3. `npm run build`, xəta yoxdursa:
```
git add .
git commit -m "Material qrupu: bir materialda bir neçə PDF"
git push
```

## Dəyişən / yeni fayllar
- `drizzle/0010_material_files.sql` (yeni)
- `src/db/material-schema.ts` (`file_count` sütunu, `library_material_files` cədvəli)
- `src/lib/materials/rules.ts`, `src/lib/materials/service.ts`
- `src/app/actions/library-materials.ts`
- `src/components/materials/material-form.tsx`, `staff-pages.tsx`, `material-card.tsx`
- `src/app/(site)/materiallar/[id]/page.tsx` (yeni: qrup səhifəsi)
- `src/app/(site)/materiallar/[id]/yukle/route.ts` (`?f=<fayl id>` dəstəyi)

Əgər bu fayllardan birini zip-dən sonra əl ilə dəyişmisənsə, üzərinə yazılacaq. `material-card.tsx` və `staff-pages.tsx` sənin göndərdiyin cari versiyaya əsaslanır.

## Yoxlama
1. Müəllim hesabı: Yeni material → 3 PDF seç → saxla. Siyahıda "3 fayl · qrup" nişanı görünməlidir.
2. Şagird/ziyarətçi: `/materiallar` → həmin kartda "Material qrupunu aç" → 3 fayl, hər birini yüklə.
3. Tək fayllı köhnə material hələ də "Yüklə" ilə birbaşa yüklənməlidir.
4. Redaktə: qrupdan bir faylı "Sil" ilə işarələ, bir yenisini əlavə et, saxla.

## Test vəziyyəti
Real Postgres-də 16 test keçdi (iki dəfə ardıcıl): SQL-in təkrar işləməsi və köhnə materialın köçürülməsi, 3 fayllı qrup yaratma, fayl əlavə/silmə, son faylı silməyə qadağa, 30 fayl limiti, sinif-only qrupun görünməsi (qonaq/üzv/üzv olmayan), gizli material, silmədə bütün faylların qaytarılması. Forma və səhifələr (`.tsx`) yalnız sintaksis yoxlamasından keçib, onları sənin layihəndə `npm run build` ilə yoxlamaq lazımdır.

## Məhdudiyyətlər
- Faylların sırası yükləmə sırasıdır (əl ilə yerdəyişmə yoxdur).
- Yükləmə zamanı forma "Fayllar hələ yüklənir" xəbərdarlığı verir, ona görə yükləmə bitəndən sonra saxla.
- Yüklənib sonra "Çıxar" ilə çıxarılan fayl saxlama yerində (Blob) qalır, saytda görünmür. Bu, əvvəlki tək fayl formasında da belə idi.
