# Esse modulu

Müəllim sinfinə esse tapşırığı verir → şagird mətn yazır və/və ya PDF/Word (.docx) yükləyir → müəllim oxuyub bal + rəy yazır → şagird nəticəni görür. Hər addımda bildiriş gedir.

## Qaydalar
- Tapşırıq bir sinif qrupuna verilir; müəllim yalnız **öz** siniflərini seçə bilər, admin hamısını.
- Şagird yalnız **öz sinfinin** tapşırıqlarını görür.
- Şagird qiymət verilənə qədər essesini dəyişə bilər. Qiymət verildikdən sonra kilidlənir (müəllim qiyməti yeniləyə bilər).
- Son tarix qoyulubsa, ondan sonra göndərmək/dəyişmək olmur (Bakı vaxtı).
- Fayl: yalnız PDF və ya .docx, ən çoxu 10 MB. Server faylın ilk baytlarını yoxlayır (PDF və ya zip başlığı).
- Fayl linki heç bir səhifəyə yazılmır; yalnız `/api/essays/[id]/fayl` vasitəsilə, sahibi şagird, tapşırığın müəllimi və ya admin üçün açılır.

## Quraşdırma (SIRA VACİBDİR)
1. **Əvvəlcə** Neon SQL Editor-də `drizzle/0008_essays.sql` faylını işə sal (təkrar işə salmaq zərərsizdir).
2. `drizzle.config.ts` → `schema` siyahısına `"./src/db/essay-schema.ts"` əlavə et.
3. Faylları eyni yollara at (`nav-config.ts` sənin faylının üzərinə yazılır — əgər sonradan dəyişmisənsə, yalnız 3 sətri əlavə et: `/panel/esseler`, `/muellim/esseler`, `/idare/esseler`).
4. `npm run build` → xəta yoxdursa:
```
git add .
git commit -m "Esse tapşırıqları: müəllim verir, şagird göndərir, müəllim qiymətləndirir"
git push
```

## Yoxlama siyahısı (özün bax)
- Müəllim hesabı: Esselər → Yeni tapşırıq → sinif seç → saxla.
- Şagird hesabı (həmin sinifdə): Esselər → tapşırıq → mətn yaz → göndər; sonra PDF ilə yoxla.
- Müəllim: tapşırığı aç → şagirdin adına bas → bal + rəy → saxla; şagirdin bildirişini yoxla.

## Bilməlisən
- Test: 13 test real Postgres-də keçdi (icazələr, sinif məhdudiyyəti, fayl saxla/əvəz/sil, qiymət, son tarix, silmə). Ancaq bu kodu sənin real layihədə build etməmişəm — `CForm`, `CField`, `Badge`, `PageHeader` kimi komponentlərin adlarını əvvəlki fayllarından götürmüşəm. Build xəta versə, mətnini göndər.
- Bildiriş cədvəlinin `type` sütununa `"essay"` yazılır. Əgər orada məhdud siyahı (enum) varsa, bildiriş yazılmaz, amma esse işləməyə davam edir (xəta log-a düşür).
- Yüklənən fayllar Vercel Blob-da "public" saxlanır (link təxmin olunmaz, amma kimsə linki bilsə açar). Link yalnız icazəli adama göstərilir.
- Mətnin avtomatik yoxlanması (AI) yoxdur — qiyməti müəllim verir.
