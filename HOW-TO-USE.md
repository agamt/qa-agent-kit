# How to Use `qa-agent-kit` (Panduan Praktis)

`qa-agent-kit` adalah panduan kerja QA berbasis AI yang portabel dan tidak terikat ke satu framework. Kit ini memisahkan tugas perencanaan berat (*Planner*) dari eksekusi rutin (*Executor*) agar kuota token tetap hemat.

> **Untuk Pengguna Non-Teknis:** Kamu **tidak perlu** menulis kode, menghafal perintah terminal, atau menyusun file konfigurasi manual. Cukup ketik perintah dalam bahasa biasa (lihat contoh siap salin di **§7**), lalu AI akan menjalankan skrip dan aturan di balik layar secara otomatis. Saat ada risiko atau keputusan penting, AI wajib berhenti dan menjelaskannya dengan bahasa awam.

```mermaid
flowchart LR
  U["Tugas QA"] --> P["Pilih Alur Kerja"]
  P --> T["Triage & RCA (core/01)"]
  P --> A["Planning & Audit (core/04..06)"]
  P --> D["Capture DOM (core/07)"]
  T --> G["Release Check Gate (core/02)"]
  A --> G
  D --> G
  G --> H["Handoff / Selesai"]
```

---

## 1. Peta Struktur `qa-agent-kit`

| Folder / File | Fungsi | Sifat |
|---|---|---|
| `core/00..07, 09` | Aturan inti, alur triage, gate verifikasi, QA thinking, onboarding, audit, browser runner, dan `/qa-grill` | **Portabel** (jangan diubah per project) |
| `adapter/project-*.md` | Profil repo, command lokal, *lessons learned*, domain map, dan pola testing khusus project aktif (Zero-PII/Secret) | **Per-Project** (di-commit ke Git sebagai SSOT tim & CI; hanya `adapter/*.local.md` yang di-gitignore) |
| `templates/` | Template starter untuk `adapter/project-*.md`, `scenario-spec.md`, `test-completion-report.md` (dua tingkat laporan), `optional-skills/`, plus `templates/adapters/` (mis. `playwright.md`) | **Portabel** |
| `scripts/` | Skrip Node.js tanpa dependensi eksternal (`qa-snapshot`, `parse-playwright-json`, `render-uat-html`, `run-qa-checks`, `ui-scout`, `sync-wrappers`, + `__tests__/`) | **Portabel** |
| `wrappers/antigravity/` | Rule dan skill tipis (*SSOT*) yang disinkronkan ke `.agents/` | **Portabel** |

---

## 2. Setup Awal & Onboarding ke Project Baru

Ikuti langkah berikut saat memasang `qa-agent-kit` ke repository baru (ditandai siapa yang mengerjakan tiap langkah):

1. **Salin folder kit (Anda):** Salin `core/`, `scripts/`, `templates/`, `wrappers/`, dan `.gitignore` ke root workspace baru *(jangan ikut menyalin folder `.git` internal jika menyalin dari hasil clone `qa-agent-kit`)*.
2. **Sinkronkan wrapper Antigravity (Anda):** Jalankan perintah berikut untuk membuat atau memperbarui `.agents/rules/` dan `.agents/skills/`:
   ```powershell
   node qa-agent-kit/scripts/sync-wrappers.mjs
   node qa-agent-kit/scripts/sync-wrappers.mjs --check
   ```
