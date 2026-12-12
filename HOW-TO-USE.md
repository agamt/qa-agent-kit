# How to Use `qa-agent-kit` (Panduan Praktis)

`qa-agent-kit` adalah panduan kerja QA berbasis AI yang portabel dan tidak terikat ke satu framework. Kit ini memisahkan tugas perencanaan berat (*Planner*) dari eksekusi rutin (*Executor*) agar kuota token tetap hemat.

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
| `core/00..08` | Aturan inti, alur triage, gate verifikasi, QA thinking, onboarding, audit, browser runner, dan panduan dokumen | **Portabel** (jangan diubah per project) |
| `adapter/project-*.md` | Profil repo, command lokal, *lessons learned*, domain map, dan pola testing khusus project aktif | **Per-Project** (gitignored secara default) |
| `templates/` | Template starter untuk `adapter/project-profile.md` & `project-lessons.md`, plus `templates/adapters/` (mis. `playwright.md`) | **Portabel** |
| `scripts/` | Skrip Node.js tanpa dependensi eksternal (`qa-snapshot`, `parse-playwright-json`, `run-qa-checks`, `capture-flow`, `sync-wrappers`) | **Portabel** |
| `wrappers/antigravity/` | Rule dan skill tipis (*SSOT*) yang disinkronkan ke `.agents/` | **Portabel** |

---

## 2. Setup Awal & Onboarding ke Project Baru

Ikuti langkah berikut saat memasang `qa-agent-kit` ke repository baru (ditandai siapa yang mengerjakan tiap langkah):

1. **Salin folder kit (Anda):** Salin `core/`, `scripts/`, `templates/`, `wrappers/`, dan `.gitignore` ke root workspace baru.
2. **Sinkronkan wrapper Antigravity (Anda):** Jalankan perintah berikut untuk membuat atau memperbarui `.agents/rules/` dan `.agents/skills/`:
   ```powershell
   node qa-agent-kit/scripts/sync-wrappers.mjs
   node qa-agent-kit/scripts/sync-wrappers.mjs --check
   ```
3. **Jalankan Phase 0 Onboarding (Anda memicu -> Agent mengeksekusi):**
   Karena direktori `adapter/` dikecualikan dari Git (`qa-agent-kit/.gitignore`), setiap pengguna yang baru melakukan `pull` atau `clone` wajib menjalankan langkah ini satu kali (lihat contoh prompt pada §7). Tidak ada skrip generator CLI terpisah — **agent akan otomatis membuat file konfigurasi** setelah Anda menjawab **Stack Gate**:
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

## 3. Panduan Memilih Model & Mengatur Sesi

Pilih mode model sesuai kompleksitas tugas agar kuota tetap hemat:

| Jenis Tugas | Mode / Model | Alasan |
|---|---|---|
| Perbaikan mekanis (selector `CAT-3A/3B`, wiring `CAT-5`, edit 1 file, dry-run) | **Standalone `Hydrogen`** | Eksekusi langsung dan verifikasi terisolasi tanpa planning berat. |
| Authoring atau hardening 1 Wave, serta `Analyze and fix` multi-file | **`Orchestrator`** (`Neon` Plan -> `Hydrogen` Execute) | `Neon` menyusun rencana ringkas, lalu `Hydrogen` mengeksekusi patch dan gate. |
| Onboarding Phase 0, analisa SIT/PRD, 5-layer audit, atau RCA lintas layer (`CAT-1`/`CAT-6`/`Confirmed Defect`) | **Standalone `Neon`** | Butuh penalaran lintas file dan pembuktian hipotesis yang ketat. |

### Aturan Sesi & Wave
- **1 Wave = 1 Sesi Chat:** Setelah satu Wave selesai dan lolos `02-qa-release-check.md`, minta agent menjalankan skill **`session-handoff`**, lalu buka **chat baru** untuk Wave berikutnya.
- **Batas Retry Maksimal 2x:** Jika agent gagal 2 kali berturut-turut pada gejala yang sama, agent berhenti dan mengeskalasi ke Anda (`Needs Human`).
- **Pisahkan Plan dan Execute:** Pastikan agent menyelesaikan daftar target file, layer, dan command uji terisolasi di fase *Plan/Triage* sebelum mulai mengedit kode.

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
2. **Jalankan 5-Layer Coverage Gap Audit (`06-test-authoring-and-audit.md`):** Cek celah terhadap Unit Test/DTO SSOT, Endpoint-to-UI map, kelengkapan UI (12-Point CRUD / 5-Layer Report), kualitas assertion, dan `Defect Candidate`.
3. **Terapkan Senior Rigor Track (Khusus `P0/P1` atau `S1/S2`):** Agent wajib menulis **Depth Lens** (`Reframe` + `Outside Judge` dengan bahasa bisnis/UI terlebih dahulu), **4-line Pre-Code Contract**, dan **1-pass Adversarial Self-Check** (dibuktikan dengan pengujian `can-fail`) sebelum masuk ke `02-qa-release-check.md`.

