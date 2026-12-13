# AniList - Sort Acak

Userscript yang menambahkan opsi **Acak** ke menu **Sort** bawaan AniList untuk halaman pencarian dan penjelajahan Anime/Manga.

## Fitur

- Opsi **Acak** muncul di dropdown Sort yang sama dengan Popularity, Score, Title, dan opsi bawaan lainnya.
- Berlaku untuk halaman Anime dan Manga.
- Filter AniList tetap menjadi dasar hasil; script mengacak pemilihan halaman hasil dan urutan item di halaman tersebut.
- Sort bawaan tetap bekerja seperti biasa. Memilih sort bawaan akan menonaktifkan mode Acak.
- Tidak mengubah pencarian Character, Staff, Studio, atau User.

## Instalasi

1. Pasang ekstensi userscript seperti Tampermonkey atau Violentmonkey di browser.
2. Buka file [acak.user.js](./acak.user.js).
3. Salin seluruh isinya ke userscript baru, lalu simpan.
4. Buka AniList dan masuk ke pencarian/penjelajahan Anime atau Manga.
5. Buka menu **Sort**, lalu pilih **Acak**.

## Cara kerja

AniList tidak menyediakan nilai `RANDOM` pada `MediaSort` GraphQL. Karena itu, script bekerja di sisi browser: request `Page.media` untuk halaman Anime/Manga diproses agar halaman hasil dipilih secara acak tanpa mengubah filter pencarian. Item pada halaman terpilih juga diacak. Nomor halaman logis tetap dipertahankan agar navigasi halaman tetap masuk akal.

## Batasan versi awal

- Dibuat untuk struktur dropdown AniList saat ini yang menggunakan `.filter-group` dan `.el-select-dropdown`.
- Intersepsi request menargetkan GraphQL melalui `fetch`. Jika AniList mengubah struktur UI atau cara mengambil data, script perlu disesuaikan.
- Belum ada klaim kompatibilitas lintas browser/perangkat sebelum pengujian langsung.

## Pengembangan

Repo: https://github.com/wdysln9-ux/acak