3. **Jalankan Phase 0 Onboarding (Sekali per Project -> Commit `adapter/`):**
   Karena `adapter/project-*.md` menjadi SSOT tim & CI di Git, langkah ini cukup dijalankan sekali saat memasang kit di project baru (anggota tim lain tinggal mengisi `.env` lokal dari `.env.example` — lihat contoh prompt pada §7). Tidak ada skrip generator CLI terpisah — **agent akan otomatis membuat file konfigurasi** setelah Anda menjawab **Stack Gate**:
   - **Discovery (Agent):** Agent memindai struktur workspace secara *read-only* (tanpa mengubah file).
   - **Stack Gate `Q1–Q3` (Agent bertanya -> Anda menjawab):** Khusus project automation baru, jawab 3 pertanyaan berurutan:
     1. **Q1 (Layers):** Tentukan layer target (`UI Web`, `API`, `Mobile`).
     2. **Q2 (Framework):** Pilih framework (`Playwright` memakai adapter bawaan `templates/adapters/playwright.md`; framework lain memicu Human Gate untuk membuat adapter baru).
     3. **Q3 (Jika Playwright):** Pilih **(1) Pure E2E Playwright (`@playwright/test` + POM + Fixtures)**, **(2) Playwright + Cucumber BDD (`.feature` + Step Definitions)**, atau **(3) Hybrid**.
   - **Generate Adapter & Env (Agent otomatis dari `templates/`):** Setelah `Q1–Q3` terjawab, agent membuat `adapter/project-profile.md` dan `adapter/project-lessons.md`, lalu menyalin `templates/.env.example` ke `.env.example` dan `.env` (jika `.env` belum ada; `.env` yang sudah ada tidak pernah ditimpa).
   - **Isi Nilai Rahasia / Env Nyata (Anda):** Lengkapi nilai asli di `.env` (URL, username, password, token) jika belum tersedia. Key standar yang dipakai meliputi `TARGET_ENV`, `BASE_URL`, `API_URL`, `AUTH_MODE`, `ALLOW_MUTATION`, `TEST_RUN_ID`, `TIMEZONE`, `LOCALE`, `RETRIES`, `REPORT_*`, serta key adapter (`BROWSER`, `HEADLESS`, `VIEWPORT=1366x768`, `WORKERS`).
4. **Cek kesiapan workspace (Anda / Agent):** Jalankan snapshot satu perintah untuk memastikan struktur dan adapter terbaca dengan benar:
   ```powershell
   node qa-agent-kit/scripts/qa-snapshot.mjs
   ```

---

## 3. Panduan Memilih Model (Universal `M0–M3`), Strategi Hemat Token & Sesi

Agar `qa-agent-kit` bisa dipakai di **semua IDE AI** (Antigravity, Kiro, Cursor, Claude Code, Windsurf, OpenCode, Copilot, dll.), pemilihan model memakai **4 Capability Tier universal (`M0–M3`)** — bukan nama merek model tertentu (definisi kanonis ada di `core/00-qa-principles.md` §2):

| Tier Universal | Jenis Tugas | Contoh Padanan Model (Lintas IDE — Opsional) |
|---|---|---|
| **`M0` — Local Script (`0-Token`)** | Orientasi workspace, scan DOM/API, parse report JSON, cek static/forbidden/traceability (`scripts/`) | Skrip Node.js lokal (tanpa LLM) |
| **`M1` — Fast / Economy** *(Worker · `Low–Medium effort`)* | **Phase 3–4 (Execute):** coding `.spec.ts` dari `scenarios/*.md` yang sudah disetujui, perbaikan mekanis 1-file (`CAT-3A/3B/5`), run test & buat report | Antigravity: `Hydrogen Low` · Claude: `Haiku` · Gemini: `Flash Lite/Flash` · OpenAI: `Mini` |
| **`M2` — Standard / Balanced** *(Planner · `Medium effort`)* | **Phase 0–2 (Plan & Discover):** onboarding `adapter/`, eksplorasi multi-step (`ui-scout.mjs --flow`), analisa QA Thinking, Shift-Left `@api`/`@ui`, tulis `scenarios/*.md`, & triage normal | Antigravity: `Hydrogen Normal` · Claude: `Sonnet` · Gemini: `Pro/Standard` · OpenAI: `GPT Standard` |
| **`M3` — Deep / Frontier** *(Auditor / Complex Planner · `High effort`)* | **Audit & Deep RCA:** `/qa-grill` Mode 1 & Mode 2 (khusus `P0/S1`, idealnya beda keluarga model), 5-layer coverage audit, RCA lintas layer (`CAT-1`/`CAT-6`), bukti `Confirmed Defect`, & perencanaan alur kritikal (`P0/S1`) | Antigravity: `Neon Normal/High` · Claude: `Opus` · Gemini: `Ultra/High-Reasoning` · OpenAI: `o-series/Reasoning` |

