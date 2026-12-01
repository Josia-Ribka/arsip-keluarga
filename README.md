# Arsip Keluarga

Aplikasi web (PWA) untuk menyimpan dokumen keluarga: KTP, Kartu Keluarga, SIM, paspor, STNK, BPJS, akta, ijazah, sertifikat, dan lainnya. Semua file dikunci dengan kata sandi lalu disimpan di **Google Drive pribadi Anda**. Bu Arsi, pustakawan keluarga, mengambilkan dokumen yang diminta dan mengingatkan sebelum masa berlaku habis.

Hanya terdiri dari file statis (`index.html` + ikon), tanpa server dan tanpa biaya.

## Fitur

| Fitur | Keterangan |
|---|---|
| Kunci kata sandi | Data dienkripsi AES-256-GCM di HP sebelum diunggah. Kunci otomatis setelah 1–15 menit tidak dipakai atau saat aplikasi ditinggalkan. Setelah 5 kali salah, ada jeda bertahap. |
| Kode pemulihan | Kode 25 karakter dibuat saat pertama kali. Ini satu-satunya cara membuka arsip bila kata sandi lupa. |
| Google Drive | Folder `Arsip Keluarga` di Drive Anda. Izin `drive.file` berarti aplikasi **hanya** bisa melihat file yang dibuatnya sendiri. |
| Anggota & hubungan | Saya, suami/istri, anak, cucu, ayah/ibu, mertua, kakek/nenek, saudara. Tampil sebagai pohon per generasi. |
| Masa berlaku & pengingat | Tanggal terbit/berlaku, opsi “seumur hidup”, tombol cepat +1/+5/+10 tahun, pengingat 90/60/30/14/7 hari sebelumnya. |
| Bu Arsi | Animasi pustakawan berjalan ke rak, mencari, lalu menyerahkan dokumen. Ketik di kolom “Minta ke Bu Arsi” (mis. *SIM Budi*, *akta Nayla*, *KTP ayah*). Ada mode Normal / Cepat / Mati. |
| Saran Bu Arsi | Mis. “Raka berusia 17 tahun pada 7 Jan 2027, waktunya rekam e-KTP”, “Akta Kelahiran Nayla belum tersimpan”, “KK belum ada”. |
| Serahkan ke Bu Arsi | Pilih banyak foto/PDF sekaligus, dari Google Drive atau dari HP. Bu Arsi membaca isinya, menebak jenis dokumen dan pemiliknya, menggabungkan sisi depan dan belakang, lalu **bertanya bila ragu**: dokumen apa ini, milik siapa (bisa langsung menambah anggota baru), berlaku sampai kapan, atau mau diapakan bila dokumen yang sama sudah ada di rak. Sebelum disimpan, ada ringkasan yang bisa diubah. File asli di Drive bisa dibuang ke Sampah (opsional). |
| Baca otomatis (OCR) | Setelah memotret, NIK/nomor, tanggal terbit, masa berlaku, “seumur hidup”, jenis dokumen, dan pemilik diisikan otomatis. Kolom yang diisi Bu Arsi ditandai kuning untuk dicek. Pembacaan terjadi **di HP**, foto tidak dikirim ke layanan lain. |
| Pemindai | Foto dirapikan seperti hasil scan: tepi dokumen dideteksi, foto miring diluruskan, bayangan dihilangkan. Ada 4 tampilan (Asli, Warna, Dokumen, Hitam putih) dan tombol putar. Titik sudut bisa digeser manual. Foto lama di rak juga bisa dirapikan lewat “Rapikan foto”. |
| Siapkan berkas | Pilih keperluan (paspor, perpanjang SIM, daftar sekolah, BPJS anak, KPR, pajak STNK, melamar kerja) dan untuk siapa. Bu Arsi mencentang dokumen yang sudah ada, menandai yang kurang, lalu menggabungkannya menjadi satu PDF dengan halaman sampul dan watermark. |
| Pajak STNK tahunan | STNK punya dua pengingat: masa berlaku 5 tahun dan pajak tahunan. Tombol “Pajak tahun ini sudah dibayar” memajukan jatuh tempo ke tahun berikutnya. Ekspor kalender membuat acara berulang setiap tahun. |
| Watermark | Bagikan foto KTP/KK dengan tulisan “Hanya untuk … · tanggal” agar salinannya tidak disalahgunakan. |
| Cetak fotokopi | KTP/SIM/BPJS/NPWP dicetak pada ukuran asli kartu (85,6 mm). |
| Kalender | Tombol Google Calendar per dokumen, dan ekspor `.ics` semua dokumen beserta alarmnya. |
| Bisa dipasang | “Tambahkan ke Layar Utama” di Android/iPhone, terbuka seperti aplikasi biasa dan cepat walau sinyal lemah. |

## Cara memasang (sekali saja, ±15 menit)

### 1. Taruh aplikasinya di internet (gratis)

Pilih salah satu:

- **GitHub Pages**: buat repositori baru (boleh *private* bila punya GitHub Pro, atau *public*, karena file aplikasi tidak berisi data Anda). Unggah semua file di folder ini. Buka *Settings → Pages → Deploy from branch → main*. Alamatnya jadi `https://NAMA.github.io/NAMA-REPO/`.
- **Netlify Drop**: buka https://app.netlify.com/drop lalu seret folder ini.
- **Cloudflare Pages**: hubungkan repositori atau unggah folder.

Aplikasi harus dibuka lewat `https://` agar enkripsi, login Google, dan mode offline berjalan.

### 2. Buat Google OAuth Client ID

