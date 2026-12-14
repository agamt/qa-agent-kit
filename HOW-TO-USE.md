# Panduan Praktis `qa-agent-kit`

`qa-agent-kit` membantu tim QA merencanakan pengujian, menelusuri kegagalan, dan meninjau bukti rilis bersama asisten AI. Kemampuan asisten bergantung pada akses file dan terminal yang Anda berikan di IDE. Untuk tugas yang membuka browser (`ui-scout.mjs`), proyek Anda perlu memiliki Playwright terpasang.

## Apa yang ingin Anda lakukan hari ini?

Pilih tujuan Anda di tabel berikut dan langsung buka babnya — Anda tidak perlu membaca struktur folder atau istilah teknis terlebih dahulu.

| Saya ingin… | Buka bab | Hasil yang perlu saya lihat |
|---|---|---|
| Memakai kit untuk pertama kali | [1. Periksa kesiapan proyek](#1-periksa-kesiapan-proyek-pertama-kali) | Susunan folder cocok, konfigurasi `adapter/` siap, dan snapshot terbaca. |
| Memahami laporan tes yang gagal atau konflik | [2. Mengapa laporan saya gagal padahal tidak ada tes yang gagal?](#2-mengapa-laporan-saya-gagal-padahal-tidak-ada-tes-yang-gagal) | Jumlah tes berjalan/dilewati, konflik rekomendasi rilis, dan bukti yang masih kurang. |
| Menelusuri penyebab tes gagal | [3. Analisis kegagalan sebelum memperbaiki](#3-analisis-kegagalan-sebelum-memperbaiki) | Dugaan penyebab, bukti file/log, dan pilihan tindakan sebelum file diubah. |
| Merencanakan pengujian atau menulis tes baru | [4. Rencanakan risiko dan tulis tes baru](#4-rencanakan-risiko-dan-tulis-tes-baru) | Kontrak skenario 1-to-1, pertanyaan bisnis terbuka, dan tes terverifikasi. |
| Memeriksa apakah skenario dan tes sudah memadai | [5. Tinjau skenario dan hasil tes](#5-tinjau-skenario-dan-hasil-tes) | Temuan celah atau *false green* beserta cara memeriksanya. |

Lihat [lampiran](#lampiran-referensi-teknis-dan-aturan-tim) untuk peta folder, daftar skrip, eksperimen Gate 0, panduan model `M0–M3`, standar CI, dan kamus istilah.

---

## 1. Periksa kesiapan proyek (Pertama kali)

**Siapkan** workspace proyek target dan salinan folder kit (`core/`, `scripts/`, `templates/`, `wrappers/`, dan `.gitignore`). **Lewati folder `pilot/`** dan folder `.git` internal saat menyalin kit ke proyek baru.

Letakkan folder kit di dalam subfolder `qa-agent-kit/` pada root proyek Anda agar seluruh perintah di panduan ini langsung cocok:

```text
proyek-anda/
├── qa-agent-kit/
│   ├── core/
│   ├── scripts/
│   ├── templates/
│   ├── wrappers/
│   └── .gitignore
└── tests/
```

Siapkan Git dan Node.js. Aturan di `qa-agent-kit/.gitignore` hanya berlaku di dalam folder kit. Sebelum mulai, tambahkan pola yang belum ada ke `.gitignore` di root proyek tanpa menghapus aturan tim.

```gitignore
.env
.auth/
evals/
reports/
test-results/
capture-output/
```

**Jalankan langkah berikut dari root proyek.**

1. **Sinkronkan wrapper Antigravity** (jika memakai Antigravity IDE):
   ```powershell
   node qa-agent-kit/scripts/sync-wrappers.mjs
   node qa-agent-kit/scripts/sync-wrappers.mjs --check
   ```
2. **Salin pesan ini ke agen AI untuk Phase 0 Onboarding:**
   > Ikuti `qa-agent-kit/core/05-project-onboarding.md`. Jalankan `node qa-agent-kit/scripts/qa-snapshot.mjs` dan periksa struktur proyek tanpa mengubah berkas.
   >
   > Jika belum ada alat untuk menjalankan tes, tanyakan pilihan proyek terlebih dahulu. Setelah pilihan jelas, siapkan `qa-agent-kit/adapter/project-profile.md`, `qa-agent-kit/adapter/project-lessons.md`, dan berkas lingkungan yang belum ada. Jangan timpa `.env`.
3. **Jawab pertanyaan yang sesuai dengan proyek.** Pilih sasaran pengujian (web, API, atau seluler) dan framework. Jika memilih Playwright, tentukan apakah Anda memakai `@playwright/test`, Cucumber BDD, atau keduanya.
4. **Periksa berkas sebelum mengisi kredensial.** Jika berkas berada di `tests/.env`, ganti `.env` dengan `tests/.env` pada kedua perintah.

   ```sh
   git ls-files -- .env
   git check-ignore -v -- .env
   ```

   Perintah pertama seharusnya tidak menampilkan apa pun. Perintah kedua harus menunjukkan aturan yang mengabaikan berkas tersebut. Jika Git sudah melacak berkas, aturan tidak muncul, atau polanya diawali `!`, jangan masukkan kredensial sampai masalahnya selesai. Menambahkan aturan saja tidak menghentikan pelacakan berkas yang sudah masuk Git.
5. **Lengkapi `.env` lokal.** Masukkan URL dan kredensial pengujian. Simpan `.env.example` serta `qa-agent-kit/adapter/project-*.md` di Git tanpa rahasia atau data pribadi.

**Selesai ketika** `node qa-agent-kit/scripts/qa-snapshot.mjs` menampilkan `Adapter profile: present` dan Anda sudah memeriksa isi profil serta perintah pengujian. Status tersebut hanya memastikan berkas profil tersedia.

---

## 2. Mengapa laporan saya gagal padahal tidak ada tes yang gagal?

Siapkan rekomendasi rilis dan hasil pengujian dari proses yang sama. Jika tersedia JSON, jalankan perintah berikut dari root proyek.

```sh
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --no-history
```

Ringkasan tampil di terminal. Opsi `--no-history` mencegah pembuatan arsip meskipun `REPORT_HISTORY=true`. Untuk analisis tanpa perubahan berkas, jangan tambahkan `--save`, `--html`, atau `--reindex`. Jika hanya ada laporan HTML, salin status, jumlah tes, dan peringatan yang relevan. Bersihkan data pribadi dan rahasia sebelum membagikan ringkasan.

**Salin pesan ini ke agen AI**

> Tinjau hasil pengujian dan rekomendasi rilis tanpa mengubah berkas. Jika sumbernya JSON, gunakan parser dengan `--no-history` tanpa menyimpan keluaran. Sebutkan jumlah tes yang dijadwalkan, dijalankan, dan dilewati sejauh datanya tersedia. Apakah hasilnya mendukung rekomendasi rilis? Jelaskan bukti yang masih kurang.

**Contoh membaca jawaban**

| Yang Anda lihat | Artinya | Tindakan Anda |
|---|---|---|
| 1 dari 1 tes dilewati (`Skipped`), 0 dijalankan | Belum ada hasil untuk menilai fitur tersebut. | Cari alasan tes dilewati. Minta pengujian ulang setelah hambatannya selesai. |
| `Fail` dan `CONFLICT` muncul bersama `Ready to Ship` | Rekomendasi rilis bertentangan dengan bukti pengujian. | Minta penanggung jawab rilis memeriksa bukti sebelum mengambil keputusan. |

Jika tidak ada tes yang berjalan, tunda keputusan rilis sampai penyebabnya jelas dan pengujian diulang.

```mermaid
flowchart TD
  A["Buka hasil tes"] --> B{"Ada tes yang berjalan?"}
  B -->|"Tidak"| C["Cari alasan tes dilewati"]
  C --> D["Minta pengujian ulang setelah hambatan selesai"]
  B -->|"Ya"| E["Periksa tes penting yang gagal atau dilewati"]
  E --> F["Tinjau bukti sebelum memutuskan rilis"]
```

**Jika laporan tidak tersedia**, minta agen menyebutkan file yang dibutuhkan dan lokasi yang sudah diperiksa. Tunda kesimpulan sampai hasil pengujian tersedia.

**Selesai ketika** Anda bisa menjelaskan apa yang sudah diuji, apa yang belum diketahui, dan mengapa bukti belum cukup — tanpa menyimpulkan bahwa aplikasi pasti rusak.

---

## 3. Analisis kegagalan sebelum memperbaiki

Siapkan hasil pengujian terbaru. Untuk melihat ringkasan tanpa membuat arsip, gunakan [perintah analisis di bab 2](#2-mengapa-laporan-saya-gagal-padahal-tidak-ada-tes-yang-gagal). Hindari menempelkan JSON mentah atau tangkapan layar ke percakapan.

Tentukan tingkat kendali yang Anda inginkan di pesan Anda:
- **Analyze only (bawaan, aman):** Agen hanya menganalisis penyebab, mengelompokkan `CAT-1..6`, dan menunjukkan bukti tanpa mengubah file.
- **Analyze then confirm:** Agen menampilkan rencana perbaikan dan menunggu persetujuan Anda sebelum mengedit.
- **Analyze and fix:** Agen memperbaiki di lapisan tersempit, lalu menjalankan verifikasi `core/02-qa-release-check.md`.

**Salin pesan ini untuk analisis saja (*read-only*):**

> Analisis hasil pengujian terbaru untuk [nama fitur] tanpa mengubah berkas. Gunakan parser dengan `--no-history` tanpa menyimpan keluaran. Kelompokkan kegagalan menurut `CAT-1..6`. Tunjukkan bukti penyebabnya atau jelaskan apa yang masih perlu diperiksa.

**Salin pesan ini untuk perbaikan terarah:**

> Perbaiki test gagal di `[file.spec.ts / feature]` (mode: Analyze and fix). Buat Plan/Triage Summary dulu, patch layer tersempit, lalu jalankan qa-release-check.

> **Peringatan keselamatan:** Agen dilarang mengedit kode aplikasi produksi (*Zero-Production-Touch*) dan dilarang mengakali tes agar hijau (tanpa fixed sleep, `force: true`, atau pelemahan assertion). Jika gagal 2 kali berturut-turut pada gejala yang sama, agen berhenti dan meminta keputusan Anda (`Needs Human`).

**Selesai ketika** Anda melihat bukti penyebab kegagalan yang jelas (apakah masalah tes/setup, `Confirmed Defect`, atau `Pending Confirmation`) dan, jika ada perbaikan, pemeriksaan rilis `core/02` lulus dengan status kanonis.

---

## 4. Rencanakan risiko dan tulis tes baru

**Siapkan** dokumen kebutuhan (PRD/tiket) atau URL halaman yang ingin diuji. Untuk eksplorasi halaman langsung dengan `ui-scout.mjs`, pastikan Playwright sudah terpasang di proyek Anda.

### A. Mempelajari halaman baru atau membandingkan perubahan UI

- **Salin pesan ini untuk mempelajari halaman baru:**
  > Pelajari halaman `[URL]` dengan `ui-scout.mjs --discover`. Jika alur memerlukan beberapa langkah, periksa izin perubahan data sebelum memakai `--flow`.
  >
  > Jelaskan fungsi tombol, tabel, dan API. Tandai langkah yang belum terjangkau dengan `[UNEXPLORED]`. Simpan hasilnya di `scenarios/<domain>-<feature>.md` dengan kolom terpisah untuk prioritas pengujian dan dampak masalah.
- **Salin pesan ini untuk mengecek perubahan sebelum vs sesudah rilis:**
  > Bandingkan dua peta halaman dengan `ui-scout.mjs --diff`. Pisahkan perubahan data dari perubahan struktur. Jelaskan perubahan yang perlu diperiksa sebelum menyimpulkan ada kerusakan.

> **Peringatan keselamatan:** Pastikan `ALLOW_MUTATION` dan batas lingkungan di `.env` sudah sesuai sebelum menjalankan alur `--flow` yang mengirim formulir atau mengubah data.

### B. Menulis tes baru (*Spec-Before-Code*, Wave demi Wave)

Ganti `[N]` dengan nomor tahap pengerjaan dan `<domain>-<feature>` dengan nama fitur. Salin pesan berikut untuk satu tahap (*Wave*).

> Kerjakan Wave [N] untuk fitur `<domain>-<feature>`.
>
> 1. Susun skenario dari kebutuhan dan bukti eksplorasi (`Discovery Evidence`). Pisahkan prioritas pengujian (`P0–P3`) dari dampak masalah (`S1–S4`).
> 2. Gunakan `qa-agent-kit/templates/scenario-spec.md` untuk membuat kontrak di `scenarios/<domain>-<feature>.md`. Jika aturan bisnis belum jelas, tanyakan sebelum menentukan hasil yang diharapkan.
> 3. Tinjau kontrak dengan `/qa-grill` Mode 1 sebelum menulis kode. Setelah kontrak disetujui, gunakan ID yang sama pada tes, misalnya `CHK-01`.
> 4. Jalankan satu berkas tes secara terpisah. Jika lulus, jalankan kelompok tes terkait.
> 5. Dari root proyek, jalankan `node qa-agent-kit/scripts/run-qa-checks.mjs --check-forbidden --check-traceability`. Ikuti `qa-agent-kit/core/02-qa-release-check.md` dan laporkan hasilnya.

**Selesai ketika** kontrak skenario dan file tes memiliki pasangan ID yang cocok, pertanyaan bisnis yang belum jelas ditandai terbuka (bukan ditebak), dan tes lulus secara terisolasi maupun pada gate terdekat.

---

## 5. Tinjau skenario dan hasil tes

Gunakan bab ini untuk memastikan skenario belum melewatkan kasus negatif dan tes yang lulus bukan sekadar *false green* (tes hijau yang tidak benar-benar memeriksa hasil bisnis).

**Mode 1 · Sebelum menulis kode tes**

Siapkan kontrak skenario. Pada tahap ini, Anda belum memerlukan berkas tes atau laporan hasil eksekusi.

> Jalankan `/qa-grill <domain>-<feature>` Mode 1 tanpa mengubah berkas. Tinjau `scenarios/<domain>-<feature>.md`. Cari risiko yang terlewat, kasus negatif, batas input, dan aturan bisnis yang belum jelas. Untuk setiap temuan, beri contoh dan jelaskan cara memeriksanya.

**Mode 2 · Setelah tes lulus**

Buka sesi baru dengan model berbeda. Siapkan kontrak, berkas tes, dan bukti kelulusan dari pengujian yang sama.

> Jalankan `/qa-grill <domain>-<feature>` Mode 2 tanpa mengubah berkas. Bandingkan kontrak dengan implementasi tes, `git diff`, dan ringkasan hasil terbaru. Tunjukkan tes yang masih bisa lulus ketika fitur bermasalah. Sertakan bukti dan cara memeriksa setiap temuan. Jika perlu membaca JSON, gunakan parser dengan `--no-history` tanpa menyimpan keluaran.

**Untuk meninjau cakupan satu modul**

> Lakukan 5-Layer Coverage Gap Audit untuk modul `[nama modul]` menggunakan `qa-planning-and-audit`. Urutkan temuan berdasarkan risiko `S1–S4`.

Kedua mode `/qa-grill` hanya meninjau. Jika Anda memilih perbaikan, minta agen mengerjakannya sebagai tugas terpisah.

**Selesai ketika** Anda mendapatkan daftar temuan bernomor dalam bahasa yang jelas (beserta contoh masalah yang masih bisa lolos dan cara memeriksanya) sebelum memutuskan apakah perlu revisi atau siap merge.

---

## Lampiran Referensi Teknis dan Aturan Tim

### Lampiran A — Peta Struktur `qa-agent-kit`

| Folder / File | Fungsi | Sifat |
|---|---|---|
| `core/00..07, 09` | Aturan inti, alur triage, gate verifikasi, QA thinking, onboarding, audit, browser runner, dan `/qa-grill` | **Portabel** (jangan diubah per project) |
| `adapter/project-*.md` | Profil repo, command lokal, *lessons learned*, domain map, dan pola testing khusus project aktif (Zero-PII/Secret) | **Per-Project** (di-commit ke Git sebagai SSOT tim & CI; hanya `adapter/*.local.md` yang di-gitignore) |
| `templates/` | Template starter untuk `adapter/project-*.md`, `scenario-spec.md`, `test-completion-report.md`, `optional-skills/`, plus `templates/adapters/` (mis. `playwright.md`) | **Portabel** |
| `scripts/` | Skrip Node.js tanpa dependensi eksternal (`qa-snapshot`, `parse-playwright-json`, `render-uat-html`, `run-qa-checks`, `ui-scout`, `sync-wrappers`, + `__tests__/`) | **Portabel** |
| `wrappers/antigravity/` | Rule dan skill tipis (*SSOT*) yang disinkronkan ke `.agents/` | **Portabel** |
| `pilot/test-patterns-g0/` | Pilot offline generator kandidat uji & auditor assertion berbasis fixture lokal | **Eksperimen / Opsional (tidak perlu disalin ke project)** |

---

### Lampiran B — Referensi Cepat Skrip & Eksperimen Gate 0

> *Catatan: Semua perintah di tabel berikut dijalankan dari root proyek yang memuat folder `qa-agent-kit/`. Untuk membuka browser dengan `ui-scout.mjs`, pasang Playwright di proyek. Perbandingan dua peta dengan `--diff` berjalan secara lokal.*

| Skrip | Kapan Dipakai | Contoh Penggunaan |
|---|---|---|
| `qa-snapshot.mjs` | Orientasi workspace saat memulai sesi | `node qa-agent-kit/scripts/qa-snapshot.mjs` |
| `parse-playwright-json.mjs` | Parser *fail-closed* untuk Playwright JSON & Cucumber JSON (exit `1` pada `Fail`, `0` tes berjalan, atau `@quarantine` kedaluwarsa) + ekspor HTML/PDF (`--html`, `--meta`) | `node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json` |
| `run-qa-checks.mjs` | Menggabungkan static check, `--check-forbidden`, dan `--check-traceability` dalam 1 perintah | `node qa-agent-kit/scripts/run-qa-checks.mjs --fail-fast --check-forbidden --check-traceability "<cmd1>"` |
| `ui-scout.mjs` | Ringkasan halaman (`_map.json`), alur (`_delta.json`), pembanding lokal `--diff`, dan `probe` | `node qa-agent-kit/scripts/ui-scout.mjs --discover "<url>"` |
| `sync-wrappers.mjs` | Menyinkronkan wrapper ke `.agents/` dan mengecek parity SHA-256 | `node qa-agent-kit/scripts/sync-wrappers.mjs --check` |

#### Arsip Report per Run (`REPORT_HISTORY=true`)

Aktifkan `REPORT_HISTORY=true` di `.env` agar run lokal tidak saling menimpa (tetap nonaktif otomatis di CI kecuali memakai `--history`). Setiap run tersimpan mandiri di `reports/runs/<ts>_<env>_<label>_<STATUS>/` lengkap dengan `evidence/` terisolasi:

```powershell
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label init
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label regression
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label retest-BUG-12
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label uat --html reports/uat-report.html --meta uat-meta.json
node qa-agent-kit/scripts/parse-playwright-json.mjs --reindex   # sinkronkan index.md setelah hapus folder manual
```

#### Opsional · Mencoba Test Patterns Gate 0

Bagian ini hanya untuk kontributor yang ingin mencoba pilot offline. **Jalankan dari root repositori `qa-agent-kit` yang berisi folder `pilot/`** (bukan dari root workspace proyek yang menyalin kit):

```sh
node --test pilot/test-patterns-g0/pilot.test.mjs
node pilot/test-patterns-g0/run.mjs leave --audit
```

Tanpa berkas skenario, auditor menampilkan kandidat yang sudah diketahui (`known = 12`, dua pertanyaan terbuka) dan mencatat nol skenario yang dirancang maupun dijalankan (`designed = 0`, `executed = 0`, `passed = 0`). Perintah pertama membatasi pengujian ke pilot sehingga Anda dapat mencobanya tanpa memasang Playwright. Lihat [panduan pilot](pilot/test-patterns-g0/README.md) untuk contoh fixture checkout atau memasukkan skenario sendiri.

---

### Lampiran C — Panduan Memilih Model (`M0–M3`), Strategi Hemat Token & Aturan Sesi

Pemilihan model memakai **4 Capability Tier universal (`M0–M3`)** agar berlaku lintas IDE AI (definisi kanonis di `core/00-qa-principles.md` §2):

| Tier Universal | Jenis Tugas | Contoh Padanan Model (Opsional) |
|---|---|---|
| **`M0` — Local Script (`0-Token`)** | Orientasi workspace, scan DOM/API, parse report JSON, cek static/forbidden/traceability (`scripts/`) | Skrip Node.js lokal (tanpa LLM) |
| **`M1` — Fast / Economy** *(Worker · `Low–Medium effort`)* | **Phase 3–4 (Execute):** coding `.spec.ts` dari `scenarios/*.md` yang sudah disetujui, perbaikan mekanis 1-file (`CAT-3A/3B/5`), run test & buat report | Antigravity: `Hydrogen Low` · Claude: `Haiku` · Gemini: `Flash Lite/Flash` · OpenAI: `Mini` |
| **`M2` — Standard / Balanced** *(Planner · `Medium effort`)* | **Phase 0–2 (Plan & Discover):** onboarding `adapter/`, eksplorasi multi-step (`ui-scout.mjs --flow`), analisa QA Thinking, tulis `scenarios/*.md`, & triage normal | Antigravity: `Hydrogen Normal` · Claude: `Sonnet` · Gemini: `Pro/Standard` · OpenAI: `GPT Standard` |
| **`M3` — Deep / Frontier** *(Auditor / Complex Planner · `High effort`)* | **Audit & Deep RCA:** `/qa-grill` Mode 1 & Mode 2 (khusus `P0/S1`, idealnya beda keluarga model), 5-layer coverage audit, RCA lintas layer (`CAT-1`/`CAT-6`), & perencanaan alur kritikal (`P0/S1`) | Antigravity: `Neon Normal/High` · Claude: `Opus` · Gemini: `Ultra/High-Reasoning` · OpenAI: `o-series/Reasoning` |

> **Catatan Referensi untuk AI:** `M0–M3` bersifat *advisory*, bukan perintah tool atau flag runtime. AI tidak perlu menolak tugas karena tidak tahu tier modelnya sendiri — jalankan fase aktif sesuai aturan, lalu sarankan pindah tier bila perlu.

#### Strategi Hemat Token & Aturan Sesi
1. **Pisahkan Plan (`M2`/`M3`) dan Execute (`M1`):** Kunci cetak biru di `scenarios/<domain>-<feature>.md` terlebih dahulu, lalu buka **sesi chat baru** dengan `M1` untuk implementasi mekanis agar konteks tetap ringkas.
2. **Gunakan `M0` sebelum LLM:** Jalankan `qa-snapshot.mjs`, `ui-scout.mjs`, `parse-playwright-json.mjs`, dan `run-qa-checks.mjs` agar agen membaca ringkasan teks kecil, bukan HTML atau JSON mentah.
   - Pada snapshot, `[REVIEW]` menandai estimasi mulai 14.450 untuk total core, 2.250 per modul, 750 untuk rule, atau 7.500 per jalur. `[OVER CAP]` berlaku bila total core melampaui 17.000, modul melampaui 2.500, atau rule melampaui 850. Peringatan jalur bersifat informatif.
   - `Kit paths` menjumlahkan estimasi (kata × 1,3) untuk rule, modul 00, wrapper aktif, dan modul tugas. Triage dan authoring mencakup verifikasi 02. `triage+lessons` menambah 03. Grill Mode 1 mencakup 09 serta 06 §0.1 dan §4. `n/a` berarti ada komponen yang tidak dapat diukur.
3. **1 Wave = 1 Sesi Chat:** Setelah satu Wave selesai dan lolos `02-qa-release-check.md`, jalankan `session-handoff`, lalu buka chat baru untuk Wave berikutnya.
4. **Batas Retry Maksimal 2x:** Jika gagal 2 kali berturut-turut pada gejala yang sama, hentikan dan eskalasi (`Needs Human`).

---

### Lampiran D — Guardrail Penting & Standar CI-First

#### Guardrail Utama
1. **Zero-Production-Touch:** Jangan mengedit kode aplikasi produksi atau folder bersama tim yang dikecualikan di `adapter/project-profile.md`.
2. **Forbidden Fixes:** Jangan mengakali tes agar hijau dengan fixed sleep, forced interaction, pelemahan assertion, `catch(() => {})` kosong, atau retry tersembunyi.
3. **Token Hygiene:** Jangan membaca mentah file JSON report besar, HTML report, atau screenshot `.png`; selalu gunakan parser teks.
4. **Defect Confirmation Gate:** Pastikan semua 3 syarat terpenuhi sebelum melabeli bug aplikasi: *(1) bukan gap lokal/mock*, *(2) ada bukti `file:line` kode produksi*, dan *(3) aturan bisnis terkonfirmasi* (jika ragu, tandai **`Pending Confirmation`**).
5. **5 Canonical Status Labels:** Laporan akhir wajib memakai salah satu dari `Clean Pass`, `Pass with Findings`, `Fail`, `Blocked`, atau `Unavailable`.

#### Standar CI-First (Default v0.3)
- **Pipeline Tier & Budget:**
  - `@smoke` (`P0`): berjalan di setiap PR/commit (`TARGET_ENV=ci` atau `local`), batas waktu `<= 5` menit (blocking merge gate).
  - `@critical` (`P1`): berjalan post-deploy ke staging (`TARGET_ENV=staging`), batas waktu `<= 20` menit (blocking promotion gate).
  - `@regression` (`P2–P3`): berjalan nightly atau release candidate (sharded, blocking RC).
- **Parallel-First & 3-Pattern Data Isolation (`core/06` §4):**
  - *Shared Seed (Read-Only)* untuk read, list, search, dan report.
  - *Unique Dynamic Data* (`<prefix>-<TEST_RUN_ID>-<worker>-<rand>`) untuk create.
  - *Self-Provisioned* (setup via API -> mutate -> delete di teardown) untuk edit, delete, dan state transition.
- **Human Gate untuk `@quarantine` & `@serial`:** Penambahan atau penghapusan `@quarantine` (`issue:<id>`, `expires:<YYYY-MM-DD>`, maks 14 hari) serta opt-in `@serial` wajib disetujui Human Gate (`core/00` §2, §6 C3/C6).
- **Profil Eksekusi Terkunci:** `VIEWPORT=1366x768`, `TIMEZONE=UTC`, dan `LOCALE=en-US` harus sama antara lokal dan CI.

---

### Lampiran E — Kamus Istilah & Singkatan (Glossary)

- **`§` (Section sign):** Singkatan dari **Section** / Bagian saat merujuk ke bagian dokumen (mis. `§2` = Section 2, `§6 C3` = Section 6 aturan C3).
- **`M0–M3` (Model Capability Tiers):** 4 tingkat kapabilitas universal lintas IDE AI (`M0` skrip lokal, `M1` *Fast/Economy*, `M2` *Standard/Balanced*, `M3` *Deep/Frontier* — lihat `core/00-qa-principles.md` §2).
- **`P0–P3` (Priority):** Tingkat prioritas otomasi (`P0` Critical, `P1` High, `P2` Medium, `P3` Low), dipetakan ke Wave 1–4 di `core/04-core-qa-thinking.md` §3.
- **`S1–S4` (Severity):** Tingkat keparahan risiko/defect (`S1` Critical/Blocker, `S2` High, `S3` Medium, `S4` Low), dipisahkan dari prioritas di `core/04-core-qa-thinking.md` §4.
- **`Q1–Q3` (Stack Gate Questions):** 3 pertanyaan berurutan saat onboarding project baru — `Q1` target layer (`UI Web`/`API`/`Mobile`), `Q2` framework, `Q3` mode Playwright (`core/05-project-onboarding.md` §1).
- **`CAT-1..6` (Failure Categories):** Kategori klasifikasi kegagalan test saat triage (`CAT-1` s/d `CAT-6`) di `core/01-triage-and-rca.md` §2.
- **`C1–C7` (CI-First Rules):** 7 aturan standar eksekusi CI-First di `core/00-qa-principles.md` §6.
- **`SSOT` / `RCA`:** *Single Source of Truth* (sumber utama yang disinkronkan ke salinan turunan) / *Root Cause Analysis* (analisa akar masalah berbasis bukti kode/log).
- **`SIT` / `PRD` / `POM` / `BDD` / `DTO`:** *System Integration Testing* / *Product Requirements Document* / *Page Object Model* / *Behavior-Driven Development* / *Data Transfer Object*.
- **`_map.json` / `_delta.json`:** Peta ringkas halaman dari `ui-scout.mjs` / ringkasan selisih antara perubahan angka biasa (*data drift*) dan kerusakan tombol, kolom, atau API (*structure drift*).
- **`CI` / `PR` / `RC`:** *Continuous Integration* / *Pull Request* / *Release Candidate*.
- **`EP / BVA`:** *Equivalence Partitioning & Boundary Value Analysis* — teknik menguji perwakilan input valid/tidak valid serta angka tepat di batas minimum/maksimum (`min-1, min, max, max+1`).
- **`TBC`:** *To Be Confirmed* — aturan bisnis yang belum pasti dan ditandai sebagai pertanyaan terbuka agar tidak ditebak AI.
- **`Expected-Fail` (`test.fail()`):** Penanda resmi di CI untuk bug `S2–S4` terkonfirmasi yang belum diperbaiki; otomatis merah saat bug selesai diperbaiki developer agar QA mencabut penanda tersebut.
- **`@quarantine` & `@mutating`:** `@quarantine` = tes bermasalah yang dipisah sementara maks 14 hari dengan tiket & tanggal kedaluwarsa; `@mutating` = penanda tes yang menambah/mengubah/menghapus data.
- **`Human Gate`:** Titik berhenti wajib di mana AI dilarang mengambil keputusan atau mengedit tanpa persetujuan manusia.
- **`Tautology / False Green`:** Tes semu yang terlihat hijau/lulus padahal tidak benar-benar memeriksa hasil bisnis atau hanya membandingkan data dengan dirinya sendiri.