> **Catatan Referensi untuk AI:** `M0–M3` adalah panduan kapabilitas (*advisory*) untuk user/orchestrator, **bukan** perintah tool atau flag runtime. AI tidak perlu menolak tugas karena tidak tahu tier modelnya sendiri — cukup jalankan fase aktif sesuai aturan, lalu sarankan pindah tier (`M2` -> `M1` atau eskalasi ke `M3`) di catatan checkpoint/`Needs Human` bila perlu.

### Tips Strategi Hemat Token (Teruji di Lapangan)
1. **Selalu `Planner (M2/M3)` → `Fresh Session` → `Worker (M1)`:** Hindari memakai `M1` (*Fast/Low*) untuk Phase 0–2 (eksplorasi & desain skenario) karena cenderung boros retry dan sering melewatkan sinyal `@api`, edge case, atau format kontrak. Kunci dulu cetak biru di `scenarios/<domain>-<feature>.md` memakai **`M2`/`M3`**, lalu buka **fresh session** dengan **`M1`** (yang hanya memuat spec terkait, `_map.json`, dan POM/fixture langsungnya) untuk implementasi `.spec.ts` yang bersifat mekanis agar konteks tetap kecil dan mencegah *agent drift*.
2. **Pakai `M3` Hanya untuk Audit *Read-Only* (`/qa-grill`) & Deep RCA:** Karena `/qa-grill` Mode 1 & Mode 2 hanya membaca file `scenarios/*.md`, `.spec.ts`, `git diff`, dan hasil parser teks di disk (tanpa mengulang eksplorasi browser), biaya token **`M3`** tetap sangat kecil tetapi efektif menangkap *blind spot* dan *false green* pada fitur `P0/S1`.
3. **Utamakan `M0` (Skrip Lokal) Sebelum LLM:** Selalu jalankan `qa-snapshot.mjs`, `ui-scout.mjs`, `parse-playwright-json.mjs`, dan `run-qa-checks.mjs` agar AI hanya membaca ringkasan teks kecil (`~2–6 KB`), bukan HTML atau JSON mentah puluhan megabyte.

   Pada snapshot, `[REVIEW]` menandai estimasi mulai 14.450 untuk total core, 2.250 per modul, 750 untuk rule, atau 7.500 per jalur. `[OVER CAP]` berlaku bila total core melampaui 17.000, modul melampaui 2.500, atau rule melampaui 850. Peringatan jalur bersifat informatif.

   `Kit paths` menjumlahkan estimasi (kata × 1,3) untuk rule, modul 00, wrapper aktif, dan modul tugas. Triage dan authoring mencakup verifikasi 02. `triage+lessons` menambah 03. Grill Mode 1 mencakup 09 serta 06 §0.1 dan §4. `n/a` berarti ada komponen yang tidak dapat diukur. Hitung profil, isi lessons proyek, adapter, dan keluaran tool terpisah saat mengevaluasi sesi aktual.
4. **Hemat Kuota dengan Batas 2x Retry:** Jika **`M1`** gagal 2 kali berturut-turut pada error yang sama, jangan terus mengulang di `M1` — segera hentikan dan eskalasi ke **`M2`** (atau **`M3`** untuk RCA lintas file).

### Aturan Sesi & Wave
- **1 Wave = 1 Sesi Chat:** Setelah satu Wave selesai dan lolos `02-qa-release-check.md`, minta agent menjalankan skill **`session-handoff`**, lalu buka **chat baru** untuk Wave berikutnya.
- **Batas Retry Maksimal 2x:** Jika agent gagal 2 kali berturut-turut pada gejala yang sama, agent berhenti dan mengeskalasi ke Anda (`Needs Human`).
- **Pisahkan Plan dan Execute:** Pastikan agent menyelesaikan `scenarios/<domain>-<feature>.md` atau *Plan/Triage Summary* (daftar target file, layer, dan command uji terisolasi) sebelum mulai mengedit kode.

