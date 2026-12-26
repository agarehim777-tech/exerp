# ExERP istifadəçi bələdçiləri

Hər rol üçün bir səhifəlik qısa təlimat. Pilot şirkətin hər istifadəçisi öz bölməsini və "Hamı üçün" bölməsini oxuyur.

Menyu adları sistemdəki kimi yazılıb. Bir düymə görünmürsə, sizin rolunuzun o əməliyyata icazəsi yoxdur. Bu halda adminə müraciət edin.

| Rol | Dəyişir | Yalnız baxır | Görmür |
|---|---|---|---|
| Satıcı | Satış, müştəri, müqavilə, kreditlə satışın ilkin ödənişi və başladılması | Kredit, faktura, anbar, təhvil-təslim | Kassa jurnalı, xərclər, mühasibat, maaşlar |
| Kassir | Kassa, xərc, kredit ödənişi, faktura | Satış, müştəri | Mühasibat, maaşlar |
| Anbardar | Anbar, sayım, təhvil-təslim | Satış, satınalma, istehsal | Kassa, mühasibat, maaşlar |
| Mühasib | Mühasibat, kassa, vergi, satınalma, əməkhaqqı, KPI, hesabatlar | Satış, müştəri, anbar | İstifadəçilər və rollar |

Mühasibat dövrünü bağlamaq, hesablar planını və əməkdaş siyahısını dəyişmək, istifadəçi dəvət etmək yalnız Sahib və Admin üçündür.

---

## Hamı üçün

**Giriş.** Admin sizi e-poçtla dəvət edir. Dəvət məktubundakı linklə parol təyin edin. Parolu heç kimlə paylaşmayın.

**Problem olanda:**
1. **Dəstək və tapşırıqlar** səhifəsini açın və **Yeni sorğu** düyməsini basın.
2. Nə etdiyinizi, nə gözlədiyinizi və nə baş verdiyini yazın. Sənəd nömrəsini (sifariş, müqavilə, qəbz) əlavə edin, mümkünsə ekran şəkli də.
3. Səhv məbləğ və ya itən məlumat görsəniz, həmin əməliyyatı təkrarlamayın. Sorğunu yazın və cavab gözləyin.

**Qaydalar:**
- Bir əməliyyatı iki dəfə göndərməyin. Düymə "...edilir" yazırsa, gözləyin. Sistem təkrar basmanı bloklayır, amma ikinci pəncərədən göndərilən yeni sorğu yeni əməliyyat sayılır.
- Pilot dövründə köhnə uçotu da aparın. Hər həftə rəqəmlər tutuşdurulur, ona görə də əməliyyatı hər iki yerdə eyni günə yazın.
- Ekrandakı rəqəm köhnə uçotla uyğun gəlmirsə, düzəltməyə çalışmayın. Dəstək sorğusu yazın.

---

## Satış meneceri (rol: Satıcı)

**Yeni satış**
1. **Satışlar** səhifəsində **Yeni satış yarat** düyməsini basın.
2. **Müştəri axtar və seç.** Müştəri yoxdursa, əvvəlcə **Müştərilər** səhifəsində FİN kodu ilə yaradın. Eyni FİN ilə ikinci müştəri yaratmayın.
3. **Məhsul axtar və seç**, miqdarı və **Rezerv anbarı**nı göstərin. Satış anbarda rezerv yaradır, məhsul təhvilə qədər başqasına satılmır.
4. **Ödəniş tipi**:
   - **Nağd**: ödəniş kassaya düşür.
   - **Kredit**: **Beh məbləği** (indi ödənilən) və **Kredit müddəti**ni seçin. Aylıq ödəniş avtomatik hesablanır.
5. **Satıcı axtar və seç**, bonus faizi avtomatik gəlir. Yadda saxlayın.

**Kreditlə satışdan sonra**
- Satış **Təhvil İdarəetməsi**nə düşür. Anbar məhsulu təhvil verəndən sonra kredit **Kredit İdarəetməsi** səhifəsində **Başlatma gözləyir** siyahısında görünür.
- Krediti maliyyə əməkdaşı başladır (**Krediti başlat**, başlanma tarixi ilə). Ödəniş qrafiki bundan sonra yaranır.

**Müştəri kartı**
- **Müştərilər** səhifəsində müştəriyə klikləyin. 360° görünüşdə satışlar, kreditlər, gecikmələr və ödənişlər bir yerdədir. Yeni kredit verməzdən əvvəl buradakı gecikmələrə baxın.

**Etməyin:** satışı silib yenidən yaratmayın. Düzəliş lazımdırsa, satışın öz düzəliş/ləğv əməliyyatından istifadə edin, alınmasa dəstəyə yazın.

---

## Kassir (rol: Kassir)

**Kredit üzrə ödəniş qəbulu**
1. **Kredit İdarəetməsi** səhifəsinə keçin. **Bu gün və gecikmiş ödənişlər** siyahısından və ya axtarışdan müştərini tapın.
2. **Kredit üzrə ödəniş götür** düyməsini basın. **Qəbul ediləcək məbləğ**i yazın. Gecikmə faizi alınırsa, onu ayrıca **Gecikmə faizi** sahəsinə yazın.
3. Ödəniş əvvəlcə ən köhnə ödənilməmiş aya yazılır. Qəbz nömrəsi avtomatik verilir və məbləğ kassaya mədaxil olur.