### C. Authoring Test Baru (Wave-by-Wave)
Ikuti urutan berikut agar test baru bebas dari *state pollution* dan *false pass*:

1. **Patch berurutan:** Mulai dari test harness/seed/mock + contract test, lanjut ke selector terverifikasi + Page Object/Fixtures, lalu buat spec (`*.spec.ts`) atau `.feature` + Steps.
2. **Uji terisolasi dulu:** Pastikan 1 spec atau scenario baru berjalan hijau secara terisolasi (termasuk *Conditional Can-Fail Check* untuk assertion baru) sebelum menyentuh folder gate.
3. **Jalankan nearest affected gate:** Jalankan folder atau profile terdekat hanya setelah pengujian terisolasi hijau.
4. **Tutup Wave:** Jalankan `02-qa-release-check.md`, catat maksimal 1 lesson baru jika ada, lalu jalankan `session-handoff`.

### D. Eksplorasi DOM & Capture Script-First (`07-script-first-browser-runner.md`)
Gunakan cara ini saat mencari selector akurat dari UI live atau mendiagnosis `CAT-3B` yang berulang:

- Jalankan `node qa-agent-kit/scripts/capture-flow.mjs` (`--discover`, `--flow`, atau `probe`) sebagai pengganti klik browser manual per langkah.
- Periksa `_network.json` dan `_console.json` di folder output ber-timestamp (`capture-output/<runId>/`, gitignored) untuk memastikan API dan console bersih.

---

## 5. Referensi Cepat Skrip (`qa-agent-kit/scripts/`)

| Skrip | Kapan Dipakai | Contoh Penggunaan |
|---|---|---|
| `qa-snapshot.mjs` | Orientasi workspace saat memulai sesi (<= 1.5 KB) | `node qa-agent-kit/scripts/qa-snapshot.mjs` |
| `parse-playwright-json.mjs` | Membaca hasil `@playwright/test --reporter=json` tanpa membuka JSON mentah | `node qa-agent-kit/scripts/parse-playwright-json.mjs --file <path-to-results.json>` |
| `run-qa-checks.mjs` | Menggabungkan beberapa static check atau dry-run dalam 1 perintah | `node qa-agent-kit/scripts/run-qa-checks.mjs --fail-fast "<cmd1>" "<cmd2>"` |
| `capture-flow.mjs` | Live DOM discovery, flow capture, dan `probe` selector | `node qa-agent-kit/scripts/capture-flow.mjs --discover --url <url>` |
| `sync-wrappers.mjs` | Menyinkronkan wrapper ke `.agents/` dan mengecek parity SHA-256 | `node qa-agent-kit/scripts/sync-wrappers.mjs --check` |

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
- **Perbaikan Terarah (Orchestrator):**
  > "Perbaiki test gagal di `[file.spec.ts / feature]` (mode: Analyze and fix). Buat Plan/Triage Summary dulu, patch layer tersempit, lalu jalankan qa-release-check."
- **Audit Coverage (Standalone Neon):**
  > "Lakukan 5-Layer Coverage Gap Audit untuk modul [nama modul] menggunakan `qa-planning-and-audit`, urutkan temuan berdasarkan S1–S4."
- **Authoring 1 Wave (Orchestrator):**
  > "Kerjakan authoring Wave [N] untuk skenario [daftar skenario]. Ikuti Pre-Code Contract, verifikasi 1 spec terisolasi dulu sebelum folder gate, dan akhiri dengan qa-release-check."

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
- **`P0–P3` (Priority):** Tingkat prioritas otomasi (`P0` Critical, `P1` High, `P2` Medium, `P3` Low), dipetakan ke Wave 1–4 di `core/04-core-qa-thinking.md` §3.
- **`S1–S4` (Severity):** Tingkat keparahan risiko/defect (`S1` Critical/Blocker, `S2` High, `S3` Medium, `S4` Low), dipisahkan dari prioritas di `core/04-core-qa-thinking.md` §4.
- **`Q1–Q3` (Stack Gate Questions):** 3 pertanyaan berurutan saat onboarding project baru — `Q1` target layer (`UI Web`/`API`/`Mobile`), `Q2` framework, `Q3` mode Playwright (`core/05-project-onboarding.md` §1).
- **`CAT-1..6` (Failure Categories):** Kategori klasifikasi kegagalan test saat triage (`CAT-1` s/d `CAT-6`) di `core/01-triage-and-rca.md` §2.
- **`C1–C7` (CI-First Rules):** 7 aturan standar eksekusi CI-First di `core/00-qa-principles.md` §6.
- **`SSOT`:** *Single Source of Truth* (sumber utama yang disinkronkan ke salinan turunan).
- **`RCA`:** *Root Cause Analysis* (analisa akar masalah berbasis bukti kode/log).
- **`SIT` / `PRD`:** *System Integration Testing* / *Product Requirements Document*.
- **`POM` / `BDD` / `DTO`:** *Page Object Model* / *Behavior-Driven Development* / *Data Transfer Object*.
- **`CI` / `PR` / `RC`:** *Continuous Integration* / *Pull Request* / *Release Candidate*.