---

## 4. Alur Kerja Harian (4 Skenario Utama)

### A. Triage & Perbaikan Test Gagal (`qa-triage-gate`)
Gunakan alur ini saat test gagal, report merah, atau soft-assert gagal (`core/01-triage-and-rca.md` -> `core/02-qa-release-check.md` -> `core/03-lessons-and-review.md`):

1. **Tentukan mode eksekusi di prompt Anda** (jika tidak disebut, agent memakai *Analyze only* agar aman):
   - *Analyze only* (default): agent hanya menganalisa dan mengklasifikasikan `CAT-1..6` tanpa mengedit file.
   - *Analyze then confirm*: agent menampilkan *Patch Plan* dan menunggu persetujuan Anda sebelum mengedit.
   - *Analyze and fix*: agent menganalisa, memperbaiki di layer tersempit, lalu menjalankan release check.
2. **Jalankan preflight ringkas:** Baca hasil parser teks (bukan JSON mentah atau screenshot), cek waktu file report (`LastWriteTime`), dan periksa `adapter/project-lessons.md`.
3. **Lakukan RCA read-only (Phase 2):** Baca `±30` baris di sekitar error, jalankan maksimal 1 probe fokus jika perlu, lalu pisahkan `Test/Harness Bug`, `Confirmed Defect`, dan `Pending Confirmation`.
4. **Terapkan patch dan release check:** Perbaiki di layer tersempit (maksimal 2 percobaan), lalu jalankan `02-qa-release-check.md` (static check -> focused proof 1 test -> nearest affected gate -> soft-assert audit -> `git diff` boundary check).

### B. QA Thinking, Sequencing & Coverage Audit (`qa-planning-and-audit`)
Gunakan alur ini saat merancang skenario dari PRD/UI atau mengaudit test yang sudah ada (`core/04`..`06`):

1. **Petakan prioritas (`04-core-qa-thinking.md`):** Pecah alur menjadi 5-Tier dependensi, tentukan prioritas `P0–P3` (Wave 1–4), dan nilai risiko `S1–S4`.
2. **Jalankan 5-Layer Coverage Gap Audit (`06-test-authoring-and-audit.md`):** Cek celah terhadap Unit Test/DTO SSOT, Endpoint-to-UI map, kelengkapan UI (Shift-Left `@api` + Lean `@ui` CRUD / 5-Layer Report), kualitas assertion, dan `Defect Candidate`.
3. **Terapkan Senior Rigor Track (Khusus `P0/P1` atau `S1/S2`):** Agent wajib menulis **4-line Pre-Code Contract** dan **1-Pass Diff-Only Self-Review** (dengan bukti `Can-Fail` & `Outside Judge` dalam bahasa bisnis/UI terlebih dahulu) sebelum masuk ke `02-qa-release-check.md`.

### C. Authoring Test Baru (Wave-by-Wave)
Ikuti urutan berikut agar test baru bebas dari *state pollution* dan *false pass*:

1. **Tulis kontrak skenario dulu (*Spec-Before-Code*):** Buat `scenarios/<domain>-<feature>.md` dari `templates/scenario-spec.md` (pisahkan `Priority P0–P3` dari `Risk Severity S1–S4`, catat `Discovery Evidence` dari source/`_map.json`, dan tandai `[UNEXPLORED]` bila ada), lalu tawarkan `/qa-grill <domain>-<feature>` (Mode 1) sebelum menyentuh kode test.
2. **Patch berurutan:** Mulai dari test harness/seed/mock + `@api` contract test, lanjut ke selector terverifikasi + Page Object/Fixtures, lalu buat spec (`*.spec.ts`) atau `.feature` + Steps dengan Scenario ID identik.
3. **Uji terisolasi dulu:** Pastikan 1 spec atau scenario baru berjalan hijau secara terisolasi (termasuk *Conditional Can-Fail Check* untuk assertion baru) sebelum menyentuh folder gate.
4. **Jalankan nearest affected gate & tutup Wave:** Jalankan folder/profile terdekat, tuntaskan `02-qa-release-check.md` (termasuk `run-qa-checks.mjs --check-forbidden --check-traceability`), catat maksimal 1 lesson baru jika ada, lalu jalankan `session-handoff`.