**Kredit başlatma**
- **Başlatma gözləyir** siyahısındakı kredit üçün **Krediti başlat** düyməsini basın və tarixi seçin. Beh tam ödənməyibsə, əvvəlcə **Qalıq ilkin ödənişi qəbul et** ilə qalığı qəbul edin.

**Kassa & Xərclər**
- **Mədaxil / Məxaric**: məbləğ, hesab (kassa və ya bank), kateqoriya və izah. İzahı sənəd nömrəsi ilə yazın.
- **Daxili transfer**: kassadan banka və ya əksinə. Bunu mədaxil+məxaric kimi iki ayrı əməliyyatla etməyin.
- **Xərclər**: xərc **Təsdiq gözləyir** statusunda yaranır və təsdiqdən sonra kassadan çıxır.

**Gün sonu**
- Kassa hesabının sistemdəki qalığını fiziki kassa ilə tutuşdurun. Fərq varsa, həmin gün dəstəyə yazın.

**Etməyin:** başqa müştərinin borcunu "sonra düzəldərik" deyə bir kreditə yazmayın. Səhv qəbul olunan ödənişi əl ilə məxaric etməyin, dəstəyə yazın.

---

## Anbar əməkdaşı (rol: Anbardar)

**Təhvil**
1. **Təhvil İdarəetməsi** səhifəsində **Təhvil növbəsi**ni açın və sifarişin **Təhvil kartı**na baxın.
2. **Təhvil verilməli məhsullar**ı yoxlayın, seriya/IMEI izlənən məhsulda düzgün nömrəni seçin.
3. Alanın adını (**Müştəri və ya nümayəndə**), **Ş/V və ya etibarnamə** nömrəsini və **Əməkdaşın adı və soyadı**nı yazın. Sonra **Təhvil verildi** düyməsini basın.
4. Kreditlə satışda kredit yalnız təhvildən sonra başladıla bilər. Ona görə təhvili ləngitməyin.

**Anbar idarəetməsi**
- **Qalıqlar**: hər anbar üzrə mövcud, rezervdə olan və satıla bilən miqdar.
- **Daxili transfer**: məhsulu bir anbardan digərinə köçürmək. Məhsul çıxan anbardan azalır, qəbul edən anbara artır.
- **Stok hərəkətləri**: Mədaxil, Məxaric və Düzəliş. Düzəlişdə səbəbi mütləq yazın (sayım fərqi, zədə, ...).
- Təchizatçıdan gələn mal **Satınalma** səhifəsində sifariş üzrə mədaxil edilir. Bu yol maya dəyərini də düzgün yazır, ona görə də malı birbaşa "Mədaxil" ilə qəbul etməyin.

**Həftəlik**
- Pilot yoxlaması üçün 5 təsadüfi məhsulun fiziki sayını sistemdəki qalıqla tutuşdurun.

**Etməyin:** satışı olan məhsulun qalığını Düzəliş ilə "uyğunlaşdırmayın". Əvvəlcə fərqin səbəbini tapın.

---

## Mühasib (rol: Mühasib)

**Gündəlik / həftəlik**
- **Satış fakturaları**: sifarişlər üzrə faktura və ödəniş statusu.
- **Debitor & Kreditor**: müştəri borcları, təchizatçı öhdəlikləri və gecikmə yaşı. Debitor borcunu **Kredit İdarəetməsi**ndəki portfel qalığı ilə tutuşdurun.
- **Kassa & Xərclər**: təsdiq gözləyən xərcləri yoxlayın.

**Mühasibat**
- **Mühasibat** səhifəsində hesablar planı, jurnal yazılışları, balans, P&L və cash flow var. **Jurnal export** ilə jurnalı xarici proqrama ixrac edə bilərsiniz.
- Satış, ödəniş, mədaxil və istehsal yazılışları avtomatik yaranır. Avtomatik yazılışı əl ilə dəyişməyin, düzəliş üçün ayrıca yazılış edin.

**Ay sonu**
1. Ay bağlanışı yoxlama siyahısını keçin. Kassa qalıqları, bank çıxarışı, debitor və anbar qalığı yoxlanır.
2. **İnsan Resursları**ndakı maaş hesablamasını 3 işçi üçün əl ilə yoxlayın: gəlir vergisi, DSMF, işsizlikdən sığorta və icbari tibbi sığorta (2% / 0,5%). Rəqəmlər qəpiyinə qədər uyğun olmalıdır.
3. Hər şey uyğundursa, dövrü kilidləyin. Kilidli dövrə sonradan maliyyə əməliyyatı yazıla bilmir.

**Başlanğıc qalıqlar (yalnız pilotun əvvəlində)**
- Köhnə sistemdən gələn kreditlər **Kredit İdarəetməsi**ndə mənbə olaraq **Başlanğıc qalıq** kimi görünür. Onlar pilot dövrünün satış gəlirinə və mayasına daxil deyil, satış köhnə sistemdə olub. Onlar üzrə yeni ödənişlər isə adi qaydada kassaya düşür.

**Hesabatlar**
- **Hesabatlar & Analitika** səhifəsindəki rəqəmlər serverdə hesablanır. PDF/CSV ixracı həftəlik tutuşdurma üçün saxlayın.
