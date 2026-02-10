Aplikasi ini adalah kampanye pemasaran untuk Tea Industries yang memungkinkan pengguna mendapatkan pembayaran (airtime R10) dengan berbagi konten di Instagram. Berikut penjelasan cara kerjanya berdasarkan kode yang diberikan:

### Alur Kerja Utama:
1. **Unggah Selfie**:
   - Pengguna mengunggah foto selfie melalui halaman web (index.html).
   - Frontend menampilkan pratinjau dan memungkinkan reset.

2. **Hasilkan Gambar Kustom**:
   - Server (updated_server-fixed.js) menerima selfie via API `/api/generate-image`.
   - Menggunakan OpenAI (GPT-4o) untuk membuat prompt DALL-E berdasarkan selfie dan gambar kaleng produk acak (lemon.png, peach.png, atau raspi.png).
   - DALL-E 3 menghasilkan gambar baru (misalnya, selfie di pantai dengan kaleng).
   - Gambar disimpan di folder `uploads` dan URL dikembalikan ke frontend.

3. **Unduh dan Posting ke Instagram**:
   - Pengguna mengunduh gambar dan mempostingnya di Instagram dengan hashtag wajib (#TeaIndustries, #RidiculouslyGood, #WalMart) dan tag (@Tea.Industries, @howridiculous).
   - Posting harus publik untuk verifikasi.

4. **Verifikasi Posting**:
   - Pengguna memasukkan URL posting Instagram.
   - Server menggunakan Puppeteer untuk mengakses halaman Instagram dan memeriksa caption (menggunakan meta tag atau elemen h1).
   - Validasi: Pastikan semua hashtag dan tag ada. Jika tidak, tolak.
   - Data disimpan ke Google Sheets untuk tracking (status: Validated, Failed, dll.).

5. **Kirim Pembayaran**:
   - Jika valid, pengguna memasukkan nomor telepon dengan kode negara.
   - Server mengirim airtime R10 via Africa's Talking API ke nomor tersebut.
   - Status pembayaran dicatat di Google Sheets.
   - Jika ada referral (teman yang direferensikan berhasil), referrer juga mendapat bonus R10.

6. **Referral**:
   - Pengguna bisa merujuk teman dengan nomor telepon.
   - Data referral disimpan di sheet "Referrals" di Google Sheets.
   - Ketika teman berhasil (posting valid dan bayar), referrer mendapat airtime bonus.
   - SMS undangan dikirim ke teman via Africa's Talking.

### Teknologi Utama:
- **Frontend**: HTML/CSS/JS (drag-drop upload, preview, form input).
- **Backend**: Node.js/Express dengan middleware (multer untuk upload, cors, dll.).
- **AI**: OpenAI untuk generasi gambar.
- **Scraping**: Puppeteer untuk verifikasi Instagram.
- **Pembayaran/SMS**: Africa's Talking API.
- **Storage**: Google Sheets untuk logging data (responses dan referrals).
- **Keamanan**: Validasi file (hanya gambar, max 10MB), escape HTML, dll.

Aplikasi berjalan di port 3000 (default), dengan endpoint API utama: `/api/generate-image`, `/api/check-post`, `/api/send-airtime`, `/api/submit-referral`. Pastikan environment variables (OPENAI_API_KEY, dll.) dikonfigurasi. Jika ada error, server mencatat ke console dan Google Sheets.