### D. Mempelajari Halaman Baru & Cek Perubahan Otomatis (`07-script-first-browser-runner.md`)
Gunakan alur ini saat ingin AI memahami halaman aplikasi (misalnya halaman Report, Form, atau Modal), mengecek tombol yang macet, atau membandingkan kondisi halaman sebelum dan sesudah perubahan. **Kamu cukup beri perintah bahasa biasa (lihat §7)** — AI yang mengatur proses di balik layar secara bertahap:

- **Level 1 — Peta Halaman Ringkas (`_map.json`, Otomatis):** AI memindai halaman sekali jalan dan hanya membaca ringkasan terpentingnya (tombol/form, popup/toast, header + 1 contoh baris tabel, pagination, daftar API, dan error). Jauh lebih hemat token dibanding membaca halaman mentah.
- **Cek Perubahan Otomatis (`_delta.json` / `--diff`):** Jika kamu ingin membandingkan kondisi sebelum dan sesudah klik filter (atau membandingkan versi kemarin vs hari ini), skrip lokal yang menghitung selisihnya. AI langsung melaporkan apakah hanya angkanya yang berubah (**data**) atau ada tombol/kolom/API yang rusak (**struktur**).
- **Level 2 & Level 3 (Otomatis saat kasus rumit & multi-step wizard):** Jika ada area yang terlalu padat, tombol macet setelah 1 kali perbaikan, atau alur berbentuk *multi-step wizard* (mis. Cart -> Checkout), AI otomatis memakai **Level 2 `--flow`** (`dumpMap` per langkah dengan batas mutasi aman, serta auto-dump `_failure.map.json` bila ada langkah yang gagal) atau berhenti untuk masuk mode pemeriksaan langsung atas izinmu (Level 3).

### E. Kontrak 1-to-1 & `/qa-grill` Lintas-Sesi (`09-qa-grill.md`)
Gunakan alur ini agar skenario mudah dibaca non-developer dan hasil test PASS diaudit independen oleh model berbeda:

- **Naming 1-to-1 (`core/06` §0.1):** Simpan catatan skenario di `scenarios/<domain>-<feature>.md` (dari `templates/scenario-spec.md`) sejajar dengan `tests/<layer>/<domain>-<feature>.spec.ts` menggunakan ID identik (`CHK-01`, `AUTH-01`). Hindari nama berbasis batch seperti `wave2-scenario-spec.md`.
- **Mode 1 (Pre-Code Scenario Grill):** Jalankan `/qa-grill <domain>-<feature>` setelah `scenarios/<domain>-<feature>.md` selesai dibuat (sebelum coding) untuk mengkritisi celah *negative path*, isolasi data paralel, dan asumsi tersembunyi.
- **Mode 2 (Post-Pass Cross-Model Audit):** Setelah test PASS, buka **chat baru** dengan model berbeda lalu jalankan `/qa-grill <domain>-<feature>`. Agent hanya membaca artefak di disk secara *read-only* dan melaporkan temuan (*false green*, *tautology*, *silent skip*, pelanggaran aturan kit) dalam bahasa manusia sebelum Anda memberi izin perbaikan.

---

## 5. Referensi Cepat Skrip (`qa-agent-kit/scripts/`)

> *Catatan untuk pengguna non-teknis: Bagian ini hanya referensi untuk AI atau developer. Kamu tidak perlu mengetik perintah di bawah secara manual.*

