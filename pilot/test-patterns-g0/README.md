# Pilot pola uji · Gate 0

Hasil lokal 14 Desember 2026 dengan Node.js 26.12.1. Seluruh 13 uji offline lulus tanpa dependensi tambahan. Implementasi terisolasi dari core dan UI Scout.

| Fixture | Kandidat dengan ekspektasi | Pertanyaan terbuka | Assertion acuan ditemukan | Karakter ringkasan tanpa baris baru |
|---|---:|---:|---:|---:|
| Checkout | 14 | 1 | 14 dari 14 | 1.698 |
| Cuti | 12 | 2 | 13 dari 13 | 1.321 |

Satu kandidat pembatalan memerlukan dua assertion. Tanpa berkas skenario, jumlah yang dirancang, dijalankan, dan lulus semuanya nol. Uji ini memeriksa generator dan auditor. Belum ada aplikasi atau model AI yang diuji. Jumlah karakter belum mengukur token aktual.

## Menjalankan dari direktori ini

```sh
node --test
node run.mjs checkout
node run.mjs leave --json
node run.mjs leave --audit
node run.mjs checkout --audit scenarios.json
```

Empat perintah pertama bisa langsung dijalankan. Perintah terakhir menerima array JSON buatan pengguna. Setiap baris berisi `id`, `specFingerprint` dari keluaran `--json`, `assertions` berupa pasangan nama dan nilai yang benar-benar diperiksa, serta `result` opsional berupa `pass` atau `fail`. Auditor memeriksa deklarasi tersebut. Ia tidak membaca kode tes atau memverifikasi bukti eksekusi. Satu assertion wajib yang hilang membatalkan kredit seluruh kandidat.

## Kontrak untuk ditinjau

- Checkout menerima quantity integer wajib 1–100 dengan stok cukup. UI menunjukkan maksimum 99. Kupon mensyaratkan VIP dan subtotal minimal Rp500.000. Urutan bit mengikuti urutan kondisi. Untuk variasi promo, hanya kelayakan kombinasi 11 pada barang promo yang belum jelas.
- Cuti memakai saldo 5 dan minimum 1 hari. Saldo nol menutup seluruh rentang valid. Alasan wajib hadir. Kebijakan null pada kedua fixture dan transisi Draft ke Approved masih terbuka. Pembatalan mengembalikan saldo dari 3 ke 5 dan pengulangan mempertahankan 5. Tidak ada kode HTTP yang diasumsikan.
- [Kunci acuan](obligations-key.json) ditranskrip oleh AI dari diskusi sebelum generator ditulis. Kunci terpisah dari generator dan masih memerlukan tinjauan manusia agar bisa dipakai sebagai penilaian independen Gate 1. ID sumber dalam fixture adalah label sintetis.
- [Fakta](facts/) mengelompokkan aturan dengan sumber yang sama. Setiap sumber mewarisi operasi, versi, dan aktor dari scope fixture kecuali operasi khusus yang dinyatakan di sumber. Hanya approved-contract yang mengunci ekspektasi. Konflik setara menahan aturan terkait.
- [Katalog v1](patterns/v1/catalog.json) membatasi pilot pada presence, partisi ekuivalensi, batas integer langkah 1, tabel dua kondisi biner, dan transisi eksplisit. Satu maxRef membaca seed langsung. EP dan BVA tetap punya ID terpisah meski nilai sama. Alias di dalam BVA mempertahankan peran yang bertumpuk.

## Membaca laporan

`patternReport` menunjukkan status per kelompok serta konflik dan sinyal metadata. `obligationReport` memisahkan kandidat yang diketahui, desain, eksekusi, hasil lulus, skenario usang, kekurangan, dan pertanyaan. `reference.missing` menunjukkan assertion acuan yang hilang atau salah pada kandidat. `reference.uncovered` menunjukkan assertion yang ditemukan tetapi kandidatnya belum punya desain lengkap. Perbandingan ini khusus fixture dasar. Variasi diuji terpisah dalam [pilot.test.mjs](pilot.test.mjs).

Pada mode audit, kunci acuan masuk langsung ke auditor dan tidak pernah dipakai oleh generator; skenario pengguna bersifat opsional.

```mermaid
flowchart LR
  F["Fakta fixture"] --> G["Generator"]
  P["Katalog v1"] --> G
  G --> R["Laporan pola"]
  G --> C["Kandidat"]
  C --> A["Auditor"]
  S["Skenario opsional"] --> A
  K["Draf kunci acuan"] --> A
  A --> O["Laporan kewajiban"]
```

### Contoh angka audit tanpa berkas skenario (`node run.mjs leave --audit`)

| Hasil audit cuti | Makna |
|---|---|
| `known = 12` dan dua entri `questions` | Ada 12 kandidat dengan ekspektasi. Perlakuan terhadap `null` dan transisi `Draft` ke `Approved` masih terbuka. |
| `reference.total = 13` dan `reference.missing = []` | Generator memuat seluruh 13 assertion dalam draf kunci acuan cuti. |
| `designed = 0`, `executed = 0`, `passed = 0` | Auditor belum menerima berkas skenario atau hasil eksekusi. |

### Contoh efek assertion wajib yang hilang pada kandidat pembatalan cuti

Kandidat pembatalan cuti (`PAT-ST:leave.cancel:status:Approved->Cancelled`) mensyaratkan dua assertion sekaligus: `status` menjadi `"Cancelled"` dan `quota_restored_once` kembali ke `5`. Ambil nilai `id` dan `specFingerprint` terbaru dari `node run.mjs leave --json`, lalu bandingkan dua masukan berikut (tanpa kolom `result` agar `executed` dan `passed` tetap `0`):

Simpan satu contoh setiap kali sebagai `scenarios.json` di direktori pilot. Ganti teks di dalam nilai `specFingerprint` dengan nilai aktual kandidat pembatalan. Jalankan perintah berikut untuk setiap contoh dan bandingkan nilai `obligationReport.designed`.

```sh
node run.mjs leave --audit scenarios.json
```

**1. Hanya memeriksa status (kredit desain ditolak → `designed = 0`):**

```json
[
  {
    "id": "PAT-ST:leave.cancel:status:Approved->Cancelled",
    "specFingerprint": "<salin dari keluaran node run.mjs leave --json>",
    "assertions": {
      "status": "Cancelled"
    }
  }
]
```

**2. Memeriksa status dan pengembalian saldo (`designed = 1`, `executed = 0`, `passed = 0`):**

```json
[
  {
    "id": "PAT-ST:leave.cancel:status:Approved->Cancelled",
    "specFingerprint": "<salin dari keluaran node run.mjs leave --json>",
    "assertions": {
      "status": "Cancelled",
      "quota_restored_once": 5
    }
  }
]
```

Untuk Gate 1, berikan kit dasar dan materi mentah yang identik kepada sesi A dan B di ruang kerja terpisah dengan batas akses masing-masing. Tambahkan generator beserta petunjuk penggunaannya hanya ke sesi B (tanpa `obligations-key.json`, `facts/`, `pilot.test.mjs`, atau README ini), dan siapkan jalur masukan fakta hasil ekstraksi B sendiri. Simpan kedua jawaban terlebih dahulu, lalu nilai dengan rubrik dan kunci acuan secara offline. Jangan menarik kesimpulan tentang plafon token atau konsistensi lintas model dari Gate 0.
