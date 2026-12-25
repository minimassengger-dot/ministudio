/* MiniStudio — frontend (album, foto/video, bagikan, PDF, kirim ke AI) */
(function () {
  'use strict';

  const VERSI = '5.0.0';
  const KUNCI = { kode: 'ms_kode', url: 'ms_url', album: 'ms_album_cache', folder: 'ms_folder_url', kualitas: 'ms_kualitas' };
  const POTONGAN_UNGGAH = 8 * 1024 * 1024;   // kelipatan 256 KB (syarat Drive)
  const BATAS_SEKALI_KIRIM = 8 * 1024 * 1024; // file sekecil ini dikirim dalam satu permintaan
  const UNGGAH_PARALEL = 3;                  // file diunggah bersamaan
  const SISI_FOTO = 2560;                    // sisi terpanjang foto setelah dikompres
  const SISI_THUMB = 240;

  const $ = (id) => document.getElementById(id);
  const el = {
    layarMasuk: $('layarMasuk'), layarAlbum: $('layarAlbum'), layarIsi: $('layarIsi'),
    formMasuk: $('formMasuk'), grupUrl: $('grupUrl'), inputUrl: $('inputUrl'), inputKode: $('inputKode'),
    tombolMasuk: $('tombolMasuk'), pesanMasuk: $('pesanMasuk'),
    daftar: $('daftarAlbum'), kosong: $('kosong'), tidakKetemu: $('tidakKetemu'), inputCari: $('inputCari'),
    tombolTambah: $('tombolTambah'), tombolMuatUlang: $('tombolMuatUlang'), tombolMenuApp: $('tombolMenuApp'),
    atasIsi: $('atasIsi'), atasPilih: $('atasPilih'), judulIsi: $('judulIsi'), jumlahPilih: $('jumlahPilih'),
    daftarIsi: $('daftarIsi'), kosongIsi: $('kosongIsi'), tidakKetemuIsi: $('tidakKetemuIsi'), inputCariIsi: $('inputCariIsi'),
    layarPdf: $('layarPdf'),
    penampil: $('penampil'), penampilIsi: $('penampilIsi'), penampilNama: $('penampilNama'), penampilInfo: $('penampilInfo'),
    panelUnggah: $('panelUnggah'), unggahJudul: $('unggahJudul'), unggahDaftar: $('unggahDaftar'), tombolTutupUnggah: $('tombolTutupUnggah'),
    pilihFoto: $('pilihFoto'), pilihVideo: $('pilihVideo'), pilihGaleri: $('pilihGaleri'),
    lembar: $('lembar'), lembarJudul: $('lembarJudul'), lembarIsi: $('lembarIsi'),
    dialog: $('dialog'), formDialog: $('formDialog'), dialogJudul: $('dialogJudul'), dialogTeks: $('dialogTeks'),
    dialogInput: $('dialogInput'), dialogError: $('dialogError'), dialogBatal: $('dialogBatal'), dialogOk: $('dialogOk'),
    toast: $('toast'), memuat: $('memuat')
  };

  let albums = [];
  let albumAktif = null;      // album yang sedang dibuka
  let isi = [];               // isi album yang sedang dibuka
  let modePilih = false;
  const dipilih = new Set();
  let indexLihat = -1;

  /* ================================ API ================================ */

  function apiUrl() {
    const dariConfig = (window.MINISTUDIO_CONFIG && window.MINISTUDIO_CONFIG.API_URL || '').trim();
    return dariConfig || localStorage.getItem(KUNCI.url) || '';
  }

  let jumlahMemuat = 0;
  function tandaMemuat(naik) {
    jumlahMemuat = Math.max(0, jumlahMemuat + (naik ? 1 : -1));
    el.memuat.hidden = jumlahMemuat === 0;
  }

  async function api(aksi, data, opsi) {
    opsi = opsi || {};
    const url = apiUrl();
    if (!url) throw new Error('URL server belum diisi.');
    const body = Object.assign({ aksi: aksi, kode: opsi.kode || localStorage.getItem(KUNCI.kode) || '' }, data || {});
    if (!opsi.diam) tandaMemuat(true);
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
      if (!opsi.diam) tandaMemuat(false);
    }
  }

  /* ================================ Masuk ================================ */

  function tampilkanMasuk(pesan) {
    el.layarAlbum.hidden = true;
    el.layarIsi.hidden = true;
    el.penampil.hidden = true;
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
      const info = await api('ping', null, { kode: kode });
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

  /* ============================ Daftar album ============================ */

  function tampilkanAlbum() {
    el.layarMasuk.hidden = true;
    el.layarIsi.hidden = true;
    el.penampil.hidden = true;
    el.layarAlbum.hidden = false;
    albumAktif = null;
    keluarModePilih();
    const cache = bacaCache();
    if (cache && !albums.length) albums = cache;
    if (albums.length) gambarAlbum(); else gambarKerangka(el.daftar, 'album', 4);
    muatAlbum();
  }

  function bacaCache() {
    try { return JSON.parse(localStorage.getItem(KUNCI.album) || 'null'); } catch (e) { return null; }
  }
  function simpanCache() {
    try { localStorage.setItem(KUNCI.album, JSON.stringify(albums)); } catch (e) { /* penuh: abaikan */ }
  }

  async function muatAlbum() {
    try {
      albums = await api('daftarAlbum');
      simpanCache();
      if (!el.layarAlbum.hidden) gambarAlbum();
    } catch (e) {
      tanganiError(e);
      if (!albums.length && !el.layarAlbum.hidden) gambarAlbum();
    }
  }

  function gambarKerangka(wadah, jenis, n) {
    if (wadah === el.daftar) el.kosong.hidden = el.tidakKetemu.hidden = true;
    else el.kosongIsi.hidden = el.tidakKetemuIsi.hidden = true;
    wadah.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const d = document.createElement('div');
      if (jenis === 'album') {
        d.className = 'album kerangka';
        d.innerHTML = '<div class="album-sampul"></div><div class="album-info"><div class="album-nama">.</div><div class="album-jumlah">.</div></div>';
      } else {
        d.className = 'isi kerangka';
      }
      wadah.appendChild(d);
    }
  }

  const SVG_ALBUM = '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/></svg>';
  const SVG_VIDEO = '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/></svg>';
  const SVG_FILE = '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>';
  const SVG_PUTAR = '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>';
  const SVG_CENTANG = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>';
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

  function menuAlbum(a) {
    bukaLembar(a.nama, [
      { teks: 'Ganti nama', aksi: () => gantiNama(a) },
      { teks: 'Buka folder di Drive', aksi: () => window.open('https://drive.google.com/drive/folders/' + encodeURIComponent(a.folderId), '_blank', 'noopener') },
      { teks: 'Hapus album', bahaya: true, aksi: () => hapusAlbum(a) }
    ]);
  }

  async function tambahAlbum() {
    let baru = null;
    await minta({ judul: 'Album baru', input: '', placeholder: 'Nama album', ok: 'Buat' }, async (n) => {
      baru = await api('tambahAlbum', { nama: n });
      albums.unshift(baru);
      simpanCache();
      if (!el.layarAlbum.hidden) gambarAlbum();
    });
    if (baru) toast('Album "' + baru.nama + '" dibuat.');
    return baru;
  }

  async function gantiNama(a) {
    const nama = await minta({ judul: 'Ganti nama album', input: a.nama, placeholder: 'Nama album', ok: 'Simpan' }, async (n) => {
      if (n === a.nama) return;
      const hasil = await api('gantiNamaAlbum', { id: a.id, nama: n });
      a.nama = hasil.nama;
      simpanCache();
      gambarAlbum();
      if (albumAktif && albumAktif.id === a.id) el.judulIsi.textContent = a.nama;
    });
    if (nama) toast('Nama album diganti.');
  }

  async function hapusAlbum(a) {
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
    if (ya) {
      toast('Album dipindah ke Trash.');
      if (albumAktif && albumAktif.id === a.id) history.back();
    }
  }

  /* ============================== Isi album ============================== */

  function bukaAlbum(a) {
    history.pushState({ layar: 'isi', albumId: a.id }, '');
    tampilkanIsi(a);
  }

  function tampilkanIsi(a) {
    const ganti = !albumAktif || albumAktif.id !== a.id;
    albumAktif = a;
    el.layarAlbum.hidden = true;
    el.penampil.hidden = true;
    el.layarIsi.hidden = false;
    el.judulIsi.textContent = a.nama;
    if (ganti) {
      isi = [];
      el.inputCariIsi.value = '';
      keluarModePilih();
      window.scrollTo(0, 0);
      gambarKerangka(el.daftarIsi, 'isi', Math.min(a.jumlah || 6, 12));
      muatIsi();
    } else {
      gambarIsi();
    }
  }

  async function muatIsi() {
    const a = albumAktif;
    if (!a) return;
    try {
      const data = await api('daftarIsi', { albumId: a.id });
      if (albumAktif !== a) return;
      isi = itemTertunda(a.id).concat(data);
      a.jumlah = data.length;
      simpanCache();
      gambarIsi();
    } catch (e) {
      tanganiError(e);
      if (albumAktif === a) gambarIsi();
    }
  }

  function isiTampil() {
    const q = el.inputCariIsi.value.trim().toLowerCase();
    return q ? isi.filter((i) => i.nama.toLowerCase().includes(q)) : isi;
  }

  function gambarIsi() {
    const tampil = isiTampil();
    el.daftarIsi.innerHTML = '';
    el.kosongIsi.hidden = isi.length > 0;
    el.tidakKetemuIsi.hidden = !(isi.length > 0 && tampil.length === 0);
    el.layarIsi.classList.toggle('mode-pilih', modePilih);

    tampil.forEach((item) => {
      const kotak = document.createElement('div');
      kotak.className = 'isi' + (dipilih.has(item.id) ? ' dipilih' : '');
      kotak.dataset.id = item.id;
      if (item.thumb) {
        const img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.src = item.thumb;
        kotak.appendChild(img);
      } else {
        kotak.innerHTML = item.jenis === 'video' ? SVG_VIDEO : item.jenis === 'foto' ? SVG_ALBUM : SVG_FILE;
        const nm = document.createElement('div');
        nm.className = 'nama-file';
        nm.textContent = item.nama;
        kotak.appendChild(nm);
      }
      if (item.jenis === 'video') {
        const l = document.createElement('div');
        l.className = 'lencana';
        l.innerHTML = SVG_PUTAR + '<span>Video</span>';
        kotak.appendChild(l);
      } else if (item.jenis === 'pdf') {
        const l = document.createElement('div');
        l.className = 'lencana pdf';
        l.textContent = 'PDF';
        kotak.appendChild(l);
      }
      const c = document.createElement('div');
      c.className = 'centang';
      c.innerHTML = SVG_CENTANG;
      kotak.appendChild(c);
      if (item.pending) {
        kotak.classList.add('pending');
        kotak.appendChild(lapisanUnggah(item));
      }

      kotak.addEventListener('click', () => {
        if (item.pending) { if (!modePilih) tanganiItemTertunda(item); return; }
        if (modePilih) togglePilih(item.id);
        else bukaPenampil(item.id);
      });
      tekanLama(kotak, () => {
        if (item.pending) return;
        if (!modePilih) masukModePilih();
        togglePilih(item.id, true);
      });
      el.daftarIsi.appendChild(kotak);
    });
  }

  function menuIsiAlbum() {
    if (!albumAktif) return;
    const a = albumAktif;
    bukaLembar(a.nama, [
      { teks: 'Pilih beberapa item', aksi: () => { if (isi.length) masukModePilih(); } },
      { teks: 'Buat PDF dari foto…', aksi: () => {
        if (!isi.some((i) => i.jenis === 'foto' && !i.pending)) return toast('Belum ada foto di album ini.');
        masukModePilih();
        toast('Pilih foto, lalu tekan ikon PDF di atas.');
      } },
      { teks: 'Ganti nama album', aksi: () => gantiNama(a) },
      { teks: 'Buka folder di Drive', aksi: () => window.open('https://drive.google.com/drive/folders/' + encodeURIComponent(a.folderId), '_blank', 'noopener') },
      { teks: 'Hapus album', bahaya: true, aksi: () => hapusAlbum(a) }
    ]);
  }

  /* ----- mode pilih ----- */

  function masukModePilih() {
    modePilih = true;
    dipilih.clear();
    el.atasIsi.hidden = true;
    el.atasPilih.hidden = false;
    perbaruiPilih();
  }
  function keluarModePilih() {
    modePilih = false;
    dipilih.clear();
    el.atasIsi.hidden = false;
    el.atasPilih.hidden = true;
    el.layarIsi.classList.remove('mode-pilih');
    $$('.isi.dipilih').forEach((k) => k.classList.remove('dipilih'));
  }
  function togglePilih(id, paksaPilih) {
    if (dipilih.has(id) && !paksaPilih) dipilih.delete(id); else dipilih.add(id);
    perbaruiPilih();
    if (dipilih.has(id)) siapkanDiam([isi.find((i) => i.id === id)]);
  }
  function perbaruiPilih() {
    el.jumlahPilih.textContent = dipilih.size + ' dipilih';
    el.layarIsi.classList.toggle('mode-pilih', modePilih);
    $$('#daftarIsi .isi').forEach((k) => k.classList.toggle('dipilih', dipilih.has(k.dataset.id)));
  }
  function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  $('tombolBatalPilih').addEventListener('click', keluarModePilih);
  $('tombolPilihSemua').addEventListener('click', () => {
    const tampil = isiTampil();
    const bisa = tampil.filter((i) => !i.pending);
    if (dipilih.size === bisa.length) dipilih.clear(); else bisa.forEach((i) => dipilih.add(i.id));
    perbaruiPilih();
  });
  $('tombolHapusPilih').addEventListener('click', () => {
    if (!dipilih.size) return toast('Pilih item dulu.');
    hapusItem(Array.from(dipilih));
  });
  $('tombolPindahPilih').addEventListener('click', () => {
    if (!dipilih.size) return toast('Pilih item dulu.');
    pindahAtauSalin(Array.from(dipilih));
  });

  /* ----- hapus / pindah / salin ----- */

  async function hapusItem(ids) {
    const satu = ids.length === 1 ? isi.find((i) => i.id === ids[0]) : null;
    const ya = await minta({
      judul: ids.length === 1 ? 'Hapus item ini?' : 'Hapus ' + ids.length + ' item?',
      teks: (satu ? '"' + satu.nama + '" a' : 'A') + 'kan dipindah ke Trash Google Drive. Masih bisa dikembalikan dari Trash dalam 30 hari.',
      ok: 'Hapus',
      bahaya: true
    }, async () => {
      await api('hapusIsi', { ids: ids });
    });
    if (!ya) return;
    buangDariIsi(ids, true);
    toast(ids.length === 1 ? 'Item dipindah ke Trash.' : ids.length + ' item dipindah ke Trash.');
  }

  function buangDariIsi(ids, hapusSimpanan) {
    const s = new Set(ids);
    if (hapusSimpanan) hapusDisk(ids);
    isi = isi.filter((i) => !s.has(i.id));
    if (albumAktif) {
      albumAktif.jumlah = isi.length;
      albumAktif.sampul = (isi.find((i) => i.thumb) || {}).thumb || '';
      simpanCache();
    }
    keluarModePilih();
    if (!el.penampil.hidden) {
      if (!isi.length) { history.back(); }
      else { indexLihat = Math.min(indexLihat, isi.length - 1); tampilkanItem(); }
    }
    gambarIsi();
  }

  function pindahAtauSalin(ids) {
    const lain = albums.filter((a) => !albumAktif || a.id !== albumAktif.id);
    const label = ids.length === 1 ? 'item ini' : ids.length + ' item';
    bukaLembar('Pindah atau salin ' + label, [
      { teks: 'Pindahkan ke album lain', aksi: () => pilihTujuan('pindah', ids, lain) },
      { teks: 'Salin ke album lain', aksi: () => pilihTujuan('salin', ids, lain) }
    ]);
  }

  function pilihTujuan(mode, ids, lain) {
    const item = lain.map((a) => ({ teks: a.nama, aksi: () => jalankanPindahSalin(mode, ids, a) }));
    item.push({
      teks: '+ Album baru…',
      aksi: async () => {
        const baru = await tambahAlbum();
        if (baru) jalankanPindahSalin(mode, ids, baru);
      }
    });
    bukaLembar((mode === 'pindah' ? 'Pindahkan' : 'Salin') + ' ke album', item);
  }

  async function jalankanPindahSalin(mode, ids, tujuan) {
    toast(mode === 'pindah' ? 'Memindahkan…' : 'Menyalin…');
    try {
      if (mode === 'pindah') {
        await api('pindahIsi', { ids: ids, keAlbumId: tujuan.id });
        const pindahan = isi.filter((i) => ids.includes(i.id));
        tujuan.jumlah = (tujuan.jumlah || 0) + pindahan.length;
        const t = pindahan.find((i) => i.thumb);
        if (t) tujuan.sampul = t.thumb;
        buangDariIsi(ids);
        toast(ids.length + ' item dipindah ke "' + tujuan.nama + '".');
      } else {
        const hasil = await api('salinIsi', { ids: ids, keAlbumId: tujuan.id });
        tujuan.jumlah = (tujuan.jumlah || 0) + hasil.items.length;
        const t = hasil.items.find((i) => i.thumb);
        if (t) tujuan.sampul = t.thumb;
        simpanCache();
        keluarModePilih();
        gambarIsi();
        toast(ids.length + ' item disalin ke "' + tujuan.nama + '".');
      }
    } catch (e) {
      tanganiError(e);
    }
  }

  /* ============================== Penampil ============================== */

  const cacheFile = new Map(); // id -> { blob, url }
  const BATAS_CACHE = 12;
  let tokenLihat = 0;

  function bukaPenampil(id) {
    indexLihat = isi.findIndex((i) => i.id === id);
    if (indexLihat < 0) return;
    history.pushState({ layar: 'lihat', albumId: albumAktif.id }, '');
    el.penampil.hidden = false;
    tampilkanItem();
  }

  function tutupPenampilTampilan() {
    tokenLihat++;
    const v = el.penampilIsi.querySelector('video');
    if (v) v.pause();
    el.penampilIsi.innerHTML = '';
    el.penampil.hidden = true;
  }

  async function tampilkanItem() {
    const item = isi[indexLihat];
    if (!item) return;
    const token = ++tokenLihat;
    el.penampilNama.textContent = item.nama;
    el.penampilInfo.textContent = [formatTanggal(item.dibuat), formatUkuran(item.ukuran)].filter(Boolean).join(' · ');
    tampilkanCatatan(item);
    $('tombolSebelum').hidden = indexLihat <= 0;
    $('tombolSesudah').hidden = indexLihat >= isi.length - 1;

    const v = el.penampilIsi.querySelector('video');
    if (v) v.pause();
    el.penampilIsi.innerHTML = '';

    if (item.jenis === 'pdf') return tampilkanPdf(item, token);
    if (item.jenis !== 'foto' && item.jenis !== 'video') {
      const box = document.createElement('div');
      box.className = 'muat-file';
      box.innerHTML = SVG_FILE;
      const p = document.createElement('p');
      p.textContent = 'File ini belum bisa ditampilkan di sini. Tekan Simpan untuk mengunduh.';
      box.appendChild(p);
      el.penampilIsi.appendChild(box);
      return;
    }

    // Tampilkan thumbnail dulu selagi file asli diambil.
    const muat = document.createElement('div');
    muat.className = 'muat-file';
    if (item.thumb && item.jenis === 'foto') {
      const t = document.createElement('img');
      t.src = item.thumb;
      t.style.filter = 'blur(2px)';
      t.style.width = '100%';
      el.penampilIsi.appendChild(t);
    } else {
      muat.innerHTML = '<p>Membuka ' + (item.jenis === 'video' ? 'video' : 'foto') + '…</p><div class="bar"><span></span></div>';
      el.penampilIsi.appendChild(muat);
    }

    try {
      const f = await ambilFile(item, (p) => {
        const bar = muat.querySelector('.bar span');
        if (bar) bar.style.width = Math.round(p * 100) + '%';
      });
      if (token !== tokenLihat) return;
      siapkanDiam([isi[indexLihat + 1], isi[indexLihat - 1]], 10 * 1024 * 1024);
      el.penampilIsi.innerHTML = '';
      if (item.jenis === 'video') {
        const vid = document.createElement('video');
        vid.src = f.url;
        vid.controls = true;
        vid.playsInline = true;
        vid.autoplay = true;
        el.penampilIsi.appendChild(vid);
      } else {
        const img = document.createElement('img');
        img.src = f.url;
        img.alt = item.nama;
        el.penampilIsi.appendChild(img);
      }
    } catch (e) {
      if (token !== tokenLihat || e.dibatalkan) return;
      el.penampilIsi.innerHTML = '';
      const box = document.createElement('div');
      box.className = 'muat-file';
      const p = document.createElement('p');
      p.textContent = e.message;
      box.appendChild(p);
      el.penampilIsi.appendChild(box);
      if (e.kodeSalah) tanganiError(e);
    }
  }

  /* ----- Simpanan file: memori → penyimpanan HP (Cache Storage) → Drive ----- */

  const CACHE_DISK = 'ministudio-file-v1';
  const KUNCI_DISK = 'ms_disk_index';
  const BATAS_DISK = 500 * 1024 * 1024;   // simpan maksimal ±500 MB file di HP
  const PARALEL = 3;                        // potongan diunduh bersamaan
  const sedangAmbil = new Map();            // id -> Promise

  function simpanMemori(id, blob) {
    const lama = cacheFile.get(id);
    if (lama) { cacheFile.delete(id); cacheFile.set(id, lama); return lama; }
    const f = { blob: blob, url: URL.createObjectURL(blob) };
    cacheFile.set(id, f);
    while (cacheFile.size > BATAS_CACHE) {
      const kunciLama = cacheFile.keys().next().value;
      URL.revokeObjectURL(cacheFile.get(kunciLama).url);
      cacheFile.delete(kunciLama);
    }
    return f;
  }

  function alamatDisk(id) {
    return location.origin + location.pathname.replace(/[^/]*$/, '') + '__file/' + encodeURIComponent(id);
  }
  function bacaIndeksDisk() {
    try { return JSON.parse(localStorage.getItem(KUNCI_DISK) || '[]'); } catch (e) { return []; }
  }
  async function bacaDisk(id) {
    try {
      if (!('caches' in window)) return null;
      const c = await caches.open(CACHE_DISK);
      const r = await c.match(alamatDisk(id));
      return r ? await r.blob() : null;
    } catch (e) { return null; }
  }
  async function tulisDisk(id, blob) {
    try {
      if (!('caches' in window) || blob.size > 150 * 1024 * 1024) return;
      const c = await caches.open(CACHE_DISK);
      await c.put(alamatDisk(id), new Response(blob, { headers: { 'Content-Type': blob.type || 'application/octet-stream' } }));
      let idx = bacaIndeksDisk().filter((x) => x.id !== id);
      idx.push({ id: id, s: blob.size, t: Date.now() });
      let total = idx.reduce((a, x) => a + x.s, 0);
      while (total > BATAS_DISK && idx.length > 1) {
        const buang = idx.shift();
        total -= buang.s;
        await c.delete(alamatDisk(buang.id));
      }
      localStorage.setItem(KUNCI_DISK, JSON.stringify(idx));
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (e) { /* penyimpanan penuh: abaikan */ }
  }
  async function hapusDisk(ids) {
    try {
      if (!('caches' in window)) return;
      const c = await caches.open(CACHE_DISK);
      for (const id of ids) await c.delete(alamatDisk(id));
      const s = new Set(ids);
      localStorage.setItem(KUNCI_DISK, JSON.stringify(bacaIndeksDisk().filter((x) => !s.has(x.id))));
    } catch (e) { /* abaikan */ }
  }

  /** Ambil file utuh. Urutan: memori, penyimpanan HP, lalu Drive (potongan diunduh paralel). */
  function ambilFile(item, onProgres) {
    const ada = cacheFile.get(item.id);
    if (ada) return Promise.resolve(simpanMemori(item.id, ada.blob));
    if (sedangAmbil.has(item.id)) return sedangAmbil.get(item.id);
    const janji = (async () => {
      const dariDisk = await bacaDisk(item.id);
      if (dariDisk) return simpanMemori(item.id, dariDisk);
      const blob = await unduhDrive(item, onProgres);
      tulisDisk(item.id, blob);
      return simpanMemori(item.id, blob);
    })();
    sedangAmbil.set(item.id, janji);
    janji.then(() => sedangAmbil.delete(item.id), () => sedangAmbil.delete(item.id));
    return janji;
  }

  async function unduhDrive(item, onProgres) {
    // Potongan pertama memberi tahu ukuran total dan ukuran potongan dari server.
    const r0 = await api('ambilPotongan', { id: item.id, mulai: 0 });
    const pertama = base64KeBytes(r0.data || '');
    const total = r0.total || pertama.length;
    const bagian = [pertama];
    let diterima = pertama.length;
    if (onProgres && total) onProgres(Math.min(1, diterima / total));
    if (!r0.selesai && pertama.length && total > pertama.length) {
      const ukuran = pertama.length;
      const posisi = [];
      for (let m = ukuran; m < total; m += ukuran) posisi.push(m);
      const hasil = new Array(posisi.length);
      let berikut = 0;
      const pekerja = async () => {
        while (berikut < posisi.length) {
          const i = berikut++;
          const r = await cobaUlang(() => api('ambilPotongan', { id: item.id, mulai: posisi[i] }, { diam: true }), 3);
          hasil[i] = base64KeBytes(r.data || '');
          diterima += hasil[i].length;
          if (onProgres) onProgres(Math.min(1, diterima / total));
        }
      };
      await Promise.all(Array.from({ length: Math.min(PARALEL, posisi.length) }, pekerja));
      hasil.forEach((b) => bagian.push(b));
    }
    return new Blob(bagian, { type: item.mime || 'application/octet-stream' });
  }

  /** Siapkan file di belakang layar (saat memilih item / melihat foto), supaya Bagikan langsung jalan. */
  const antreSiap = [];
  let pekerjaSiap = 0;
  function siapkanDiam(items, batasUkuran) {
    items.forEach((it) => {
      if (!it || cacheFile.has(it.id) || sedangAmbil.has(it.id) || antreSiap.includes(it)) return;
      if ((it.ukuran || 0) > (batasUkuran || 25 * 1024 * 1024)) return;
      if (it.jenis !== 'foto' && it.jenis !== 'video' && it.jenis !== 'pdf') return;
      antreSiap.push(it);
    });
    while (pekerjaSiap < 2 && antreSiap.length) {
      pekerjaSiap++;
      (async () => {
        while (antreSiap.length) {
          const it = antreSiap.shift();
          try { await ambilFile(it); } catch (e) { /* abaikan, akan dicoba lagi saat dibutuhkan */ }
        }
        pekerjaSiap--;
      })();
    }
  }

  function geserPenampil(arah) {
    const baru = indexLihat + arah;
    if (baru < 0 || baru >= isi.length) return;
    indexLihat = baru;
    tampilkanItem();
  }

  $('tombolTutupPenampil').addEventListener('click', () => history.back());
  $('tombolSebelum').addEventListener('click', () => geserPenampil(-1));
  $('tombolSesudah').addEventListener('click', () => geserPenampil(1));
  /* ============================== Bagikan ============================== */

  const BATAS_BAGI = 30;

  $('tombolBagikanSatu').addEventListener('click', () => { const it = isi[indexLihat]; if (it) bagikan([it]); });
  $('tombolBagikanPilih').addEventListener('click', () => {
    if (!dipilih.size) return toast('Pilih item dulu.');
    bagikan(isi.filter((i) => dipilih.has(i.id)));
  });

  function bisaBagiFile() {
    try {
      return typeof File === 'function' && !!navigator.canShare && !!navigator.share &&
        navigator.canShare({ files: [new File(['x'], 'cek.jpg', { type: 'image/jpeg' })] });
    } catch (e) { return false; }
  }

  /**
   * Bagikan item lewat menu Share bawaan HP/PC (pilih WhatsApp di situ).
   * Kalau semua file sudah ada di memori, menu Share langsung dibuka.
   * Kalau harus diambil dulu dari Drive, setelah siap muncul tombol "Bagikan sekarang"
   * (browser hanya mengizinkan menu Share dibuka langsung setelah ketukan).
   */
  async function bagikan(items) {
    items = items.map((it) => (it && it.pending && penggantiTmp.get(it.id)) || it);
    if (!items.length) return;
    if (items.length > BATAS_BAGI) return toast('Maksimal ' + BATAS_BAGI + ' item sekali bagikan.', true);
    const semuaSiap = items.every((it) => cacheFile.has(it.id));
    let files;
    if (semuaSiap) {
      files = items.map((it) => keFile(it, cacheFile.get(it.id).blob));
      return bukaMenuBagi(files, items);
    }
    try {
      let selesai = 0;
      const tampilProgres = () => toast('Menyiapkan ' + (items.length > 1 ? selesai + ' dari ' + items.length + ' file…' : 'file…'));
      tampilProgres();
      const hasil = new Array(items.length);
      let berikut = 0;
      const pekerja = async () => {
        while (berikut < items.length) {
          const i = berikut++;
          const f = await ambilFile(items[i]);
          hasil[i] = keFile(items[i], f.blob);
          selesai++;
          tampilProgres();
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, items.length) }, pekerja));
      files = hasil;
    } catch (e) {
      return tanganiError(e);
    }
    el.toast.hidden = true;
    // Kalau persiapan cepat, browser masih mengizinkan menu Share dibuka langsung.
    if (navigator.userActivation && navigator.userActivation.isActive) return bukaMenuBagi(files, items, true);
    mintaBagikan(files, items);
  }

  function mintaBagikan(files, items) {
    return minta({
      judul: items.length > 1 ? items.length + ' file siap dibagikan' : 'File siap dibagikan',
      teks: 'Tekan Bagikan, lalu pilih WhatsApp (atau aplikasi lain) di menu yang muncul.',
      ok: 'Bagikan'
    }, async () => { bukaMenuBagi(files, items); });
  }

  function keFile(item, blob) {
    return new File([blob], item.nama, { type: item.mime || blob.type || 'application/octet-stream' });
  }

  /*
   * Batas Chrome (HP dan PC): satu kali Share maksimal 10 file dan total 50 MB.
   * Lebih dari itu, Chrome menolak dengan "Permission denied". Jadi file dibagi
   * menjadi beberapa kiriman: per jenis (foto, lalu video, lalu lainnya),
   * masing-masing maksimal 10 file dan ±48 MB. File di atas 50 MB tidak bisa
   * dibagikan langsung oleh browser, jadi diunduh untuk dikirim manual.
   */
  const BAGI_MAKS_FILE = 10;
  const BAGI_MAKS_BYTE = 48 * 1024 * 1024;
  const BAGI_BATAS_CHROME = 50 * 1024 * 1024;

  function susunKiriman(files) {
    const jenis = { foto: [], video: [], file: [] };
    const terlaluBesar = [];
    files.forEach((f) => {
      if (f.size > BAGI_BATAS_CHROME) { terlaluBesar.push(f); return; }
      const t = f.type || '';
      (t.indexOf('image/') === 0 ? jenis.foto : t.indexOf('video/') === 0 ? jenis.video : jenis.file).push(f);
    });
    const kiriman = [];
    Object.keys(jenis).forEach((nama) => {
      let isiKiriman = [], byte = 0;
      jenis[nama].forEach((f) => {
        if (isiKiriman.length && (isiKiriman.length >= BAGI_MAKS_FILE || byte + f.size > BAGI_MAKS_BYTE)) {
          kiriman.push({ nama: nama, files: isiKiriman });
          isiKiriman = []; byte = 0;
        }
        isiKiriman.push(f); byte += f.size;
      });
      if (isiKiriman.length) kiriman.push({ nama: nama, files: isiKiriman });
    });
    return { kiriman: kiriman, terlaluBesar: terlaluBesar };
  }

  function bukaMenuBagi(files, items, cobaLangsung) {
    const susun = susunKiriman(files);
    if (susun.terlaluBesar.length) {
      cadanganUnduh(susun.terlaluBesar, true);
      if (!susun.kiriman.length) return;
      // Sisanya lewat dialog, karena ketukan tadi sudah dipakai untuk unduhan.
      return mintaKiriman(susun.kiriman, 0, items, null);
    }
    bagikanKiriman(susun.kiriman, 0, items, cobaLangsung);
  }

  function labelKiriman(k) {
    return k.files.length + ' ' + k.nama;
  }

  function mintaKiriman(kiriman, i, items, sebelumnya) {
    const k = kiriman[i];
    const sisa = kiriman.length - i;
    minta({
      judul: (sebelumnya ? 'Lanjut bagikan ' : 'Bagikan ') + labelKiriman(k) + '?',
      teks: (sebelumnya ? labelKiriman(sebelumnya) + ' sudah dibagikan. ' : '') +
        (sisa > 1 ? 'Masih ada ' + sisa + ' kiriman. ' : '') +
        'Tekan Bagikan lalu pilih WhatsApp dan kontak yang sama.',
      ok: 'Bagikan'
    }, async () => { bagikanKiriman(kiriman, i, items); });
  }

  function bagikanKiriman(kiriman, i, items, cobaLangsung) {
    const k = kiriman[i];
    if (!k) { if (modePilih) keluarModePilih(); return; }
    const lanjut = () => setTimeout(() => {
      if (i + 1 < kiriman.length) mintaKiriman(kiriman, i + 1, items, k);
      else if (modePilih) keluarModePilih();
    }, 300);
    let data = null;
    try {
      if (bisaBagiFile() && navigator.canShare({ files: k.files })) data = { files: k.files };
    } catch (e) { data = null; }
    if (!data) { cadanganUnduh(k.files); lanjut(); return; }
    const adaKetukan = !navigator.userActivation || navigator.userActivation.isActive;
    navigator.share(data).then(lanjut).catch((e) => {
      if (e && e.name === 'AbortError') return;          // dibatalkan pengguna
      if (e && e.name === 'NotAllowedError' && !adaKetukan) {
        // Persiapan terlalu lama: minta satu ketukan lagi.
        return mintaKiriman(kiriman, i, items, i > 0 ? kiriman[i - 1] : null);
      }
      // Ditolak perangkat (jenis/ukuran file): unduh saja supaya bisa dikirim manual.
      cadanganUnduh(k.files);
      lanjut();
    });
  }

  /** Perangkat tidak mendukung berbagi file: unduh dulu, kirim manual dari WhatsApp. */
  function cadanganUnduh(files, karenaBesar) {
    files.forEach((f, i) => {
      setTimeout(() => {
        const url = URL.createObjectURL(f);
        const a = document.createElement('a');
        a.href = url;
        a.download = f.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }, i * 400);
    });
    toast(karenaBesar
      ? files.length + ' file lebih dari 50 MB (batas browser untuk Bagikan). File diunduh ke folder Download, lalu kirim dari WhatsApp.'
      : 'Perangkat ini belum bisa membagikan langsung. File diunduh ke folder Download, lalu kirim dari WhatsApp.', true);
  }

  $('tombolHapusSatu').addEventListener('click', () => { const it = isi[indexLihat]; if (it) { if (it.pending) return toast('Tunggu sampai unggahan selesai.'); hapusItem([it.id]); } });
  $('tombolPindahSatu').addEventListener('click', () => { const it = isi[indexLihat]; if (it) { if (it.pending) return toast('Tunggu sampai unggahan selesai.'); pindahAtauSalin([it.id]); } });
  $('tombolUnduh').addEventListener('click', async () => {
    const it = isi[indexLihat];
    if (!it) return;
    try {
      toast('Menyiapkan file…');
      const f = await ambilFile(it);
      const a = document.createElement('a');
      a.href = f.url;
      a.download = it.nama;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast('File disimpan ke folder Download.');
    } catch (e) {
      tanganiError(e);
    }
  });

  // Geser kiri/kanan di HP
  (function () {
    let x0 = null, y0 = null;
    el.penampilIsi.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { x0 = null; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    el.penampilIsi.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      const dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (e.target.tagName === 'VIDEO' && Math.abs(dy) > 10) return;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) geserPenampil(dx < 0 ? 1 : -1);
    });
  })();

  /* ============================ Jadikan PDF ============================ */

  const KERTAS = { A4: [210, 297], F4: [215, 330] };   // mm
  let pdfItems = [];
  let pdfKertas = localStorage.getItem('ms_pdf_kertas') || 'A4';
  let jsPdfSiap = null;

  function muatJsPdf() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (!jsPdfSiap) {
      jsPdfSiap = new Promise((resolve, reject) => {
        const sc = document.createElement('script');
        sc.src = 'jspdf.umd.min.js?v=4.2.1';
        sc.onload = () => (window.jspdf && window.jspdf.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error('Pembuat PDF tidak termuat.')));
        sc.onerror = () => { jsPdfSiap = null; reject(new Error('File jspdf.umd.min.js belum ada di GitHub. Unggah file itu dulu.')); };
        document.head.appendChild(sc);
      });
    }
    return jsPdfSiap;
  }

  function bukaPdf(items) {
    const foto = items.filter((i) => i.jenis === 'foto');
    if (!foto.length) return toast('Pilih minimal satu foto. Video dan file lain tidak bisa dijadikan PDF.', true);
    if (foto.length < items.length) toast((items.length - foto.length) + ' item bukan foto, dilewati.');
    pdfItems = foto.slice();
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    $('pdfJudul').value = (albumAktif ? albumAktif.nama + ' ' : '') + p(d.getDate()) + '-' + p(d.getMonth() + 1) + '-' + d.getFullYear();
    const adaCatatan = pdfItems.some((i) => (i.catatan || '').trim());
    const cek = $('pdfCatatan');
    cek.disabled = !adaCatatan;
    cek.checked = adaCatatan;
    cek.parentElement.classList.toggle('mati', !adaCatatan);
    $('pdfCatatanLabel').textContent = adaCatatan
      ? 'Cetak catatan AI di bawah gambar'
      : 'Cetak catatan AI (belum ada foto yang punya catatan)';
    setKertas(pdfKertas);
    gambarDaftarPdf();
    history.pushState({ layar: 'pdf' }, '');
    el.layarPdf.hidden = false;
  }

  function setKertas(k) {
    pdfKertas = k;
    localStorage.setItem('ms_pdf_kertas', k);
    $$('#pdfKertas button').forEach((b) => b.classList.toggle('aktif', b.dataset.nilai === k));
  }
  $$('#pdfKertas button').forEach((b) => b.addEventListener('click', () => setKertas(b.dataset.nilai)));

  const SVG_NAIK = '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>';
  const SVG_TURUN = '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
  const SVG_SILANG = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function gambarDaftarPdf() {
    const ol = $('pdfDaftar');
    ol.innerHTML = '';
    $('pdfJumlah').textContent = '(' + pdfItems.length + ' halaman)';
    pdfItems.forEach((it, i) => {
      const li = document.createElement('li');
      const no = document.createElement('span');
      no.className = 'no';
      no.textContent = i + 1;
      const img = document.createElement('img');
      img.alt = '';
      if (it.thumb) img.src = it.thumb;
      const nm = document.createElement('div');
      nm.className = 'nm';
      const n1 = document.createElement('div');
      n1.textContent = it.nama;
      const n2 = document.createElement('div');
      n2.className = 'redup';
      n2.textContent = (it.catatan || '').trim() ? 'Ada catatan AI' : formatUkuran(it.ukuran);
      nm.append(n1, n2);
      const tombol = (svg, label, mati, fn) => {
        const b = document.createElement('button');
        b.className = 'ikon';
        b.type = 'button';
        b.setAttribute('aria-label', label);
        b.innerHTML = svg;
        b.disabled = mati;
        b.addEventListener('click', fn);
        return b;
      };
      li.append(no, img, nm,
        tombol(SVG_NAIK, 'Naikkan', i === 0, () => { pindahUrutan(i, -1); }),
        tombol(SVG_TURUN, 'Turunkan', i === pdfItems.length - 1, () => { pindahUrutan(i, 1); }),
        tombol(SVG_SILANG, 'Keluarkan', pdfItems.length === 1, () => { pdfItems.splice(i, 1); gambarDaftarPdf(); }));
      ol.appendChild(li);
    });
  }

  function pindahUrutan(i, arah) {
    const j = i + arah;
    if (j < 0 || j >= pdfItems.length) return;
    const t = pdfItems[i]; pdfItems[i] = pdfItems[j]; pdfItems[j] = t;
    gambarDaftarPdf();
  }

  /** Teks untuk huruf standar PDF (Helvetica): ganti tanda kutip pintar, buang emoji/huruf di luar Latin-1. */
  function teksPdf(t) {
    return String(t || '')
      .replace(/[\u2018\u2019\u201A\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u2033]/g, '"')
      .replace(/[\u2013\u2014\u2212]/g, '-').replace(/\u2026/g, '...').replace(/[\u2022\u25CF\u25AA]/g, '-')
      .replace(/\r\n?/g, '\n').replace(/\t/g, '    ')
      .replace(/[^\n\u0020-\u007E\u00A0-\u00FF]/g, '')
      .replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,6}\s+/gm, '');
  }

  async function buatPdf() {
    const tombol = $('tombolBuatPdf');
    if (tombol.disabled) return;
    const judul = $('pdfJudul').value.trim() || 'MiniStudio';
    const pakaiCatatan = $('pdfCatatan').checked && !$('pdfCatatan').disabled;
    const items = pdfItems.slice();
    const album = albumAktif;
    if (!items.length || !album) return;
    tombol.disabled = true;
    const label = (t) => { tombol.textContent = t; };
    try {
      label('Menyiapkan…');
      const JsPDF = await muatJsPdf();
      const [W, H] = KERTAS[pdfKertas];
      const M = 12;                       // margin
      const doc = new JsPDF({ unit: 'mm', format: [W, H], orientation: 'portrait', compress: true });
      doc.setProperties({ title: teksPdf(judul), creator: 'MiniStudio' });
      let thumb = '';

      for (let i = 0; i < items.length; i++) {
        label('Membuat halaman ' + (i + 1) + ' dari ' + items.length + '…');
        const f = await ambilFile(items[i]);
        const img = await muatGambar(f.blob);
        const kanvas = gambarKeKanvas(img, 2000);
        URL.revokeObjectURL(img.src);
        const data = kanvas.toDataURL('image/jpeg', 0.85);
        if (i > 0) doc.addPage([W, H], 'portrait');

        let atas = M;
        if (i === 0) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(16);
          const baris = doc.splitTextToSize(teksPdf(judul), W - 2 * M).slice(0, 2);
          doc.text(baris, M, M + 6);
          atas = M + 6 + baris.length * 7;
          doc.setDrawColor(200);
          doc.line(M, atas - 3, W - M, atas - 3);
        }
        const bawah = H - M - 4;          // sisakan tempat nomor halaman

        let catatanBaris = [];
        if (pakaiCatatan && (items[i].catatan || '').trim()) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(10);
          catatanBaris = doc.splitTextToSize(teksPdf(items[i].catatan).trim(), W - 2 * M);
          const maks = Math.floor((bawah - atas) * 0.45 / 4.6);
          if (catatanBaris.length > maks) catatanBaris = catatanBaris.slice(0, maks - 1).concat(['...']);
        }
        const tinggiCatatan = catatanBaris.length ? catatanBaris.length * 4.6 + 5 : 0;

        // Gambar dipaskan ke kotak yang tersedia, rasio tetap.
        const kotakW = W - 2 * M;
        const kotakH = bawah - atas - tinggiCatatan;
        const rasio = kanvas.width / kanvas.height;
        let w = kotakW, h = kotakW / rasio;
        if (h > kotakH) { h = kotakH; w = kotakH * rasio; }
        const x = (W - w) / 2;
        const y = atas + (catatanBaris.length ? 0 : (kotakH - h) / 2);
        doc.addImage(data, 'JPEG', x, y, w, h, undefined, 'FAST');

        if (catatanBaris.length) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(10);
          doc.setTextColor(40);
          doc.text(catatanBaris, M, y + h + 6);
          doc.setTextColor(0);
        }
        if (i === 0) thumb = thumbHalaman(kanvas, W, H, x, y, w, h);
      }

      // Nomor halaman
      const n = doc.getNumberOfPages();
      for (let i = 1; i <= n; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(120);
        doc.text(teksPdf(judul).slice(0, 60) + '  -  ' + i + '/' + n, W / 2, H - M / 2 - 1, { align: 'center' });
      }

      label('Menyimpan…');
      const blob = doc.output('blob');
      const namaFile = judul.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) + '.pdf';
      const file = new File([blob], namaFile, { type: 'application/pdf' });

      // Tutup layar PDF dulu (tunggu navigasi selesai supaya dialog berikut tidak ikut tertutup).
      await new Promise((r) => { window.addEventListener('popstate', () => setTimeout(r, 60), { once: true }); history.back(); });
      keluarModePilih();
      const baru = antreUnggah([file], album, false, { thumb: thumb });
      const item = baru[0];
      minta({
        judul: 'PDF jadi (' + n + ' halaman, ' + formatUkuran(file.size) + ')',
        teks: 'PDF sedang disimpan ke album "' + album.nama + '". Mau langsung dibagikan, misalnya ke WhatsApp?' +
          (file.size > 50 * 1024 * 1024 ? ' File di atas 50 MB akan diunduh dulu, lalu kirim manual.' : ''),
        ok: 'Bagikan'
      }, async () => { if (item) bagikan([item]); });
    } catch (e) {
      tanganiError(e);
    } finally {
      tombol.disabled = false;
      tombol.textContent = 'Buat PDF';
    }
  }

  /** Thumbnail kecil halaman pertama (kertas putih + foto). */
  function thumbHalaman(kanvas, W, H, x, y, w, h) {
    try {
      const s = SISI_THUMB / H;
      const c = document.createElement('canvas');
      c.width = Math.round(W * s);
      c.height = SISI_THUMB;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#d1d5db';
      ctx.fillRect(12 * s, 12 * s, (W - 24) * s * 0.6, 4 * s);
      ctx.drawImage(kanvas, x * s, y * s, w * s, h * s);
      return c.toDataURL('image/jpeg', 0.75);
    } catch (e) { return ''; }
  }

  async function tampilkanPdf(item, token) {
    el.penampilIsi.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'pdf-kotak';
    if (item.thumb) {
      const t = document.createElement('img');
      t.src = item.thumb;
      t.alt = '';
      box.appendChild(t);
    }
    const p = document.createElement('p');
    p.textContent = 'Membuka PDF…';
    box.appendChild(p);
    el.penampilIsi.appendChild(box);
    try {
      const f = await ambilFile(item);
      if (token !== tokenLihat) return;
      const layarLebar = window.matchMedia('(hover: hover) and (min-width: 700px)').matches;
      if (layarLebar) {
        el.penampilIsi.innerHTML = '';
        const fr = document.createElement('iframe');
        fr.className = 'pdf-pratinjau';
        fr.title = item.nama;
        fr.src = f.url;
        el.penampilIsi.appendChild(fr);
      } else {
        p.textContent = '';
        const b = document.createElement('button');
        b.className = 'tombol utama';
        b.textContent = 'Buka PDF';
        b.addEventListener('click', () => window.open(f.url, '_blank'));
        box.appendChild(b);
      }
    } catch (e) {
      if (token !== tokenLihat) return;
      p.textContent = e.message;
      if (e.kodeSalah) tanganiError(e);
    }
  }

  $('tombolPdfPilih').addEventListener('click', () => {
    if (!dipilih.size) return toast('Pilih foto dulu.');
    // Urutan awal = urutan foto diketuk saat memilih.
    bukaPdf(Array.from(dipilih).map((id) => isi.find((i) => i.id === id)).filter(Boolean));
  });
  $('tombolTutupPdf').addEventListener('click', () => history.back());
  $('tombolBuatPdf').addEventListener('click', buatPdf);

  /* ============================ Kirim ke AI ============================ */
  /*
   * Tanpa API: perintah disalin ke clipboard, lalu menu Share HP dibuka berisi
   * foto + perintah. Anda memilih aplikasi AI-nya di menu itu (web app tidak
   * boleh memilihkan aplikasi tujuan). Jawaban AI ditempel kembali sebagai
   * catatan, dan gambar hasil edit dimasukkan kembali ke album.
   */
  const AI = {
    claude: { nama: 'Claude', url: 'https://claude.ai/new', edit: false,
      info: 'Claude bisa membaca, menjelaskan dan menulis tentang foto (teks, deskripsi, ringkasan). Claude tidak bisa mengedit atau membuat gambar.' },
    qwen: { nama: 'Qwen', url: 'https://chat.qwen.ai/', edit: true,
      info: 'Qwen bisa mengedit gambar dan menjawab dengan teks. Kalau diminta memilih mode, pilih Image Edit.' },
    grok: { nama: 'Grok', url: 'https://grok.com/', edit: true,
      info: 'Grok bisa mengedit gambar dan menjawab dengan teks.' },
    chatgpt: { nama: 'ChatGPT', url: 'https://chatgpt.com/', edit: true,
      info: 'ChatGPT bisa mengedit gambar dan menjawab dengan teks. Di akun gratis, jumlah edit gambar per hari dibatasi.' }
  };

  const PERINTAH = [
    { grup: 'Edit gambar', id: 'latar-putih', nama: 'Hapus latar → putih polos', edit: true,
      teks: 'Edit foto ini: hapus latar belakangnya dan ganti dengan latar putih polos. Jangan ubah produknya (bentuk, warna, tulisan, ukuran). Berikan hasilnya sebagai gambar.' },
    { grup: 'Edit gambar', id: 'perjelas', nama: 'Perjelas foto (terang, tajam)', edit: true,
      teks: 'Edit foto ini: buat lebih terang dan tajam, warna lebih alami, kurangi noise dan blur. Jangan ubah isi fotonya. Berikan hasilnya sebagai gambar.' },
    { grup: 'Edit gambar', id: 'katalog', nama: 'Jadikan foto katalog', edit: true,
      teks: 'Edit foto ini menjadi foto katalog produk yang profesional: latar bersih, pencahayaan studio, bayangan lembut. Produknya harus tetap sama persis. Berikan hasilnya sebagai gambar.' },
    { grup: 'Edit gambar', id: 'hapus-objek', nama: 'Hapus benda / tulisan', edit: true,
      teks: 'Edit foto ini: hapus [tulis benda atau tulisan yang mau dihapus] dan isi bagian itu supaya terlihat alami. Bagian lain jangan diubah. Berikan hasilnya sebagai gambar.' },
    { grup: 'Edit gambar', id: 'scan', nama: 'Rapikan foto dokumen (seperti scan)', edit: true,
      teks: 'Edit foto dokumen ini supaya seperti hasil scan: luruskan, potong tepinya, latar putih bersih, tulisan hitam jelas. Berikan hasilnya sebagai gambar.' },
    { grup: 'Teks', id: 'baca-teks', nama: 'Baca teks', edit: false,
      teks: 'Baca semua teks di gambar ini dan tuliskan ulang persis apa adanya, rapi per baris. Jangan tambahkan penjelasan.' },
    { grup: 'Teks', id: 'deskripsi', nama: 'Deskripsi produk', edit: false,
      teks: 'Buatkan deskripsi produk dari foto ini dalam bahasa Indonesia untuk dijual di WhatsApp/marketplace: nama produk, 3-5 keunggulan, bahan/ukuran kalau terlihat, dan satu kalimat ajakan membeli. Singkat dan menarik.' },
    { grup: 'Teks', id: 'ringkas', nama: 'Ringkas dokumen', edit: false,
      teks: 'Ringkas isi dokumen di gambar ini dalam bahasa Indonesia: poin-poin penting, serta tanggal, angka dan nama yang disebut.' },
    { grup: 'Teks', id: 'sendiri', nama: 'Ketik sendiri…', edit: false, teks: '' }
  ];

  let itemAi = null;
  const elAi = {
    lembar: $('lembarAi'), pilih: $('aiPilih'), info: $('aiInfo'), perintah: $('aiPerintah'), teks: $('aiTeks'),
    tempelArea: $('aiTempelArea'), hasil: $('aiHasil'), kotakHasil: document.querySelector('.ai-hasil')
  };

  (function isiPerintah() {
    let grupEl = null, grupNama = '';
    PERINTAH.forEach((p) => {
      if (p.grup !== grupNama) {
        grupNama = p.grup;
        grupEl = document.createElement('optgroup');
        grupEl.label = p.grup;
        elAi.perintah.appendChild(grupEl);
      }
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = p.nama;
      grupEl.appendChild(o);
    });
  })();

  function perintahAktif() { return PERINTAH.find((p) => p.id === elAi.perintah.value) || PERINTAH[0]; }

  function perbaruiInfoAi() {
    const ai = AI[elAi.pilih.value] || AI.chatgpt;
    const p = perintahAktif();
    const tidakBisa = p.edit && !ai.edit;
    elAi.info.textContent = tidakBisa
      ? '⚠️ ' + ai.nama + ' tidak bisa mengedit gambar. Pilih Qwen, Grok atau ChatGPT untuk perintah ini, atau pilih perintah di bagian Teks.'
      : ai.info;
    elAi.info.classList.toggle('peringatan', tidakBisa);
  }

  function bukaAi(item) {
    if (!item) return;
    if (item.jenis !== 'foto') return toast('Kirim ke AI hanya untuk foto.');
    itemAi = item;
    $('aiThumb').src = item.thumb || '';
    $('aiNamaFile').textContent = item.nama;
    elAi.pilih.value = localStorage.getItem('ms_ai') || 'chatgpt';
    const pid = localStorage.getItem('ms_ai_perintah') || 'latar-putih';
    elAi.perintah.value = PERINTAH.some((p) => p.id === pid) ? pid : 'latar-putih';
    const simpanan = localStorage.getItem('ms_ai_teks_' + elAi.perintah.value);
    elAi.teks.value = simpanan !== null ? simpanan : perintahAktif().teks;
    elAi.tempelArea.hidden = true;
    elAi.kotakHasil.classList.remove('sorot');
    perbaruiInfoAi();
    elAi.lembar.hidden = false;
    ambilFile(item).catch(() => {});   // siapkan foto lebih dulu supaya Kirim langsung jalan
  }
  function tutupAi() { elAi.lembar.hidden = true; }

  elAi.pilih.addEventListener('change', () => { localStorage.setItem('ms_ai', elAi.pilih.value); perbaruiInfoAi(); });
  elAi.perintah.addEventListener('change', () => {
    localStorage.setItem('ms_ai_perintah', elAi.perintah.value);
    const simpanan = localStorage.getItem('ms_ai_teks_' + elAi.perintah.value);
    elAi.teks.value = simpanan !== null ? simpanan : perintahAktif().teks;
    perbaruiInfoAi();
    if (elAi.perintah.value === 'sendiri') elAi.teks.focus();
  });
  // Perintah yang Anda ubah diingat untuk pilihan itu.
  elAi.teks.addEventListener('input', () => localStorage.setItem('ms_ai_teks_' + elAi.perintah.value, elAi.teks.value));
  elAi.lembar.addEventListener('click', (ev) => { if (ev.target === elAi.lembar) tutupAi(); });
  $('tombolTutupAi').addEventListener('click', tutupAi);

  function salinTeks(t) {
    let berhasil = false;
    try {
      const ta = document.createElement('textarea');
      ta.value = t;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      berhasil = document.execCommand('copy');
      ta.remove();
    } catch (e) { /* lanjut ke cara modern */ }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).catch(() => {});
    return berhasil || !!navigator.clipboard;
  }

  function kirimKeAi() {
    const item = itemAi;
    if (!item) return;
    const teks = elAi.teks.value.trim();
    if (!teks) { elAi.teks.focus(); return toast('Tulis perintahnya dulu.'); }
    if (teks.includes('[tulis')) { elAi.teks.focus(); return toast('Ganti bagian [tulis …] dengan yang Anda maksud.', true); }
    const ai = AI[elAi.pilih.value] || AI.chatgpt;
    salinTeks(teks);
    const siap = cacheFile.get(item.id);
    if (siap) return bukaShareAi(item, siap.blob, teks, ai);
    toast('Menyiapkan foto…');
    ambilFile(item).then((f) => {
      el.toast.hidden = true;
      if (navigator.userActivation && navigator.userActivation.isActive) return bukaShareAi(item, f.blob, teks, ai);
      minta({ judul: 'Foto siap', teks: 'Tekan Kirim, lalu pilih ' + ai.nama + ' di menu yang muncul.', ok: 'Kirim' },
        async () => { bukaShareAi(item, f.blob, teks, ai); });
    }).catch(tanganiError);
  }

  function bukaShareAi(item, blob, teks, ai) {
    const file = keFile(item, blob);
    const sesudah = () => {
      elAi.kotakHasil.classList.add('sorot');
      toast('Perintah sudah disalin. Kalau teksnya tidak ikut masuk di ' + ai.nama + ', tekan lama kolom chat lalu Tempel.');
    };
    let data = null;
    try {
      if (bisaBagiFile() && navigator.canShare({ files: [file], text: teks })) data = { files: [file], text: teks };
      else if (bisaBagiFile() && navigator.canShare({ files: [file] })) data = { files: [file] };
    } catch (e) { data = null; }
    if (!data) {
      cadanganUnduh([file]);
      setTimeout(() => window.open(ai.url, '_blank', 'noopener'), 800);
      return sesudah();
    }
    navigator.share(data).then(sesudah).catch((e) => {
      if (e && e.name === 'AbortError') return;
      if (data.text) {
        // Sebagian aplikasi menolak foto + teks sekaligus: coba foto saja (perintah sudah di clipboard).
        return minta({ judul: 'Kirim foto saja?', teks: 'Perintahnya sudah disalin. Setelah ' + ai.nama + ' terbuka, tempel perintahnya di kolom chat.', ok: 'Kirim' },
          async () => { navigator.share({ files: [file] }).then(sesudah).catch(() => {}); });
      }
      toast('Menu Share tidak bisa dibuka: ' + (e && e.message || 'gagal'), true);
    });
  }

  $('tombolAiSatu').addEventListener('click', () => {
    const it = isi[indexLihat];
    if (!it) return;
    bukaAi(it);
  });
  $('tombolKirimAi').addEventListener('click', kirimKeAi);
  $('tombolBukaAi').addEventListener('click', () => {
    const ai = AI[elAi.pilih.value] || AI.chatgpt;
    if (elAi.teks.value.trim()) salinTeks(elAi.teks.value.trim());
    window.open(ai.url, '_blank', 'noopener');
  });

  /* ----- hasil AI: teks jadi catatan ----- */

  $('tombolTempelAi').addEventListener('click', async () => {
    if (!itemAi) return;
    elAi.tempelArea.hidden = false;
    elAi.hasil.value = itemAi.catatan || '';
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const t = (await navigator.clipboard.readText()).trim();
        if (t && t !== elAi.teks.value.trim()) elAi.hasil.value = t;
      }
    } catch (e) { /* tidak diizinkan: tempel manual */ }
    elAi.hasil.focus();
    if (!elAi.hasil.value) toast('Tekan lama kotak di bawah, lalu pilih Tempel.');
  });
  $('tombolBatalTempel').addEventListener('click', () => { elAi.tempelArea.hidden = true; });
  $('tombolSimpanCatatan').addEventListener('click', async () => {
    const item = itemAi;
    if (!item) return;
    if (item.pending) return toast('Tunggu sampai foto selesai diunggah.');
    const b = $('tombolSimpanCatatan');
    b.disabled = true;
    try {
      const hasil = await api('simpanCatatan', { id: item.id, catatan: elAi.hasil.value.trim() });
      item.catatan = hasil.catatan;
      elAi.tempelArea.hidden = true;
      tutupAi();
      if (!el.penampil.hidden && isi[indexLihat] === item) tampilkanCatatan(item);
      toast(item.catatan ? 'Catatan AI tersimpan di foto ini.' : 'Catatan dihapus.');
    } catch (e) {
      tanganiError(e);
    } finally {
      b.disabled = false;
    }
  });

  /* ----- hasil AI: gambar hasil edit masuk ke album ----- */

  $('tombolGambarAi').addEventListener('click', () => {
    if (!itemAi) return;
    toast('Pilih gambar hasil AI yang sudah Anda simpan ke galeri.');
    $('pilihHasilAi').click();
  });
  $('pilihHasilAi').addEventListener('change', () => {
    const input = $('pilihHasilAi');
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length || !itemAi) return;
    const album = albums.find((a) => a.id === itemAi.albumId) || albumAktif;
    if (!album) return;
    const ai = AI[elAi.pilih.value] || AI.chatgpt;
    const dasar = itemAi.nama.replace(/\.[^.]+$/, '');
    tutupAi();
    files.forEach((f, i) => {
      antreUnggah([f], album, false, { nama: dasar + ' - ' + ai.nama + (files.length > 1 ? ' ' + (i + 1) : '') });
    });
    toast('Gambar hasil ' + ai.nama + ' sedang disimpan ke album "' + album.nama + '". Foto aslinya tetap ada.');
  });

  /* ----- catatan di penampil ----- */

  function tampilkanCatatan(item) {
    const ada = item && (item.catatan || '').trim();
    $('penampilCatatan').hidden = !ada;
    $('penampilCatatanIsi').textContent = ada ? item.catatan : '';
  }
  $('tombolSalinCatatan').addEventListener('click', () => {
    const it = isi[indexLihat];
    if (it && it.catatan) { salinTeks(it.catatan); toast('Catatan disalin.'); }
  });
  $('tombolUbahCatatan').addEventListener('click', () => {
    const it = isi[indexLihat];
    if (!it) return;
    bukaAi(it);
    elAi.tempelArea.hidden = false;
    elAi.hasil.value = it.catatan || '';
  });

  /* ============================== Unggah ============================== */

  function menuTambahIsi() {
    bukaLembar('Tambah ke "' + albumAktif.nama + '"', [
      { teks: '📷  Ambil foto', aksi: () => el.pilihFoto.click() },
      { teks: '🎥  Rekam video', aksi: () => el.pilihVideo.click() },
      { teks: '🖼️  Pilih dari galeri', aksi: () => el.pilihGaleri.click() }
    ]);
  }

  [el.pilihFoto, el.pilihVideo, el.pilihGaleri].forEach((input) => {
    input.addEventListener('change', () => {
      const files = Array.from(input.files || []);
      const dariKamera = input !== el.pilihGaleri;
      input.value = '';
      if (files.length && albumAktif) antreUnggah(files, albumAktif, dariKamera);
    });
  });

  /*
   * Unggahan berjalan di belakang layar: item langsung tampil di album dengan
   * tanda persen, dan sudah bisa dibuka atau dibagikan dari file di HP.
   */
  const antrian = [];
  const tugasUnggah = new Map();   // id sementara -> tugas
  let pekerjaUnggah = 0, nomorTmp = 0, timerPanel = null;
  const stat = { total: 0, selesai: 0, gagal: 0, byteTotal: 0, byteKirim: 0 };

  function sedangMengunggah() { return pekerjaUnggah > 0 || antrian.length > 0; }

  function antreUnggah(files, album, dariKamera, opsi) {
    opsi = opsi || {};
    const baru = [];
    files.forEach((file) => {
      const mime = file.type || tebakMime(file.name);
      const jenis = mime.indexOf('image/') === 0 ? 'foto' : mime.indexOf('video/') === 0 ? 'video' : 'file';
      const item = {
        id: 'tmp' + (++nomorTmp) + '-' + Date.now(), albumId: album.id, nama: file.name || 'file',
        jenis: jenis, mime: mime, ukuran: file.size, dibuat: new Date().toISOString(),
        thumb: '', catatan: '', pending: true, progres: 0, gagal: ''
      };
      const f = simpanMemori(item.id, file);
      if (jenis === 'foto') item.thumb = f.url;   // tampil seketika, diganti thumbnail kecil sebentar lagi
      if (opsi.thumb) item.thumb = opsi.thumb;
      if (mime === 'application/pdf') item.jenis = 'pdf';
      baru.push(item);
      const tugas = { file: file, album: album, dariKamera: dariKamera, item: item, terkirim: 0, ukuran: file.size, thumbAwal: opsi.thumb || '', namaPaksa: opsi.nama || '' };
      tugasUnggah.set(item.id, tugas);
      antrian.push(tugas);
      stat.total++;
      stat.byteTotal += file.size;
      if (albumAktif && albumAktif.id === album.id) isi.unshift(item);
    });
    if (albumAktif && albumAktif.id === album.id) gambarIsi();
    perbaruiPanel();
    while (pekerjaUnggah < UNGGAH_PARALEL && antrian.length) jalankanPekerja();
    return baru;
  }

  async function jalankanPekerja() {
    pekerjaUnggah++;
    while (antrian.length) {
      const t = antrian.shift();
      try {
        await unggahSatu(t);
        stat.selesai++;
      } catch (e) {
        stat.gagal++;
        t.item.gagal = e.message || 'Gagal';
        perbaruiKotak(t.item);
        if (e.kodeSalah) { tanganiError(e); antrian.length = 0; }
      }
      perbaruiPanel();
    }
    pekerjaUnggah--;
    perbaruiPanel();
  }

  function perbaruiPanel() {
    clearTimeout(timerPanel);
    const jalan = sedangMengunggah();
    if (!stat.total) { el.panelUnggah.hidden = true; return; }
    el.panelUnggah.hidden = false;
    const persen = stat.byteTotal ? Math.min(100, Math.round(stat.byteKirim / stat.byteTotal * 100)) : 0;
    if (jalan) {
      el.unggahJudul.textContent = 'Mengunggah · ' + stat.selesai + ' dari ' + stat.total + ' selesai · ' + persen + '%';
    } else if (stat.gagal) {
      el.unggahJudul.textContent = stat.gagal + ' gagal. Ketuk item bertanda merah untuk coba lagi.';
    } else {
      el.unggahJudul.textContent = stat.selesai + ' file tersimpan di Drive';
    }
    el.unggahDaftar.innerHTML = '<div class="unggah-bar"><span style="width:' + (jalan ? persen : 100) + '%"></span></div>';
    el.tombolTutupUnggah.hidden = jalan;
    if (!jalan && !stat.gagal) timerPanel = setTimeout(tutupPanelUnggah, 2500);
  }

  function tutupPanelUnggah() {
    if (sedangMengunggah()) return;
    el.panelUnggah.hidden = true;
    stat.selesai = stat.byteKirim = 0;
    // item gagal tetap ada di album, tetap dihitung supaya bisa dicoba lagi
    stat.total = stat.gagal;
    stat.byteTotal = 0;
    tugasUnggah.forEach((t) => { if (t.item.gagal) { stat.byteTotal += t.ukuran; t.terkirim = 0; } });
  }
  el.tombolTutupUnggah.addEventListener('click', () => { el.panelUnggah.hidden = true; });

  function lapisanUnggah(item) {
    const lapis = document.createElement('div');
    lapis.className = 'unggah-lapis' + (item.gagal ? ' gagal' : '');
    lapis.textContent = item.gagal ? 'Gagal · ketuk' : Math.round((item.progres || 0) * 100) + '%';
    return lapis;
  }

  /** Perbarui satu kotak tanpa menggambar ulang seluruh album. */
  function perbaruiKotak(item) {
    const kotak = el.daftarIsi.querySelector('.isi[data-id="' + item.id + '"]');
    if (!kotak) return;
    const img = kotak.querySelector('img');
    if (item.thumb && img && img.getAttribute('src') !== item.thumb) img.src = item.thumb;
    const lama = kotak.querySelector('.unggah-lapis');
    if (lama) lama.replaceWith(lapisanUnggah(item));
  }

  function tanganiItemTertunda(item) {
    const t = tugasUnggah.get(item.id);
    if (!t) return;
    if (item.gagal) {
      bukaLembar(item.nama + ': ' + item.gagal, [
        { teks: 'Coba unggah lagi', aksi: () => {
          item.gagal = ''; item.progres = 0;
          stat.gagal = Math.max(0, stat.gagal - 1);
          if (stat.total < stat.selesai + stat.gagal + 1) stat.total = stat.selesai + stat.gagal + 1;
          antrian.push(t); perbaruiKotak(item); perbaruiPanel();
          while (pekerjaUnggah < UNGGAH_PARALEL && antrian.length) jalankanPekerja();
        } },
        { teks: 'Buang dari daftar', bahaya: true, aksi: () => {
          tugasUnggah.delete(item.id);
          stat.gagal = Math.max(0, stat.gagal - 1);
          stat.total = Math.max(0, stat.total - 1);
          isi = isi.filter((x) => x.id !== item.id);
          gambarIsi(); perbaruiPanel();
        } }
      ]);
      return;
    }
    bukaPenampil(item.id);
  }

  async function unggahSatu(t) {
    const it = t.item;
    it.progres = 0.02;
    perbaruiKotak(it);
    const siap = await siapkanFile(t.file, t.dariKamera);
    if (!siap.thumb && t.thumbAwal) siap.thumb = t.thumbAwal;
    if (t.namaPaksa) siap.nama = t.namaPaksa + '.' + ((siap.nama.split('.').pop() || ekstensiDariMime(siap.mime)).toLowerCase());
    const blob = siap.blob;
    const total = blob.size;
    it.nama = siap.nama;
    it.mime = siap.mime;
    it.ukuran = total;
    if (siap.thumb) it.thumb = siap.thumb;
    if (blob !== t.file) {
      const lama = cacheFile.get(it.id);
      if (lama) { cacheFile.delete(it.id); URL.revokeObjectURL(lama.url); }
      simpanMemori(it.id, blob);
    }
    stat.byteTotal += total - t.ukuran;
    t.ukuran = total;
    perbaruiKotak(it);

    stat.byteKirim -= t.terkirim;     // kalau mengulang, hitung dari awal
    t.terkirim = 0;
    const lapor = (n) => {
      stat.byteKirim += n - t.terkirim;
      t.terkirim = n;
      it.progres = Math.max(0.05, n / total);
      perbaruiKotak(it);
      perbaruiPanel();
    };
    const ambilThumb = async () => siap.thumb || (siap.thumbJanji ? await siap.thumbJanji.catch(() => '') : '');

    let hasil;
    if (total <= BATAS_SEKALI_KIRIM) {
      const data = await blobKeBase64(blob);
      lapor(Math.round(total * 0.3));
      const thumb = await ambilThumb();
      hasil = await cobaUlang(() => api('unggahKecil', {
        albumId: t.album.id, nama: siap.nama, mime: siap.mime, data: data, thumb: thumb
      }, { diam: true }), 3);
      lapor(total);
    } else {
      const mulaiRes = await cobaUlang(() => api('mulaiUnggah', {
        albumId: t.album.id, nama: siap.nama, mime: siap.mime, ukuran: total
      }, { diam: true }), 3);
      let mulai = 0;
      while (mulai < total) {
        const potong = blob.slice(mulai, Math.min(total, mulai + POTONGAN_UNGGAH));
        const data = await blobKeBase64(potong);
        const terakhir = mulai + potong.size >= total;
        const kirim = { sesi: mulaiRes.sesi, data: data, mulai: mulai, total: total, mime: siap.mime, albumId: t.album.id, nama: siap.nama };
        if (terakhir) kirim.thumb = await ambilThumb();
        hasil = await cobaUlang(() => api('kirimPotongan', kirim, { diam: true }), 3);
        mulai += potong.size;
        lapor(mulai);
      }
    }
    if (!hasil || !hasil.selesai) throw new Error('Unggahan belum selesai di Drive. Coba lagi.');
    selesaiUnggah(t, hasil.item, blob);
  }

  const penggantiTmp = new Map();   // id sementara -> item asli setelah unggahan selesai

  function selesaiUnggah(t, item, blob) {
    const tmpId = t.item.id;
    penggantiTmp.set(tmpId, item);
    tugasUnggah.delete(tmpId);
    const m = cacheFile.get(tmpId);
    if (m) { cacheFile.delete(tmpId); cacheFile.set(item.id, m); }
    else simpanMemori(item.id, blob);
    tulisDisk(item.id, blob);

    const album = albums.find((a) => a.id === item.albumId) || t.album;
    album.jumlah = (album.jumlah || 0) + 1;
    if (item.thumb) album.sampul = item.thumb;
    simpanCache();

    const idx = isi.findIndex((x) => x.id === tmpId);
    if (idx >= 0) {
      isi[idx] = item;
      const kotak = el.daftarIsi.querySelector('.isi[data-id="' + tmpId + '"]');
      if (kotak && !modePilih) gambarIsi();
      else if (kotak) kotak.dataset.id = item.id;
      if (!el.penampil.hidden && indexLihat === idx) {
        el.penampilNama.textContent = item.nama;
        el.penampilInfo.textContent = [formatTanggal(item.dibuat), formatUkuran(item.ukuran)].filter(Boolean).join(' · ');
      }
    }
  }

  /** Item yang masih diunggah ke album ini (dipakai saat album dimuat ulang). */
  function itemTertunda(albumId) {
    const out = [];
    tugasUnggah.forEach((t) => { if (t.item.albumId === albumId) out.push(t.item); });
    return out.reverse();
  }

  async function cobaUlang(fn, kali) {
    let errTerakhir;
    for (let i = 0; i < kali; i++) {
      try { return await fn(); } catch (e) {
        errTerakhir = e;
        if (e.kodeSalah) throw e;
        await tidur(1500 * (i + 1));
      }
    }
    throw errTerakhir;
  }

  /** Kompres foto (jika perlu), buat thumbnail, dan beri nama file. */
  async function siapkanFile(file, dariKamera) {
    const mime = file.type || tebakMime(file.name);
    const jenis = mime.indexOf('image/') === 0 ? 'foto' : mime.indexOf('video/') === 0 ? 'video' : 'file';
    let blob = file;
    let outMime = mime;
    let nama = file.name || '';
    let thumb = '';

    if (jenis === 'foto') {
      const img = await muatGambar(file).catch(() => null);
      if (img) {
        thumb = gambarKeJpeg(img, SISI_THUMB, 0.7);
        const hemat = localStorage.getItem(KUNCI.kualitas) !== 'asli';
        const besar = Math.max(img.naturalWidth, img.naturalHeight);
        if (hemat && /^image\/(jpeg|png|webp|heic|heif)$/.test(mime) && (besar > SISI_FOTO || file.size > 1.5 * 1024 * 1024)) {
          const kecil = await kanvasKeBlob(gambarKeKanvas(img, SISI_FOTO), 'image/jpeg', 0.88);
          if (kecil && kecil.size < file.size) {
            blob = kecil;
            outMime = 'image/jpeg';
            nama = gantiEkstensi(nama, 'jpg');
          }
        }
        URL.revokeObjectURL(img.src);
      }
    }
    const thumbJanji = jenis === 'video' ? thumbVideo(file).catch(() => '') : null;

    if (dariKamera || !nama || /^(image|video|photo|IMG|VID)?[-_ ]?\d*\.(jpe?g|png|mp4|webm|3gp|mov)$/i.test(nama) && nama.length < 12) {
      const ext = (nama.split('.').pop() || '').toLowerCase();
      nama = (jenis === 'video' ? 'Video ' : jenis === 'foto' ? 'Foto ' : 'File ') + capWaktu() + '.' + (ext && ext.length <= 4 && nama.includes('.') ? ext : ekstensiDariMime(outMime));
    }
    return { blob: blob, mime: outMime || 'application/octet-stream', nama: nama, thumb: thumb, thumbJanji: thumbJanji };
  }

  function muatGambar(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { URL.revokeObjectURL(img.src); reject(new Error('gambar tidak terbaca')); };
      img.src = URL.createObjectURL(file);
    });
  }

  function gambarKeKanvas(sumber, sisiMaks) {
    const w0 = sumber.naturalWidth || sumber.videoWidth;
    const h0 = sumber.naturalHeight || sumber.videoHeight;
    const skala = Math.min(1, sisiMaks / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * skala));
    c.height = Math.max(1, Math.round(h0 * skala));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(sumber, 0, 0, c.width, c.height);
    return c;
  }

  function gambarKeJpeg(sumber, sisiMaks, mutu) {
    try { return gambarKeKanvas(sumber, sisiMaks).toDataURL('image/jpeg', mutu); } catch (e) { return ''; }
  }

  function kanvasKeBlob(c, mime, mutu) {
    return new Promise((resolve) => c.toBlob(resolve, mime, mutu));
  }

  function thumbVideo(file) {
    return new Promise((resolve) => {
      const v = document.createElement('video');
      const url = URL.createObjectURL(file);
      let beres = false;
      const selesai = (hasil) => {
        if (beres) return;
        beres = true;
        URL.revokeObjectURL(url);
        v.removeAttribute('src');
        v.load();
        resolve(hasil);
      };
      setTimeout(() => selesai(''), 8000);
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.addEventListener('loadeddata', () => {
        const t = Math.min(1, (v.duration || 0) / 3);
        if (t > 0.05) v.currentTime = t; else selesai(gambarKeJpeg(v, SISI_THUMB, 0.7));
      });
      v.addEventListener('seeked', () => selesai(gambarKeJpeg(v, SISI_THUMB, 0.7)));
      v.addEventListener('error', () => selesai(''));
      v.src = url;
    });
  }

  function blobKeBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] || '');
      r.onerror = () => reject(new Error('File tidak bisa dibaca.'));
      r.readAsDataURL(blob);
    });
  }

  function base64KeBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function tebakMime(nama) {
    const ext = String(nama || '').split('.').pop().toLowerCase();
    return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic',
      mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp', pdf: 'application/pdf' })[ext] || 'application/octet-stream';
  }
  function ekstensiDariMime(mime) {
    return ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic',
      'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp', 'application/pdf': 'pdf' })[mime] || 'bin';
  }
  function gantiEkstensi(nama, ext) {
    if (!nama) return nama;
    return nama.replace(/\.[^.]+$/, '') + '.' + ext;
  }

  let urutWaktu = 0, waktuTerakhir = '';
  function capWaktu() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    let s = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + '.' + p(d.getMinutes()) + '.' + p(d.getSeconds());
    if (s === waktuTerakhir) s += ' (' + (++urutWaktu) + ')'; else { waktuTerakhir = s; urutWaktu = 0; }
    return s;
  }

  window.addEventListener('beforeunload', (e) => {
    if (sedangMengunggah()) { e.preventDefault(); e.returnValue = ''; }
  });

  /* ============================ Menu aplikasi ============================ */

  function menuAplikasi() {
    const item = [];
    const folderUrl = localStorage.getItem(KUNCI.folder);
    const asli = localStorage.getItem(KUNCI.kualitas) === 'asli';
    item.push({
      teks: 'Kualitas foto: ' + (asli ? 'Asli (file besar)' : 'Hemat (dikompres)'),
      sub: 'Ketuk untuk mengganti ke ' + (asli ? 'Hemat' : 'Asli'),
      aksi: () => {
        localStorage.setItem(KUNCI.kualitas, asli ? 'hemat' : 'asli');
        toast('Kualitas foto: ' + (asli ? 'Hemat' : 'Asli'));
      }
    });
    if (folderUrl) item.push({ teks: 'Buka folder MiniStudio di Drive', aksi: () => window.open(folderUrl, '_blank', 'noopener') });
    item.push({ teks: 'Keluar (minta kode lagi)', bahaya: true, aksi: keluar });
    bukaLembar('MiniStudio versi ' + VERSI, item);
  }

  /* ============================ Lembar bawah ============================ */

  function bukaLembar(judul, item) {
    el.lembarJudul.textContent = judul;
    el.lembarIsi.innerHTML = '';
    item.forEach((it) => {
      const b = document.createElement('button');
      b.className = 'lembar-item' + (it.bahaya ? ' bahaya' : '');
      if (it.sub) {
        const wrap = document.createElement('div');
        const t = document.createElement('div');
        t.textContent = it.teks;
        const s = document.createElement('div');
        s.className = 'redup';
        s.textContent = it.sub;
        wrap.append(t, s);
        b.appendChild(wrap);
      } else {
        b.textContent = it.teks;
      }
      b.addEventListener('click', () => { tutupLembar(); it.aksi(); });
      el.lembarIsi.appendChild(b);
    });
    el.lembar.hidden = false;
  }
  function tutupLembar() { el.lembar.hidden = true; }
  el.lembar.addEventListener('click', (ev) => {
    if (ev.target === el.lembar || ev.target.hasAttribute('data-tutup')) tutupLembar();
  });

  /* =============================== Dialog =============================== */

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

  /* ================================ Util ================================ */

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
    const mulai = () => { t = setTimeout(() => { t = null; elemen.dataset.tekanLama = '1'; if (navigator.vibrate) navigator.vibrate(15); fn(); }, 550); };
    const batal = () => { if (t) clearTimeout(t); t = null; };
    elemen.addEventListener('touchstart', mulai, { passive: true });
    elemen.addEventListener('touchend', batal);
    elemen.addEventListener('touchmove', batal, { passive: true });
    elemen.addEventListener('contextmenu', (ev) => { ev.preventDefault(); if (!('ontouchstart' in window)) fn(); });
    // Cegah klik biasa setelah tekan lama.
    elemen.addEventListener('click', (ev) => {
      if (elemen.dataset.tekanLama) { delete elemen.dataset.tekanLama; ev.stopImmediatePropagation(); }
    }, true);
  }

  function tidur(ms) { return new Promise((r) => setTimeout(r, ms)); }

  function formatUkuran(b) {
    b = Number(b) || 0;
    if (!b) return '';
    if (b < 1024 * 1024) return Math.max(1, Math.round(b / 1024)) + ' KB';
    return (b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',') + ' MB';
  }
  function formatTanggal(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' +
      d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }

  /* ============================ Navigasi ============================ */

  window.addEventListener('popstate', (ev) => {
    const st = ev.state || { layar: 'album' };
    tutupLembar();
    if (st.layar !== 'pdf') el.layarPdf.hidden = true;
    $('lembarAi').hidden = true;
    if (st.layar === 'pdf') { history.back(); return; }
    if (!el.dialog.hidden) el.dialogBatal.click();
    if (st.layar === 'album') {
      tutupPenampilTampilan();
      if (!el.layarMasuk.hidden) return;
      tampilkanAlbum();
    } else if (st.layar === 'isi' || st.layar === 'lihat') {
      tutupPenampilTampilan();
      const a = albums.find((x) => x.id === st.albumId) || albumAktif;
      if (a) tampilkanIsi(a); else tampilkanAlbum();
      if (st.layar === 'lihat') history.back();
    }
  });

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (!el.dialog.hidden) el.dialogBatal.click();
      else if (!el.lembar.hidden) tutupLembar();
      else if (!$('lembarAi').hidden) $('lembarAi').hidden = true;
      else if (!el.penampil.hidden) history.back();
      else if (modePilih) keluarModePilih();
    } else if (!el.penampil.hidden && el.dialog.hidden && el.lembar.hidden && $('lembarAi').hidden &&
      !/^(INPUT|TEXTAREA|SELECT)$/.test((ev.target && ev.target.tagName) || '')) {
      if (ev.key === 'ArrowLeft') geserPenampil(-1);
      if (ev.key === 'ArrowRight') geserPenampil(1);
    }
  });

  el.tombolTambah.addEventListener('click', tambahAlbum);
  el.tombolMuatUlang.addEventListener('click', muatAlbum);
  el.tombolMenuApp.addEventListener('click', menuAplikasi);
  el.inputCari.addEventListener('input', gambarAlbum);
  $('tombolKembali').addEventListener('click', () => history.back());
  $('tombolMuatIsi').addEventListener('click', muatIsi);
  $('tombolMenuIsi').addEventListener('click', menuIsiAlbum);
  $('tombolTambahIsi').addEventListener('click', menuTambahIsi);
  el.inputCariIsi.addEventListener('input', gambarIsi);

  /* =============================== Mulai =============================== */

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  history.replaceState({ layar: 'album' }, '');
  if (apiUrl() && localStorage.getItem(KUNCI.kode)) tampilkanAlbum();
  else tampilkanMasuk();
})();
