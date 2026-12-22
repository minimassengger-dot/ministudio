/* MiniStudio — frontend (tahap 3: album + ambil foto/video + isi album + bagikan) */
(function () {
  'use strict';

  const VERSI = '3.1.0';
  const KUNCI = { kode: 'ms_kode', url: 'ms_url', album: 'ms_album_cache', folder: 'ms_folder_url', kualitas: 'ms_kualitas' };
  const POTONGAN_UNGGAH = 4 * 1024 * 1024;   // kelipatan 256 KB (syarat Drive)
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
      isi = data;
      a.jumlah = isi.length;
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
      }
      const c = document.createElement('div');
      c.className = 'centang';
      c.innerHTML = SVG_CENTANG;
      kotak.appendChild(c);

      kotak.addEventListener('click', () => {
        if (modePilih) togglePilih(item.id);
        else bukaPenampil(item.id);
      });
      tekanLama(kotak, () => {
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
    if (dipilih.size === tampil.length) dipilih.clear(); else tampil.forEach((i) => dipilih.add(i.id));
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
    $('tombolSebelum').hidden = indexLihat <= 0;
    $('tombolSesudah').hidden = indexLihat >= isi.length - 1;

    const v = el.penampilIsi.querySelector('video');
    if (v) v.pause();
    el.penampilIsi.innerHTML = '';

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

  function bukaMenuBagi(files, items, cobaLangsung) {
    let data = null;
    try {
      if (bisaBagiFile() && navigator.canShare({ files: files })) data = { files: files };
    } catch (e) { data = null; }
    if (data) {
      navigator.share(data).then(() => {
        if (modePilih) keluarModePilih();
      }).catch((e) => {
        if (e && e.name === 'AbortError') return;          // dibatalkan pengguna
        if (e && e.name === 'NotAllowedError') {
          if (cobaLangsung) return mintaBagikan(files, items);
          return toast('Tekan Bagikan sekali lagi.', true);
        }
        cadanganUnduh(files);
      });
      return;
    }
    cadanganUnduh(files);
  }

  /** Perangkat tidak mendukung berbagi file: unduh dulu, kirim manual dari WhatsApp. */
  function cadanganUnduh(files) {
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
    toast('Perangkat ini belum bisa membagikan langsung. File diunduh ke folder Download, lalu kirim dari WhatsApp.', true);
  }

  $('tombolHapusSatu').addEventListener('click', () => { const it = isi[indexLihat]; if (it) hapusItem([it.id]); });
  $('tombolPindahSatu').addEventListener('click', () => { const it = isi[indexLihat]; if (it) pindahAtauSalin([it.id]); });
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

  const antrian = [];
  let sedangUnggah = false;
  let jumlahSelesai = 0, jumlahGagal = 0;

  function antreUnggah(files, album, dariKamera) {
    files.forEach((file) => {
      const baris = buatBarisUnggah(file);
      antrian.push({ file: file, album: album, dariKamera: dariKamera, baris: baris });
    });
    el.panelUnggah.hidden = false;
    el.tombolTutupUnggah.hidden = true;
    perbaruiJudulUnggah();
    if (!sedangUnggah) prosesAntrian();
  }

  function buatBarisUnggah(file) {
    const b = document.createElement('div');
    b.className = 'unggah-baris';
    const ikon = document.createElement('div');
    ikon.className = 'unggah-ikon';
    const teks = document.createElement('div');
    teks.className = 'unggah-teks';
    const n = document.createElement('div');
    n.className = 'n';
    n.textContent = file.name || 'file';
    const s = document.createElement('div');
    s.className = 's';
    s.textContent = 'Menunggu…';
    const bar = document.createElement('div');
    bar.className = 'unggah-bar';
    bar.innerHTML = '<span></span>';
    teks.append(n, s, bar);
    b.append(ikon, teks);
    el.unggahDaftar.appendChild(b);
    return {
      el: b,
      status: (t, gagal) => { s.textContent = t; s.classList.toggle('gagal', !!gagal); },
      progres: (p) => { bar.firstChild.style.width = Math.round(p * 100) + '%'; },
      thumb: (src) => { const img = document.createElement('img'); img.src = src; img.alt = ''; ikon.replaceWith(img); },
      nama: (t) => { n.textContent = t; }
    };
  }

  function perbaruiJudulUnggah() {
    const total = jumlahSelesai + jumlahGagal + antrian.length + (sedangUnggah ? 1 : 0);
    if (sedangUnggah || antrian.length) {
      el.unggahJudul.textContent = 'Mengunggah ' + Math.min(total, jumlahSelesai + jumlahGagal + 1) + ' dari ' + total + '…';
    } else {
      el.unggahJudul.textContent = jumlahGagal
        ? jumlahSelesai + ' berhasil, ' + jumlahGagal + ' gagal'
        : jumlahSelesai + ' file berhasil diunggah';
    }
  }

  async function prosesAntrian() {
    sedangUnggah = true;
    while (antrian.length) {
      const tugas = antrian.shift();
      perbaruiJudulUnggah();
      try {
        await unggahSatu(tugas);
        jumlahSelesai++;
      } catch (e) {
        jumlahGagal++;
        tugas.baris.status(e.message || 'Gagal', true);
        if (e.kodeSalah) { tanganiError(e); antrian.length = 0; }
      }
    }
    sedangUnggah = false;
    perbaruiJudulUnggah();
    el.tombolTutupUnggah.hidden = false;
    if (!jumlahGagal) {
      setTimeout(() => { if (!sedangUnggah) tutupPanelUnggah(); }, 3000);
    }
  }

  function tutupPanelUnggah() {
    el.panelUnggah.hidden = true;
    el.unggahDaftar.innerHTML = '';
    jumlahSelesai = jumlahGagal = 0;
  }
  el.tombolTutupUnggah.addEventListener('click', tutupPanelUnggah);

  async function unggahSatu(tugas) {
    const b = tugas.baris;
    b.status('Menyiapkan…');
    const siap = await siapkanFile(tugas.file, tugas.dariKamera);
    if (siap.thumb) b.thumb(siap.thumb);
    b.nama(siap.nama);

    const blob = siap.blob;
    const total = blob.size;
    b.status('Mengunggah 0%');
    const mulaiRes = await api('mulaiUnggah', {
      albumId: tugas.album.id, nama: siap.nama, mime: siap.mime, ukuran: total
    }, { diam: true });

    let mulai = 0;
    let hasil = null;
    while (mulai < total) {
      const potong = blob.slice(mulai, Math.min(total, mulai + POTONGAN_UNGGAH));
      const data = await blobKeBase64(potong);
      const terakhir = mulai + potong.size >= total;
      const kirim = {
        sesi: mulaiRes.sesi, data: data, mulai: mulai, total: total, mime: siap.mime,
        albumId: tugas.album.id, nama: siap.nama
      };
      if (terakhir) kirim.thumb = siap.thumb || '';
      hasil = await cobaUlang(() => api('kirimPotongan', kirim, { diam: true }), 3);
      mulai += potong.size;
      b.progres(mulai / total);
      b.status(terakhir ? 'Menyimpan…' : 'Mengunggah ' + Math.round(mulai / total * 100) + '%');
    }
    if (!hasil || !hasil.selesai) throw new Error('Unggahan belum selesai di Drive. Coba lagi.');
    b.status('Selesai · ' + formatUkuran(total));
    b.progres(1);

    const item = hasil.item;
    const album = albums.find((a) => a.id === tugas.album.id) || tugas.album;
    album.jumlah = (album.jumlah || 0) + 1;
    if (item.thumb) album.sampul = item.thumb;
    simpanCache();
    simpanMemori(item.id, blob);
    tulisDisk(item.id, blob);
    if (albumAktif && albumAktif.id === item.albumId) {
      isi.unshift(item);
      gambarIsi();
    }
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
    } else if (jenis === 'video') {
      thumb = await thumbVideo(file).catch(() => '');
    }

    if (dariKamera || !nama || /^(image|video|photo|IMG|VID)?[-_ ]?\d*\.(jpe?g|png|mp4|webm|3gp|mov)$/i.test(nama) && nama.length < 12) {
      const ext = (nama.split('.').pop() || '').toLowerCase();
      nama = (jenis === 'video' ? 'Video ' : jenis === 'foto' ? 'Foto ' : 'File ') + capWaktu() + '.' + (ext && ext.length <= 4 && nama.includes('.') ? ext : ekstensiDariMime(outMime));
    }
    return { blob: blob, mime: outMime || 'application/octet-stream', nama: nama, thumb: thumb };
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
    if (sedangUnggah || antrian.length) { e.preventDefault(); e.returnValue = ''; }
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
      else if (!el.penampil.hidden) history.back();
      else if (modePilih) keluarModePilih();
    } else if (!el.penampil.hidden && el.dialog.hidden && el.lembar.hidden) {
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
