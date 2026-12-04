# Materiallar: sinif seçimi

Material yaradanda/redaktə edəndə "Hansı siniflər görsün?" bölməsində müəllimin sinif qrupları (Siniflər bölməsi) çıxır.
- Sinif seçilməsə: material hamıya görünür (əvvəlki kimi, "Hamıya açıq / Yalnız qeydiyyatlı" seçiminə görə).
- Bir və ya bir neçə sinif seçilsə: material yalnız həmin siniflərin şagirdlərinə görünür və yüklənir. Qonaq və başqa sinif görmür, birbaşa link də 404 verir (qonaq giriş səhifəsinə yönləndirilir).
- Admin hamısını görür; müəllif və seçilmiş sinfin müəllimi də görür.
- Müəllim yalnız öz siniflərini seçə bilər (server də yoxlayır). Admin hər sinfi seçə bilər.

Quraşdırma
1. Neon SQL Editor-da `drizzle/0007_material_classes.sql` faylını işlədin (təkrar işlətmək təhlükəsizdir).
2. Faylları öz yerinə köçürün, `npm run build`.
