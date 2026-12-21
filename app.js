/* MiniStudio — frontend (tahap 1: masuk + album) */
(function () {
  'use strict';

  const VERSI = '1.0.0';
  const KUNCI = { kode: 'ms_kode', url: 'ms_url', album: 'ms_album_cache', folder: 'ms_folder_url' };

  const $ = (id) => document.getElementById(id);
  const el = {
    layarMasuk: $('layarMasuk'), layarAlbum: $('layarAlbum'),
    formMasuk: $('formMasuk'), grupUrl: $('grupUrl'), inputUrl: $('inputUrl'), inputKode: $('inputKode'),
    tombolMasuk: $('tombolMasuk'), pesanMasuk: $('pesanMasuk'),
    daftar: $('daftarAlbum'), kosong: $('kosong'), tidakKetemu: $('tidakKetemu'), inputCari: $('inputCari'),
    tombolTambah: $('tombolTambah'), tombolMuatUlang: $('tombolMuatUlang'), tombolMenuApp: $('tombolMenuApp'),
    lembar: $('lembar'), lembarJudul: $('lembarJudul'), lembarIsi: $('lembarIsi'),
    dialog: $('dialog'), formDialog: $('formDialog'), dialogJudul: $('dialogJudul'), dialogTeks: $('dialogTeks'),
    dialogInput: $('dialogInput'), dialogError: $('dialogError'), dialogBatal: $('dialogBatal'), dialogOk: $('dialogOk'),
    toast: $('toast'), memuat: $('memuat')
  };

  let albums = [];

  /* ---------------- API ---------------- */

  function apiUrl() {
    const dariConfig = (window.MINISTUDIO_CONFIG && window.MINISTUDIO_CONFIG.API_URL || '').trim();
    return dariConfig || localStorage.getItem(KUNCI.url) || '';
  }

  let jumlahMemuat = 0;
  function tandaMemuat(naik) {
    jumlahMemuat = Math.max(0, jumlahMemuat + (naik ? 1 : -1));
    el.memuat.hidden = jumlahMemuat === 0;
  }

  async function api(aksi, data, kodeKhusus) {
    const url = apiUrl();
    if (!url) throw new Error('URL server belum diisi.');
    const body = Object.assign({ aksi: aksi, kode: kodeKhusus || localStorage.getItem(KUNCI.kode) || '' }, data || {});
    tandaMemuat(true);
    try {
      let res;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // tanpa preflight CORS
          body: JSON.stringify(body),
          redirect: 'follow'
        });
      } catch (e) {
        throw new Error('Tidak bisa terhubung. Periksa internet Anda.');
      }
      let hasil;
      try {
        hasil = await res.json();
      } catch (e) {
        throw new Error('Jawaban server tidak terbaca. Pastikan Web App di-deploy dengan akses "Anyone".');
      }
      if (!hasil.ok) {
        if (hasil.error === 'KODE_SALAH') {
          const err = new Error('Kode akses salah.');
          err.kodeSalah = true;
          throw err;
        }
        throw new Error(hasil.error || 'Terjadi kesalahan.');
      }
      return hasil.data;
    } finally {
      tandaMemuat(false);
    }
  }

  /* ---------------- Masuk ---------------- */

  function tampilkanMasuk(pesan) {
    el.layarAlbum.hidden = true;
    el.layarMasuk.hidden = false;
    const butuhUrl = !(window.MINISTUDIO_CONFIG && window.MINISTUDIO_CONFIG.API_URL);
    el.grupUrl.hidden = !butuhUrl;
    el.inputUrl.required = butuhUrl;
    el.inputUrl.value = localStorage.getItem(KUNCI.url) || '';
    el.inputKode.value = '';
    el.pesanMasuk.textContent = pesan || '';
    setTimeout(() => (butuhUrl && !el.inputUrl.value ? el.inputUrl : el.inputKode).focus(), 50);
  }

  el.formMasuk.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    el.pesanMasuk.textContent = '';
    if (!el.grupUrl.hidden) {
      const u = el.inputUrl.value.trim();
      if (!/^https:\/\/script\.google(usercontent)?\.com\/.+/.test(u)) {
        el.pesanMasuk.textContent = 'URL harus alamat Web App Apps Script (https://script.google.com/...).';
        return;
      }
      localStorage.setItem(KUNCI.url, u);
    }
    const kode = el.inputKode.value.trim();
    if (!kode) return;
    el.tombolMasuk.disabled = true;
    el.tombolMasuk.textContent = 'Memeriksa…';
    try {
      const info = await api('ping', null, kode);
      localStorage.setItem(KUNCI.kode, kode);
      if (info && info.folderUrl) localStorage.setItem(KUNCI.folder, info.folderUrl);
      tampilkanAlbum();
    } catch (e) {
      el.pesanMasuk.textContent = e.message;
    } finally {
      el.tombolMasuk.disabled = false;
      el.tombolMasuk.textContent = 'Masuk';
    }
  });

  function keluar() {
    localStorage.removeItem(KUNCI.kode);
    localStorage.removeItem(KUNCI.album);
    albums = [];
    tampilkanMasuk();
  }

  /* ---------------- Album ---------------- */

  function tampilkanAlbum() {
    el.layarMasuk.hidden = true;
    el.layarAlbum.hidden = false;
    const cache = bacaCache();
    if (cache) {
      albums = cache;
      gambarAlbum();
    } else {
      gambarKerangka();
    }
    muatAlbum();
  }

  function bacaCache() {
    try { return JSON.parse(localStorage.getItem(KUNCI.album) || 'null'); } catch (e) { return null; }
  }
  function simpanCache() {
    localStorage.setItem(KUNCI.album, JSON.stringify(albums));
  }

  async function muatAlbum() {
    try {
      albums = await api('daftarAlbum');
      simpanCache();
      gambarAlbum();
    } catch (e) {
      tanganiError(e);
      if (!albums.length) gambarAlbum();
    }
  }

  function gambarKerangka() {
    el.kosong.hidden = el.tidakKetemu.hidden = true;
    el.daftar.innerHTML = '';
    for (let i = 0; i < 4; i++) {
      const d = document.createElement('div');
      d.className = 'album kerangka';
      d.innerHTML = '<div class="album-sampul"></div><div class="album-info"><div class="album-nama">.</div><div class="album-jumlah">.</div></div>';
      el.daftar.appendChild(d);
    }
  }

  const SVG_ALBUM = '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/></svg>';
  const SVG_TITIK = '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg>';

  function gambarAlbum() {
    const q = el.inputCari.value.trim().toLowerCase();
    const tampil = q ? albums.filter((a) => a.nama.toLowerCase().includes(q)) : albums;
    el.daftar.innerHTML = '';
    el.kosong.hidden = albums.length > 0;
    el.tidakKetemu.hidden = !(albums.length > 0 && tampil.length === 0);

    tampil.forEach((a) => {
      const kartu = document.createElement('div');
      kartu.className = 'album';
      kartu.dataset.id = a.id;

      const sampul = document.createElement('div');
      sampul.className = 'album-sampul';
      if (a.sampul) {
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.src = a.sampul;
        img.addEventListener('error', () => { sampul.innerHTML = SVG_ALBUM; });
        sampul.appendChild(img);
      } else {
        sampul.innerHTML = SVG_ALBUM;
      }

      const info = document.createElement('div');
      info.className = 'album-info';
      const nama = document.createElement('div');
      nama.className = 'album-nama';
      nama.textContent = a.nama;
      const jml = document.createElement('div');
      jml.className = 'album-jumlah';
      jml.textContent = a.jumlah + ' item';
      info.append(nama, jml);

      const menu = document.createElement('button');
      menu.className = 'ikon';
      menu.setAttribute('aria-label', 'Menu album ' + a.nama);
      menu.innerHTML = SVG_TITIK;
      menu.addEventListener('click', (ev) => { ev.stopPropagation(); menuAlbum(a); });

      kartu.append(sampul, info, menu);
      kartu.addEventListener('click', () => bukaAlbum(a));
      tekanLama(kartu, () => menuAlbum(a));
      el.daftar.appendChild(kartu);
    });
  }

  function bukaAlbum(a) {
    // Tahap 2 akan membuka isi album di sini.
    toast('Isi album "' + a.nama + '" hadir di tahap 2.');
  }

  function menuAlbum(a) {
    bukaLembar(a.nama, [
      { teks: 'Ganti nama', aksi: () => gantiNama(a) },
      { teks: 'Buka folder di Drive', aksi: () => window.open('https://drive.google.com/drive/folders/' + encodeURIComponent(a.folderId), '_blank', 'noopener') },
      { teks: 'Hapus album', bahaya: true, aksi: () => hapus(a) }
    ]);
  }

  async function tambah() {
    const nama = await minta({ judul: 'Album baru', input: '', placeholder: 'Nama album', ok: 'Buat' }, async (n) => {
      const baru = await api('tambahAlbum', { nama: n });
      albums.unshift(baru);
      simpanCache();
      gambarAlbum();
    });
    if (nama) toast('Album "' + nama + '" dibuat.');
  }

  async function gantiNama(a) {
    const nama = await minta({ judul: 'Ganti nama album', input: a.nama, placeholder: 'Nama album', ok: 'Simpan' }, async (n) => {
      if (n === a.nama) return;
      const hasil = await api('gantiNamaAlbum', { id: a.id, nama: n });
      a.nama = hasil.nama;
      simpanCache();
      gambarAlbum();
    });
    if (nama) toast('Nama album diganti.');
  }

  async function hapus(a) {
    const ya = await minta({
      judul: 'Hapus album?',
      teks: '"' + a.nama + '"' + (a.jumlah ? ' beserta ' + a.jumlah + ' item di dalamnya' : '') +
        ' akan dipindah ke Trash Google Drive. Masih bisa dikembalikan dari Trash dalam 30 hari.',
      ok: 'Hapus',
      bahaya: true
    }, async () => {
      await api('hapusAlbum', { id: a.id });
      albums = albums.filter((x) => x.id !== a.id);
      simpanCache();
      gambarAlbum();
    });
    if (ya) toast('Album dipindah ke Trash.');
  }

  /* ---------------- Menu aplikasi ---------------- */

  function menuAplikasi() {
    const item = [];
    const folderUrl = localStorage.getItem(KUNCI.folder);
    if (folderUrl) item.push({ teks: 'Buka folder MiniStudio di Drive', aksi: () => window.open(folderUrl, '_blank', 'noopener') });
    item.push({ teks: 'Keluar (minta kode lagi)', bahaya: true, aksi: keluar });
    bukaLembar('MiniStudio versi ' + VERSI, item);
  }

  /* ---------------- Lembar bawah ---------------- */

  function bukaLembar(judul, item) {
    el.lembarJudul.textContent = judul;
    el.lembarIsi.innerHTML = '';
    item.forEach((it) => {
      const b = document.createElement('button');
      b.className = 'lembar-item' + (it.bahaya ? ' bahaya' : '');
      b.textContent = it.teks;
      b.addEventListener('click', () => { tutupLembar(); it.aksi(); });
      el.lembarIsi.appendChild(b);
    });
    el.lembar.hidden = false;
  }
  function tutupLembar() { el.lembar.hidden = true; }
  el.lembar.addEventListener('click', (ev) => {
    if (ev.target === el.lembar || ev.target.hasAttribute('data-tutup')) tutupLembar();
  });

  /* ---------------- Dialog ---------------- */

  /**
   * Tampilkan dialog. `kerja(nilai)` dijalankan saat OK; jika gagal, pesan error
   * tampil di dialog dan dialog tetap terbuka. Resolve: nilai input / true, atau null jika batal.
   */
  function minta(opsi, kerja) {
    return new Promise((resolve) => {
      const pakaiInput = typeof opsi.input === 'string';
      el.dialogJudul.textContent = opsi.judul;
      el.dialogTeks.textContent = opsi.teks || '';
      el.dialogError.textContent = '';
      el.dialogInput.hidden = !pakaiInput;
      el.dialogInput.value = pakaiInput ? opsi.input : '';
      el.dialogInput.placeholder = opsi.placeholder || '';
      el.dialogOk.textContent = opsi.ok || 'OK';
      el.dialogOk.className = 'tombol ' + (opsi.bahaya ? 'bahaya' : 'utama');
      el.dialog.hidden = false;
      if (pakaiInput) setTimeout(() => { el.dialogInput.focus(); el.dialogInput.select(); }, 50);

      function selesai(nilai) {
        el.dialog.hidden = true;
        el.formDialog.removeEventListener('submit', onOk);
        el.dialogBatal.removeEventListener('click', onBatal);
        el.dialog.removeEventListener('click', onLatar);
        resolve(nilai);
      }
      async function onOk(ev) {
        ev.preventDefault();
        const nilai = pakaiInput ? el.dialogInput.value.trim() : true;
        if (pakaiInput && !nilai) { el.dialogError.textContent = 'Nama tidak boleh kosong.'; return; }
        el.dialogOk.disabled = el.dialogBatal.disabled = true;
        el.dialogError.textContent = '';
        try {
          if (kerja) await kerja(nilai);
          selesai(nilai);
        } catch (e) {
          if (e.kodeSalah) { selesai(null); tanganiError(e); return; }
          el.dialogError.textContent = e.message;
        } finally {
          el.dialogOk.disabled = el.dialogBatal.disabled = false;
        }
      }
      function onBatal() { if (!el.dialogOk.disabled) selesai(null); }
      function onLatar(ev) { if (ev.target === el.dialog) onBatal(); }

      el.formDialog.addEventListener('submit', onOk);
      el.dialogBatal.addEventListener('click', onBatal);
      el.dialog.addEventListener('click', onLatar);
    });
  }

  /* ---------------- Util ---------------- */

  let timerToast;
  function toast(teks, error) {
    el.toast.textContent = teks;
    el.toast.className = 'toast' + (error ? ' error' : '');
    el.toast.hidden = false;
    clearTimeout(timerToast);
    timerToast = setTimeout(() => { el.toast.hidden = true; }, error ? 4500 : 2600);
  }

  function tanganiError(e) {
    if (e.kodeSalah) {
      localStorage.removeItem(KUNCI.kode);
      tampilkanMasuk('Kode akses sudah berubah. Masukkan kode yang baru.');
      return;
    }
    toast(e.message, true);
  }

  function tekanLama(elemen, fn) {
    let t;
    const mulai = () => { t = setTimeout(() => { t = null; if (navigator.vibrate) navigator.vibrate(15); fn(); }, 550); };
    const batal = () => { if (t) clearTimeout(t); };
    elemen.addEventListener('touchstart', mulai, { passive: true });
    elemen.addEventListener('touchend', batal);
    elemen.addEventListener('touchmove', batal, { passive: true });
    elemen.addEventListener('contextmenu', (ev) => { ev.preventDefault(); });
  }

  // Tombol kembali HP menutup lembar/dialog dulu.
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (!el.dialog.hidden) el.dialogBatal.click();
      else if (!el.lembar.hidden) tutupLembar();
    }
  });

  el.tombolTambah.addEventListener('click', tambah);
  el.tombolMuatUlang.addEventListener('click', muatAlbum);
  el.tombolMenuApp.addEventListener('click', menuAplikasi);
  el.inputCari.addEventListener('input', gambarAlbum);

  /* ---------------- Mulai ---------------- */

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  if (apiUrl() && localStorage.getItem(KUNCI.kode)) tampilkanAlbum();
  else tampilkanMasuk();
})();