| Skrip | Kapan Dipakai | Contoh Penggunaan |
|---|---|---|
| `qa-snapshot.mjs` | Orientasi workspace saat memulai sesi (<= 1.5 KB) | `node qa-agent-kit/scripts/qa-snapshot.mjs` |
| `parse-playwright-json.mjs` | Parser fail-closed untuk Playwright JSON & Cucumber JSON (exit `1` pada `Fail`, `0` test, atau `@quarantine` kadaluarsa) + ekspor HTML/PDF (`--html`, `--meta`) | `node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json` |
| `run-qa-checks.mjs` | Menggabungkan static check, `--check-forbidden`, dan `--check-traceability` dalam 1 perintah | `node qa-agent-kit/scripts/run-qa-checks.mjs --fail-fast --check-forbidden --check-traceability "<cmd1>"` |
| `ui-scout.mjs` | 3-Layer Knowledge Map (`_map.json`), flow capture (`_delta.json`), local `--diff`, dan `probe` | `node qa-agent-kit/scripts/ui-scout.mjs --discover "<url>"` |
| `sync-wrappers.mjs` | Menyinkronkan wrapper ke `.agents/` dan mengecek parity SHA-256 | `node qa-agent-kit/scripts/sync-wrappers.mjs --check` |

### Arsip Report per Run (`REPORT_HISTORY=true`)

Aktifkan `REPORT_HISTORY=true` di `.env` agar run lokal tidak saling menimpa (tetap nonaktif otomatis di CI kecuali memakai `--history`). Setiap run tersimpan mandiri di `reports/runs/<ts>_<env>_<label>_<STATUS>/` lengkap dengan `evidence/` terisolasi:

```powershell
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label init
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label regression
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label retest-BUG-12
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label uat --html reports/uat-report.html --meta uat-meta.json
node qa-agent-kit/scripts/parse-playwright-json.mjs --reindex   # sinkronkan index.md setelah hapus folder manual
```

---

## 6. Guardrail Penting & Yang Dilarang

1. **Zero-Production-Touch:** Jangan mengedit kode aplikasi produksi atau folder bersama tim yang dikecualikan di `adapter/project-profile.md`.
2. **Forbidden Fixes:** Jangan mengakali test agar hijau dengan fixed sleep, forced interaction, pelemahan assertion, `catch(() => {})` kosong, atau retry tersembunyi.
3. **Token Hygiene:** Jangan membaca mentah file JSON report besar, HTML report, atau screenshot `.png`; selalu gunakan parser teks.
4. **Defect Confirmation Gate:** Pastikan semua 3 syarat terpenuhi sebelum melabeli bug aplikasi: *(1) bukan gap lokal/mock*, *(2) ada bukti `file:line` kode produksi*, dan *(3) aturan bisnis terkonfirmasi* (jika ragu, tandai **`Pending Confirmation`**).
5. **5 Canonical Status Labels:** Laporan akhir wajib memakai salah satu dari `Clean Pass`, `Pass with Findings`, `Fail`, `Blocked`, atau `Unavailable`. Jika muncul trigger eskalasi (`Needs Human` sesuai `02-qa-release-check.md` §5), agent wajib berhenti dan menjelaskannya ke Anda dalam bahasa awam terlebih dahulu.

---

## 7. Contoh Prompt Siap Pakai

- **Onboarding Project Baru / Setelah `git pull` (Pertama Kali):**
  > "Jalankan Phase 0 Onboarding dari `qa-agent-kit/core/05-project-onboarding.md`. Mulai dengan `node qa-agent-kit/scripts/qa-snapshot.mjs`, lakukan *read-only discovery* struktur workspace, lalu siapkan `qa-agent-kit/adapter/project-profile.md`, `adapter/project-lessons.md`, dan `.env.example`/`.env` (jika belum ada). Jika belum ada test runner, tanyakan Stack Gate `Q1–Q3` terlebih dahulu."
- **Analisa Kegagalan (Read-Only):**
  > "Analisa report test terbaru untuk fitur [nama fitur] (mode: Analyze only). Klasifikasikan CAT-1..6 dan tunjukkan root cause + buktinya."
