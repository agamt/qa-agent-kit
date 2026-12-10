# How to Use `qa-agent-kit` (Panduan Lengkap & Terstruktur)

`qa-agent-kit` adalah sistem kerja QA agentic yang portabel, *framework-agnostic*, dan dirancang agar **Orchestrator-friendly** (hemat kuota: *Planner* berat hanya turun saat planning/deep RCA, sedangkan eksekusi rutin ditangani *Executor* ringan).

---

## 1. Peta Struktur `qa-agent-kit`

| Folder / File | Fungsi | Sifat |
|---|---|---|
| `core/00..07` | Aturan inti, alur triage, gate verifikasi, QA thinking, onboarding, authoring/audit, dan script-first browser runner | **Portabel** (jangan diubah per project) |
| `adapter/project-*.md` | Profil repo, command lokal, *lessons learned*, domain map, dan pola testing khusus project aktif | **Per-Project** (gitignored by default) |
| `templates/` | Starter template untuk membuat `adapter/project-profile.md` & `project-lessons.md` di project baru, plus `templates/adapters/` (adapter sintaks per framework, mis. `playwright.md`) | **Portabel** |
| `scripts/` | Skrip Node.js tanpa dependensi eksternal (`qa-snapshot`, `parse-playwright-json`, `run-qa-checks`, `capture-flow`, `sync-wrappers`) | **Portabel** |
| `wrappers/antigravity/` | Rule & skill tipis (*SSOT*) yang disinkronkan ke `.agents/` | **Portabel** |

---

## 2. Setup Awal & Onboarding ke Project Baru

Jika Anda membawa `qa-agent-kit` ke repository/project baru:

1. **Salin folder** `qa-agent-kit/` (`core/`, `scripts/`, `templates/`, `wrappers/`, `.gitignore`) ke root workspace baru.
2. **Sinkronkan wrapper Antigravity** (membuat/memperbarui `.agents/rules/` dan `.agents/skills/`):
   ```powershell
   node qa-agent-kit/scripts/sync-wrappers.mjs
   node qa-agent-kit/scripts/sync-wrappers.mjs --check
   ```
3. **Jalankan Phase 0 Onboarding** (`core/05-project-onboarding.md`):
   - Minta agent melakukan *read-only discovery* struktur workspace.
   - Jika project automation baru, agent akan menjalankan **Stack Gate** (`Q1–Q3`) terlebih dahulu:
     1. **Q1 (Layers):** Target layer (`UI Web`, `API`, `Mobile`)
     2. **Q2 (Framework):** Target framework (`Playwright` punya adapter bawaan `templates/adapters/playwright.md`; framework lain memicu Human Gate untuk membuat adapter)
     3. **Q3 (Jika Playwright):** **(1) Pure E2E Playwright (`@playwright/test` + POM + Fixtures)**, **(2) Playwright + Cucumber BDD (`.feature` + Step Definitions)**, atau **(3) Hybrid**
   - Seed `qa-agent-kit/adapter/project-profile.md` dan `qa-agent-kit/adapter/project-lessons.md` dari folder `templates/`.
   - Untuk project baru, agent juga menyalin `templates/.env.example` ke `.env.example` & `.env` (isi `TARGET_ENV`, `BASE_URL`, `API_URL`, `AUTH_MODE`, `TEST_USERNAME`, `TEST_PASSWORD`, `API_TOKEN`, `ALLOW_MUTATION`, `TEST_RUN_ID`, `TIMEZONE`, `LOCALE`, `RETRIES`, `REPORT_ENABLED`, `REPORT_TYPES`, `REPORT_DIR`, serta key adapter seperti `BROWSER`, `HEADLESS`, `VIEWPORT=1366x768`, `WORKERS`; profil eksekusi terkunci `1366x768` lokal = CI).
4. **Verifikasi kesiapan** dengan snapshot 1 perintah:
   ```powershell
   node qa-agent-kit/scripts/qa-snapshot.mjs
   ```

---

## 3. Panduan Memilih Model & Mengatur Sesi (`Orchestrator-Friendly`)

Agar kuota hemat dan tidak memicu eskalasi berulang ke model berat:

| Jenis Tugas | Mode / Model yang Disarankan | Alasan |
|---|---|---|
| Fixing mekanis (selector `CAT-3A/3B`, wiring `CAT-5`, edit 1 file, cek dry-run) | **Standalone `Hydrogen`** | Tidak butuh planning berat; langsung eksekusi & verifikasi terisolasi. |
| Authoring/hardening 1 Wave atau `Analyze and fix` multi-file normal | **`Orchestrator`** (`Neon` Plan/Triage -> `Hydrogen` Execute/Verify) | `Neon` menyusun *Plan/Triage Summary* ringkas, `Hydrogen` mengeksekusi patch & gate secara mekanis. |
| Phase 0 onboarding, analisis SIT/requirement, 5-layer coverage audit, atau deep RCA lintas layer (`CAT-1`/`CAT-6`/`Bug PRD`) | **Standalone `Neon`** | Butuh penalaran lintas-file dan falsifikasi hipotesis yang presisi. |

### Aturan Wajib Sesi & Wave
- **1 Wave = 1 Sesi Chat:** Setelah satu Wave selesai dan lolos `02-qa-release-check.md`, jalankan **`session-handoff`** lalu buka **chat baru** sebelum memulai Wave berikutnya.
- **Batas Retry Maksimal 2x:** Jika gagal 2 kali berturut-turut pada gejala yang sama, **berhenti dan eskalasi (`Needs Human`)** — jangan lanjut mencoba membabi buta.
- **Pisahkan Plan vs Execute:** Pastikan fase *Plan/Triage* menghasilkan daftar target file, layer, dan command uji terisolasi yang jelas sebelum masuk ke fase *Execute*.

---

## 4. Alur Kerja Harian (4 Skenario Utama)

### A. Triage & Perbaikan Test Gagal (`qa-triage-gate`)
Digunakan saat ada test gagal, report merah, atau soft-assert gagal (`core/01-triage-and-rca.md` -> `core/02-qa-release-check.md` -> `core/03-lessons-and-review.md`):

1. **Pilih Execution Mode** di prompt Anda:
   - *Analyze only* (default): hanya analisa & klasifikasi `CAT-1..6`, tanpa edit file.
   - *Analyze then confirm*: tampilkan *Patch Plan* dan tunggu approval Anda.
   - *Analyze and fix*: analisa -> patch layer tersempit -> wajib lolos release check.
2. **Preflight & Parser Ringkas:** Agent wajib membaca hasil parser (bukan JSON mentah/screenshot), mengecek kesegaran report (`LastWriteTime`), dan memindai `adapter/project-lessons.md`.
3. **RCA Read-Only (Phase 2):** Agent membaca `±30` baris di sekitar error, melakukan maksimal 1 probe fokus jika perlu, dan memisahkan `Test/Harness Bug` vs `Bug PRD` vs `TBC`.
4. **Surgical Patch & Release Check:** Patch di layer tersempit (maksimal 2 percobaan), lalu wajib melewati `02-qa-release-check.md` (static check -> focused proof 1 test -> nearest affected gate -> soft-assert audit -> `git diff` boundary check).

### B. QA Thinking, Sequencing & Coverage Audit (`qa-planning-and-audit`)
Digunakan saat merancang skenario dari PRD/UI atau mengaudit test yang sudah ada (`core/04`..`06`):

1. **Requirement & Prioritas (`04-core-qa-thinking.md`):** Memecah flow menjadi 5-Tier dependensi, prioritas `P0–P3` (Wave 1–4), dan Risk Severity `S1–S4`.
2. **5-Layer Coverage Gap Audit (`06-test-authoring-and-audit.md`):** Mengecek celah terhadap Unit Test/DTO SSOT, Endpoint-to-UI map, kelengkapan komponen UI (12-Point CRUD / 5-Layer Report), kualitas assertion, dan validasi `Bug PRD Candidate`.
3. **Senior Rigor Track (Khusus `P0/P1` / `S1/S2`):** Wajib menulis **Depth Lens** (`Reframe` + `Outside Judge` — dijelaskan dalam bahasa bisnis/UI terlebih dahulu) untuk analisis/audit, **4-line Pre-Code Contract** sebelum coding, dan **1-pass Adversarial Self-Review** (dibuktikan lewat `can-fail` nyata, bukan asumsi AI) sebelum `02-qa-release-check.md`.

### C. Authoring Test Baru (Wave-by-Wave)
Urutan eksekusi yang aman agar tidak terjadi *state pollution* atau *false pass*:

1. **Urutan Patch:** Test harness/seed/mock + contract test -> Verified selector + Page Object/Fixtures -> Spec (`*.spec.ts`) atau `.feature` + Steps.
2. **Isolasi Terlebih Dahulu:** Jalankan dan pastikan **1 spec/scenario terisolasi** hijau terlebih dahulu (termasuk *Conditional Can-Fail Check* untuk assertion baru). **Jangan** menjalankan full suite saat masih debugging.
3. **Nearest Affected Gate:** Baru jalankan folder/profile terdekat setelah focused proof hijau.
4. **Tutup Wave:** Jalankan `02-qa-release-check.md`, catat lesson baru jika ada (`max 1` entry), lalu lakukan `session-handoff` sebelum Wave berikutnya.

### D. Eksplorasi DOM & Capture Script-First (`07-script-first-browser-runner.md`)
Saat butuh selector akurat dari UI live atau diagnosis `CAT-3B` yang membandel:

- Gunakan `node qa-agent-kit/scripts/capture-flow.mjs` (`--discover`, `--flow`, atau `probe`) daripada loop browser manual per langkah.
- Periksa output ringkas `_network.json` dan `_console.json` di folder output timestamped untuk memastikan API/console bersih.

---

## 5. Referensi Cepat Skrip (`qa-agent-kit/scripts/`)

| Skrip | Kapan Dipakai | Contoh Penggunaan |
|---|---|---|
| `qa-snapshot.mjs` | Cold-start di awal sesi untuk orientasi workspace (<= 1.5 KB) | `node qa-agent-kit/scripts/qa-snapshot.mjs` |
| `parse-playwright-json.mjs` | Membaca hasil `@playwright/test --reporter=json` tanpa memuat JSON mentah | `node qa-agent-kit/scripts/parse-playwright-json.mjs --file <path-to-results.json>` |
| `run-qa-checks.mjs` | Menjalankan beberapa static check/dry-run dalam 1 perintah | `node qa-agent-kit/scripts/run-qa-checks.mjs --fail-fast "<cmd1>" "<cmd2>"` |
| `capture-flow.mjs` | Live DOM discovery, flow capture, dan `probe` selector | `node qa-agent-kit/scripts/capture-flow.mjs --discover --url <url>` |
| `sync-wrappers.mjs` | Sinkronisasi wrapper ke `.agents/` dan cek parity SHA-256 | `node qa-agent-kit/scripts/sync-wrappers.mjs --check` |

---

## 6. Guardrail Penting & Yang Dilarang

1. **Zero-Production-Touch:** Dilarang mengedit kode aplikasi produksi atau folder bersama tim yang dikecualikan di `adapter/project-profile.md`.
2. **Forbidden Fixes:** Dilarang mengakali test agar hijau dengan fixed sleep / forced interaction (lihat adapter framework), melemahkan assertion, menelan error (`catch(() => {})`), atau menyembunyikan retry.
3. **Token Hygiene:** Jangan pernah membaca mentah file JSON report besar, HTML report, atau screenshot `.png` — selalu gunakan parser teks.
4. **Bug PRD Gate:** Jangan langsung menyimpulkan bug aplikasi. Harus terbukti: *(1) bukan gap lokal/mock*, *(2) ada bukti `file:line` kode produksi*, dan *(3) aturan bisnisnya terkonfirmasi* (jika ragu, tandai **`TBC`**).
5. **5 Canonical Status Labels:** Laporan akhir wajib memakai salah satu status: `Clean Pass`, `Pass with Findings`, `Fail`, `Blocked`, atau `Unavailable` (`Needs Human` adalah trigger eskalasi di `02-qa-release-check.md` §5, dijelaskan dalam bahasa awam terlebih dahulu).

---

## 7. Contoh Prompt Siap Pakai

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
  - `@smoke` (`P0`): setiap PR / commit (`TARGET_ENV=ci` atau `local`), `<= 5` menit (blocking merge gate).
  - `@critical` (`P1`): post-deploy ke staging (`TARGET_ENV=staging`), `<= 20` menit (blocking promotion gate).
  - `@regression` (`P2–P3`): nightly / release candidate (sharded, blocking RC).
- **Parallel-First & 3-Pattern Data Isolation (`core/06` §4):**
  - *Shared Seed (Read-Only)* untuk read/list/search/report.
  - *Unique Dynamic Data* (`<prefix>-<TEST_RUN_ID>-<worker>-<rand>`) untuk create.
  - *Self-Provisioned* (setup via API -> mutate -> delete di teardown) untuk edit/delete/state transition.
- **Human Gate untuk `@quarantine` & `@serial`:** Penambahan/penghapusan `@quarantine` (`issue:<id>`, `expires:<YYYY-MM-DD>`, maks 14 hari) maupun opt-in `@serial` wajib disetujui Human Gate (`core/00` §2, §6 C3/C6).
