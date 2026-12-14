# palantelex-core

PalanTelex'in çekirdek ayrıştırma motoru. Framework'süz TypeScript (React/Vite UI ve Capacitor iOS kabuğu tarafından kullanılmak üzere). Lookbehind regex yok (iOS WKWebView güvenli).

```
DocumentInput ─▶ DocumentClassifier ─▶ SpecializedParser ─▶ ValidationGuards ─▶ ParsedDocument
ParsedDocument[] ─▶ mergeDocuments (flight matching + authority matrix) ─▶ MasterFlight
```

| Katman | Dosya |
|---|---|
| Façade | `src/parserService.ts` (`parseDocument`, `parseDocuments`, `mergeDocuments`, `splitByFlight`) |
| Sınıflandırıcı | `src/classifier/documentClassifier.ts` |
| Parser'lar | `src/parsers/*` (pax loadsheet, cargo W&B, OCS, export manifest, DG manifest) |
| Guard'lar | `src/guards/*` (tescil, uçuş no, havalimanı, tarih, tip, ULD, ağırlık) |
| Master store | `src/store/masterFlightStore.ts`, `src/store/authorityMatrix.ts` |
| Vision | `src/vision/*` (provider-agnostik, yalnızca transkripsiyon + şema doğrulama + oryantasyon) |
| Veri | `src/data/airports.json` (OurAirports tabanlı IATA→ICAO, `npm run build:airports`) |

## Yetkili kaynak matrisi

| Alan | Birincil | Yalnızca tamamlar / çapraz doğrular |
|---|---|---|
| Uçuş kimliği (Flt, Date, Reg, Type, Routing) | `PAX_LOADSHEET`, `CARGO_WB_MANIFEST` | OCS, Export, LIR, Trip Info, DG |
| Yolcu sayıları | Loadsheet (+ el yazısı overlay) | Trip Info |
| Bagaj adet/kg | Trip Info | Loadsheet |
| ULD no / pozisyon | LIR (pax) · W&B s.2+ (kargo) | Export, OCS |
| ULD destinasyonu | Export Manifest | LIR |

El yazısı nihai değerdir ve her zaman `HANDWRITTEN_CORRECTION_APPLIED` ("El yazısı düzeltme uygulandı") uyarısı üretir. Başka bir uçuşa ait belge birleştirilmez, `FLIGHT_MISMATCH` olarak reddedilir. Anchor, en çok belgenin uyuştuğu uçuştur; yetki sırası sadece eşitlik bozar.

## Guard'lar hakkında not

`^[A-Z0-9]{1,3}-[A-Z0-9]{1,5}$` **`397-8040`'ı kabul eder**. Bu yüzden tescil guard'ı ITU ön-ek whitelist'i + sonek kuralları kullanır. Tüm vision çıktıları da aynı guard'lardan geçer.

## Kullanım

```ts
import { parseDocuments } from './src';

const { documents, master } = parseDocuments([
  { fileName: 'FINAL.pdf', text: pdfText },                       // dijital PDF (pdf.js metin katmanı)
  { fileName: 'ls.pdf', text: ocrText, overlay: overlayJson },     // el yazılı LMC içeren loadsheet
  { fileName: 'tripinfo.jpg', vision: visionJson },                // fotoğraf / tarama
]);
```

Vision: uygulama bir `VisionProvider` enjekte eder (Claude / Gemini / cihaz içi). `extractFromImage(image, provider, { instructions: LIR_PROMPT, rotate: canvasRotator })` (`TRIP_INFO_PROMPT`, `LIR_PROMPT`, `LOADSHEET_OVERLAY_PROMPT`) yatay LIR'nin dikey çekilmesi durumunda görüntüyü otomatik döndürüp yeniden okur. Sonuç `parseDocument({ vision })`'a verilir. Model yalnızca *transkripsiyon* yapar (üstü çizili değerler dahil); hesap, doğrulama ve öncelik kodda uygulanır.

## Test

```
npm install
npm test          # vitest
npm run typecheck # src (types: []) + tests (node types)
```

Bu makinede Node kurulu olmadığı için testler taşınabilir Node ile çalıştırıldı; PowerShell'de `npm.cmd` kullanın.

## Bilinen sınırlar

- pdf.js metin çıkarımı ve gerçek vision provider çağrıları bu pakette **uygulanmadı**, arayüz olarak enjekte edilir.
- LIR test verisi sentetiktir (fotoğraftaki ULD numaraları güvenilir okunamadı). Trip Info'daki zone içi yetişkin/çocuk dağılımı da sentetiktir; yalnızca toplamlar (307/9/3, 143 pcs/2254 kg) gerçektir.
- `airasia_d7605_12oct.txt` fiş fotoğrafının elle yazılmış transkripsiyonudur.

## Mesaj üretimi (`src/messages/`)

`generateMessages(master, inputs)` → MVT / LDM / CPM / UCM, `renderReport(set)` → 📊 özet / ⚠️ kontrol / 📋 mesajlar. Model yalnızca transkripsiyon yapar; tüm hesap burada, deterministik ve testli.

- **Şablonlar:** AirAsia X, Kuwait Airways; diğer havayolları için AirAsia düzeninden uyarlanan genel şablon (`TEMPLATE_ADAPTED` uyarısıyla). Kargo uçuşları için mesaj üretilmez.
- **Algoritma 1:** boş AKE = 65 kg / `X`; FAK AKE = EIC − boş AKE × 65 (`E.FAK`).
- **Algoritma 2:** tek bagaj kg = Trip Info kg ÷ pcs; AKE = `round(pcs × tek bagaj + 65)`; kompartımanın son AKE'si = Loadsheet kompartıman − diğerleri. Ortalama yalnızca LIR'da hiç pcs yoksa (uyarılı).
- **Bagaj eşitliği:** `LS bagaj − TI bagaj = ekip bagajı + bagaj AKE × 65`. Tutmazsa kaç AKE ile tutacağını söyler.
- **LIR kuralları (kodda):** L/R/P çakışması (24L+24R doluysa 24P yazılmaz), `N` kalkanı, A330'da 44 yok, OCR (S→5, O→0, B→8, yalnızca seri hanelerde), AirAsia'da eksik uzantıya `R7`, okunaksız report kutusu için plan yedeği.
- **Belgelerde olmayan veri** (off-block/airborne/ETA, gecikme kodları, UCM IN/OUT listesi, crew bag pozisyonu) `MessageInputs` ile verilir; eksikse `???` / `----` yazılır ve mesaj `NEEDS_REVIEW` olur.