- **Perbaikan Terarah (`M2` Plan → `M1` Execute):**
  > "Perbaiki test gagal di `[file.spec.ts / feature]` (mode: Analyze and fix). Buat Plan/Triage Summary dulu, patch layer tersempit, lalu jalankan qa-release-check."
- **Audit Coverage (`M3` — Deep Audit):**
  > "Lakukan 5-Layer Coverage Gap Audit untuk modul [nama modul] menggunakan `qa-planning-and-audit`, urutkan temuan berdasarkan S1–S4."
- **Authoring 1 Wave (`M2` Plan → `M1` Execute):**
  > "Kerjakan authoring Wave [N] untuk fitur [<domain>-<feature>]. Buat kontrak `scenarios/<domain>-<feature>.md` dulu (pisahkan `P0–P3` & `S1–S4`, sertakan `Discovery Evidence`) sebelum menulis kode test, verifikasi 1 spec terisolasi dulu sebelum folder gate, dan akhiri dengan `run-qa-checks.mjs --check-forbidden --check-traceability` serta qa-release-check."
- **Pelajari Halaman Baru & Usulkan Skenario (Ramah Non-Teknis):**
  > "Pelajari halaman/alur `[URL halaman, mis. Checkout atau Report]` menggunakan `ui-scout.mjs` (`--discover`, lalu lanjutkan `--flow` untuk multi-step wizard sesuai batas mutasi). Jelaskan tombol, tabel, dan API dalam bahasa biasa, tandai langkah yang belum terjangkau sebagai `[UNEXPLORED]`, pisahkan `P0–P3` dari `S1–S4`, lalu tuliskan kontrak skenarionya ke `scenarios/<domain>-<feature>.md`."
- **Cek Perubahan Halaman / Bandingkan Versi (`--diff`):**
  > "Bandingkan peta halaman `[URL halaman]` hari ini dengan peta sebelumnya menggunakan `ui-scout.mjs --diff`. Beri tahu saya dalam bahasa awam apakah hanya data yang berubah atau ada kolom tabel, tombol, atau API yang rusak."
- **Scenario Grill / Cross-Model Audit (`/qa-grill`):**
  > "Jalankan `/qa-grill checkout-cart` secara read-only. Cek `scenarios/checkout-cart.md` terhadap pasangan `.spec.ts`, `git diff`, dan hasil report terbaru, lalu tampilkan temuan bernomor beserta rekomendasi jawaban."

---

## 8. Standar CI-First (Default v0.3)

- **Pipeline Tier & Budget:**
  - `@smoke` (`P0`): berjalan di setiap PR/commit (`TARGET_ENV=ci` atau `local`), batas waktu `<= 5` menit (blocking merge gate).
  - `@critical` (`P1`): berjalan post-deploy ke staging (`TARGET_ENV=staging`), batas waktu `<= 20` menit (blocking promotion gate).
  - `@regression` (`P2–P3`): berjalan nightly atau release candidate (sharded, blocking RC).
- **Parallel-First & 3-Pattern Data Isolation (`core/06` §4):**
  - *Shared Seed (Read-Only)* untuk read, list, search, dan report.
  - *Unique Dynamic Data* (`<prefix>-<TEST_RUN_ID>-<worker>-<rand>`) untuk create.
  - *Self-Provisioned* (setup via API -> mutate -> delete di teardown) untuk edit, delete, dan state transition.
- **Human Gate untuk `@quarantine` & `@serial`:** Penambahan atau penghapusan `@quarantine` (`issue:<id>`, `expires:<YYYY-MM-DD>`, maks 14 hari) serta opt-in `@serial` wajib disetujui Human Gate (`core/00` §2, §6 C3/C6).
- **Profil Eksekusi Terkunci:** `VIEWPORT=1366x768`, `TIMEZONE=UTC`, dan `LOCALE=en-US` harus sama antara lokal dan CI (hindari `--start-maximized` atau `viewport: null`).

---

## 9. Catatan Istilah & Singkatan (Glossary)

