# Tapak RPM Digital PJK (Tingkatan 1 – 5)

Sistem **Rekod Perkembangan Murid (RPM)** & **Borang Transit PBD PJK** digital untuk Panitia Pendidikan Jasmani dan Kesihatan (PJK):

* **Mesra Telefon (Mobile-First)**: Guru hanya pilih kelas, topik (`PJ` / `PK`), dan tekan `TP 1–6` serta Kaedah Pentaksiran (`L / B / P`). Menyokong fungsi **Isi Pukal**.
* **Penjana Tapak Google Sheets Automatik (Cara B)**: Menjana folder Google Drive mengikut Tingkatan (`Tingkatan 1` – `Tingkatan 5`) dan mencipta fail Google Sheet berasingan bagi setiap kelas/guru lengkap dengan 2 tab (`PJ` & `PK`).
* **Import Senarai Murid Automatik**: Muat naik terus fail Excel/CSV eksport **idMe / APDM** atau tarik daripada **Google Sheet Guru Data sekolah**.
* **Panel Admin Ketua Panitia**: Dilindungi kod PIN untuk mengurus kelas, guru, silibus semua tingkatan (termasuk kemas kini silibus buku teks baharu Tingkatan 1), serta pemantauan kemajuan panitia.

## Struktur Projek
* `webapp/` — Aplikasi web React + Vite (sedia untuk GitHub Pages & Netlify).
* `gas-backend/Code.gs` — Skrip backend Google Apps Script untuk automasi Google Drive & Google Sheets.
* `netlify.toml` & `.github/workflows/deploy.yml` — Konfigurasi penerbitan automatik ke Netlify / GitHub Pages.