1. Buka https://console.cloud.google.com/ dan buat proyek baru, mis. “Arsip Keluarga”.
2. **APIs & Services → Library**: cari **Google Drive API**, klik **Enable**.
3. **OAuth consent screen**: pilih **External**, isi nama aplikasi dan email. Biarkan status **Testing**, lalu di **Test users** tambahkan email Google Anda dan pasangan.
4. **Credentials → Create credentials → OAuth client ID**: tipe **Web application**. Di **Authorized JavaScript origins** isi alamat dari langkah 1 *tanpa* path, mis. `https://nama.github.io`.
5. Salin **Client ID** (berakhiran `.apps.googleusercontent.com`).

Supaya HP lain tidak perlu menempel Client ID lagi, isi di `index.html`:

```js
const DEFAULT_CLIENT_ID = 'xxxxxxxx.apps.googleusercontent.com';
```

### 2b. API key untuk “Serahkan ke Bu Arsi” dari Drive

Karena aplikasi hanya diberi izin ke file yang dibuatnya sendiri, file lama di Drive diserahkan lewat **pemilih file Google** (Google Picker). Pemilih ini butuh API key:

1. Di proyek yang sama, buka **APIs & Services → Library**, cari **Google Picker API**, klik **Enable**.
2. **Credentials → Create credentials → API key**. Klik kunci itu, lalu di *Application restrictions* pilih **Websites** dan isi alamat aplikasi. Di *API restrictions* pilih **Google Picker API**.
3. Tempel di aplikasi (muncul otomatis saat pertama kali menekan “Dari Google Drive”), atau isi di `index.html`:

```js
const DEFAULT_API_KEY = 'AIza...';
```

API key dan Client ID bukan rahasia (keduanya memang terlihat di aplikasi web) dan hanya berlaku di alamat yang Anda daftarkan.

Saat login, Google akan menampilkan “Google belum memverifikasi aplikasi ini”. Itu normal untuk aplikasi pribadi: pilih **Lanjutkan**.

### 3. Mulai

Buka alamat aplikasi, pilih **Google Drive pribadi**, masuk, lalu buat kata sandi. **Catat kode pemulihan di kertas.** Di HP pasangan: buka alamat yang sama, pilih Google Drive, masuk dengan akun Google *yang sama* (pemilik Drive), lalu masukkan kata sandi arsip.

Ingin mencoba dulu? Pilih **Perangkat ini saja** dan centang **Isi dengan keluarga contoh**. Nanti bisa dipindah lewat *Pengaturan → Pindahkan ke Google Drive*.

## Keamanan, singkatnya

- Kata sandi tidak pernah disimpan atau dikirim ke mana pun. Kata sandi diolah PBKDF2-SHA256 (310.000 putaran) menjadi kunci yang membuka *kunci data* acak. Ganti kata sandi tidak perlu mengenkripsi ulang file.
- Di Drive tersimpan `arsip-keluarga.db.json` (daftar anggota & dokumen, terenkripsi) dan file `*.enc` (foto dokumen, terenkripsi). Isinya tidak bisa dibaca di Drive tanpa aplikasi ini. Enkripsi file bisa dimatikan di Pengaturan bila ingin file terlihat biasa di Drive.
- Salinan di HP (untuk dibuka cepat dan offline) juga terenkripsi.
- Tanpa kata sandi **dan** tanpa kode pemulihan, arsip tidak bisa dibuka oleh siapa pun.

## Batasan yang perlu diketahui

- **Pengingat saat aplikasi tertutup**: aplikasi web tidak bisa memunculkan notifikasi saat sedang tidak dibuka. Untuk pengingat yang pasti muncul, gunakan **Pengaturan → Ekspor semua ke kalender (.ics)** atau tombol Google Calendar di setiap dokumen.
- **Satu pemilik Drive**: arsip ada di Drive satu akun. Anggota lain membukanya dengan masuk ke akun itu. Lihat ide “berbagi dengan pasangan” di bawah untuk alternatif.
- Perubahan dari dua HP pada saat bersamaan: yang terakhir tersimpan yang dipakai.

### Tentang baca otomatis dan pemindai

- Mesin baca (Tesseract, bahasa Indonesia) diunduh sekali sekitar 5 MB saat pertama dipakai, lalu tersimpan di HP.
- Hasil terbaik: foto terang, tegak lurus, dokumen memenuhi sebagian besar layar, di atas alas yang warnanya kontras (mis. kartu putih di meja kayu gelap).
- Bu Arsi bisa keliru membaca angka (mis. 0 dan O). Karena itu kolom yang diisinya ditandai kuning dan semua hasil bisa diubah sebelum disimpan.
- PDF digital (mis. NPWP/BPJS unduhan) dibaca langsung dari teksnya, jadi lebih akurat daripada foto.

## Ide pengembangan berikutnya

Sudah dibuat: baca otomatis (OCR), paket “Saya mau mengurus…”, pajak STNK tahunan, serahkan banyak file ke Bu Arsi, dan pemindai.

1. **Buka dengan sidik jari / Face ID** (WebAuthn passkey) sebagai pengganti mengetik kata sandi.
2. **Mode darurat**: golongan darah, alergi, obat rutin, dan kontak darurat per anggota.
3. **Dompet hilang**: daftar isi dompet plus langkah mengurus penggantinya.
4. **Riwayat versi**: SIM lama dan baru tersimpan berurutan, bukan menimpa.
5. **Berbagi ke pasangan dengan akun sendiri**: kunci data dibungkus juga dengan kata sandi milik pasangan.
6. **Tautan sementara**: kirim satu dokumen ke petugas lewat tautan yang kedaluwarsa dalam 24 jam.
7. **Linimasa keluarga**: akta lahir, ijazah, buku nikah ditampilkan sebagai cerita perjalanan keluarga.