- **`§` (Section sign):** Singkatan dari **Section** / Bagian saat merujuk ke bagian dokumen (mis. `§2` = Section 2, `§6 C3` = Section 6 aturan C3).
- **`M0–M3` (Model Capability Tiers):** 4 tingkat kapabilitas universal lintas IDE AI (`M0` skrip lokal 0-token, `M1` *Fast/Economy* untuk eksekusi mekanis, `M2` *Standard/Balanced* untuk onboarding/eksplorasi/planning, `M3` *Deep/Frontier* untuk audit *read-only* `/qa-grill` & RCA kompleks — lihat `core/00-qa-principles.md` §2).
- **`P0–P3` (Priority):** Tingkat prioritas otomasi (`P0` Critical, `P1` High, `P2` Medium, `P3` Low), dipetakan ke Wave 1–4 di `core/04-core-qa-thinking.md` §3.
- **`S1–S4` (Severity):** Tingkat keparahan risiko/defect (`S1` Critical/Blocker, `S2` High, `S3` Medium, `S4` Low), dipisahkan dari prioritas di `core/04-core-qa-thinking.md` §4.
- **`Q1–Q3` (Stack Gate Questions):** 3 pertanyaan berurutan saat onboarding project baru — `Q1` target layer (`UI Web`/`API`/`Mobile`), `Q2` framework, `Q3` mode Playwright (`core/05-project-onboarding.md` §1).
- **`CAT-1..6` (Failure Categories):** Kategori klasifikasi kegagalan test saat triage (`CAT-1` s/d `CAT-6`) di `core/01-triage-and-rca.md` §2.
- **`C1–C7` (CI-First Rules):** 7 aturan standar eksekusi CI-First di `core/00-qa-principles.md` §6.
- **`SSOT`:** *Single Source of Truth* (sumber utama yang disinkronkan ke salinan turunan).
- **`RCA`:** *Root Cause Analysis* (analisa akar masalah berbasis bukti kode/log).
- **`SIT` / `PRD`:** *System Integration Testing* / *Product Requirements Document*.
- **`POM` / `BDD` / `DTO`:** *Page Object Model* / *Behavior-Driven Development* / *Data Transfer Object*.
- **`_map.json` (3-Layer Knowledge Map):** Peta ringkas satu halaman aplikasi yang dibuat `ui-scout.mjs` (berisi daftar tombol/form, struktur tabel/data, popup/pesan error, skema API tanpa data sensitif, dan error sistem) agar AI akurat sekaligus hemat token.
- **`_delta.json` (*Data Drift* vs *Structure Drift*):** Ringkasan perubahan otomatis dari skrip lokal yang membedakan perubahan angka/transaksi biasa (*data drift*) dari kerusakan kolom, tombol, atau API (*structure drift*).
- **`CI` / `PR` / `RC`:** *Continuous Integration* / *Pull Request* / *Release Candidate*.
- **`EP / BVA`:** *Equivalence Partitioning & Boundary Value Analysis* — teknik menguji perwakilan kelompok input valid/tidak valid serta angka tepat di batas minimum/maksimum (`min-1, min, max, max+1`).
- **`TBC`:** *To Be Confirmed* — aturan bisnis yang belum pasti dan ditandai 1 pertanyaan terbuka agar tidak ditebak AI.
- **`Expected-Fail` (`test.fail()`):** Penanda resmi di CI untuk bug `S2–S4` terkonfirmasi yang belum sempat diperbaiki; otomatis berubah merah saat bug selesai diperbaiki developer agar QA mencabut penanda tersebut.
- **`@quarantine` & `@mutating`:** `@quarantine` = test bermasalah yang dipisah sementara maks 14 hari dengan nomor tiket & tanggal kadaluarsa; `@mutating` = penanda test yang menambah/mengubah/menghapus data.
- **`Human Gate`:** Titik berhenti wajib di mana AI dilarang mengambil keputusan atau mengedit tanpa persetujuan manusia.
- **`Tautology / False Green`:** Test semu yang terlihat hijau/lulus padahal tidak benar-benar memeriksa fitur atau selalu membandingkan data dengan dirinya sendiri.
