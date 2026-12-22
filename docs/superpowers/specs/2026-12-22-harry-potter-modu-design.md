# Harry Potter modu: tasarım

Durum: sohbet içinde adım adım onaylandı ("Başla geliştirmeye").

## Amaç
Girişte **Normal** veya **Harry Potter** seçilir. Harry Potter modu haritasız, yalnızca puanlı, tamamı Harry Potter kelimeleriyle oynanan ayrı bir oyun akışıdır. Normal moda yalnızca kelime eklenir, kuralları değişmez.

## Yaklaşımlar
- **Seçilen: aynı oda sisteminde ikinci oyun türü** (`gameType`). Kart, süre, çizim ve bağlantı kodu ortaktır; akış `worker/room/hp.ts` içindedir.
- Ayrı oyun kopyası: iki kod tabanı ayrışırdı, düzeltmeler iki kez yapılırdı.
- Normal akışı parametrelerle genişletmek: harita, çark ve seviye her yere sızardı, Normal modu bozma riski yüksekti.

## Kurallar
- Takımlar sabit adlı 4 bina: Gryffindor, Hufflepuff, Ravenclaw, Slytherin. 2-4 bina oynar, her birinde en az 2 kişi. Seviye, harita, çark yok.
- Tur sayısı: en kalabalık takım × 2, her takım için. Bir "sütun"da bütün takımlar aynı türü oynar.
- Tür sırası Anlatma, 15 Kelime, Çizme, Kukla. 4'ün katı büyüklükte takım varsa her 4 sütunda bir kayar (aynı kişi aynı türü iki kez anlatmasın).
- Denetleyici rakip takımdan sabit sırayla gelir; her sütunda her takım bir anlatıcı ve bir denetleyici çıkarır. Eşit takımlarda herkes 2 kez anlatır, 2 kez denetler.
- Yasaklı kelime −1 (yalnızca Anlatma), tur puanı 0'ın altına düşmez. Bir oyunda çıkan kelime başka türde de tekrar gelmez.
- İzleyen rakipler her paneli görür, düğme görmez. Denetleyici Çizme'de çizimi de görür.
- Tur sonu raporu: bilinen, yasaklı, pas, iptal, süre biten kelimeler herkeste görünür. Denetleyici puanı düzeltip onaylar (0 ile kelime sayısı arası); geçerli olan odur. Onaydan sonra herkes "Tamam" der. Puan değişirse onay ve Tamamlar sıfırlanır.
- Kopma: anlatan takımdan biri veya denetleyici koparsa süre durur ve beklenir; dönünce süreyi denetleyici sürdürür. İzleyici kopması turu durdurmaz ama sonraki turu bekletir. Kurucu "Bu oyuncusuz devam et" diyebilir; görev takımdaki sıradaki kişiye geçer. Takımda tek kişi kalırsa o takımın turları atlanır.
- Kurucu koparsa yetki en eski bağlı oyuncuya geçer. Lobide kurucu kopan oyuncuyu çıkarabilir.
- Takımsız veya kopuk biri varken oyun başlamaz. Sonradan gelen, dinleyici olarak bir takıma katılır.
- Birincilikte eşitlik: yalnızca eşit takımlar birer Anlatma oynar, bozulana kadar sürer.

## Kelimeler
`scripts/words_src_hp_<mod>.txt`; `@1`-`@4` bölümleri Normal modun o seviyesine de girer (yalnızca herkesin tanıyacağı seçme ana kelimeler), `@0` yalnızca Harry Potter modundadır.

## Kapsam dışı
Normal modun kural ve hataları; resmi logo veya film görselleri.
