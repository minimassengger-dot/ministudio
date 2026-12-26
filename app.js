/* MiniStudio — frontend (album, foto/video, bagikan, PDF, kirim ke AI) */
(function () {
  'use strict';

  const VERSI = '6.4.1';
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
  const SVG_MUSIK = '<svg viewBox="0 0 24 24"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>';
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

  let bukaSetelahMuat = null;

  async function muatIsi() {
    const a = albumAktif;
    if (!a) return;
    try {
      const data = rapikanJenis(await api('daftarIsi', { albumId: a.id }));
      if (albumAktif !== a) return;
      isi = itemTertunda(a.id).concat(data);
      a.jumlah = data.length;
      simpanCache();
      gambarIsi();
      if (bukaSetelahMuat) {
        const id = bukaSetelahMuat;
        bukaSetelahMuat = null;
        if (isi.some((i) => i.id === id)) bukaPenampil(id);
      }
    } catch (e) {
      tanganiError(e);
      if (albumAktif === a) gambarIsi();
    }
  }

  // Jenis dari mime. Server versi lama menandai audio sebagai 'file'.
  function jenisDariMime(mime) {
    mime = String(mime || '');
    return mime.indexOf('image/') === 0 ? 'foto' : mime.indexOf('video/') === 0 ? 'video' : mime.indexOf('audio/') === 0 ? 'audio' : mime === 'application/pdf' ? 'pdf' : 'file';
  }
  function rapikanJenis(daftar) {
    daftar.forEach((i) => { if (i.jenis === 'file' && String(i.mime || '').indexOf('audio/') === 0) i.jenis = 'audio'; });
    return daftar;
  }

  function isiTampil() {
    const q = el.inputCariIsi.value.trim().toLowerCase();
    if (!q) return isi;
    const kata = q.split(/\s+/);
    return isi.filter((i) => {
      const t = [i.nama, i.produk, i.label, i.catatan, i.harga].join(' ').toLowerCase();
      return kata.every((k) => t.includes(k));
    });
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
        kotak.innerHTML = item.jenis === 'video' ? SVG_VIDEO : item.jenis === 'foto' ? SVG_ALBUM : item.jenis === 'audio' ? SVG_MUSIK : SVG_FILE;
        if (item.jenis === 'audio') kotak.classList.add('audio');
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
      } else if (item.jenis === 'audio') {
        const l = document.createElement('div');
        l.className = 'lencana audio';
        l.textContent = 'Audio';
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
      if (item.harga !== '' && item.harga !== undefined && item.harga !== null && !item.pending) {
        const h = document.createElement('div');
        h.className = 'lencana-harga';
        h.textContent = rupiahPendek(item.harga);
        kotak.appendChild(h);
      }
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
    el.penampilIsi.querySelectorAll('video, audio').forEach((m) => m.pause());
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
    tampilkanProduk(item);
    $('tombolAiSatu').hidden = $('tombolEditSatu').hidden = item.jenis !== 'foto';
    $('tombolSebelum').hidden = indexLihat <= 0;
    $('tombolSesudah').hidden = indexLihat >= isi.length - 1;

    const v = el.penampilIsi.querySelector('video');
    if (v) v.pause();
    el.penampilIsi.innerHTML = '';

    if (item.jenis === 'pdf') return tampilkanPdf(item, token);
    if (item.jenis !== 'foto' && item.jenis !== 'video' && item.jenis !== 'audio') {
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
      muat.innerHTML = '<p>Membuka ' + ({ video: 'video', audio: 'audio' }[item.jenis] || 'foto') + '…</p><div class="bar"><span></span></div>';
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
      if (item.jenis === 'audio') {
        const box = document.createElement('div');
        box.className = 'pemutar-audio';
        box.innerHTML = SVG_MUSIK;
        const nm = document.createElement('p');
        nm.textContent = item.nama.replace(/\.[^.]+$/, '');
        const au = document.createElement('audio');
        au.src = f.url;
        au.controls = true;
        au.autoplay = true;
        // Lagu selesai: lanjut ke audio berikutnya di album.
        au.addEventListener('ended', () => {
          const n = isi[indexLihat + 1];
          if (n && n.jenis === 'audio' && !el.penampil.hidden) geserPenampil(1);
        });
        box.append(nm, au);
        el.penampilIsi.appendChild(box);
      } else if (item.jenis === 'video') {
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
    siapkanCekProdukPdf(pdfItems);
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
    const pakaiProduk = !!($('pdfProduk') && $('pdfProduk').checked && !$('pdfProduk').disabled);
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
        const barisProduk = pakaiProduk ? teksProdukPdf(items[i]) : '';
        const teksBawah = [barisProduk, pakaiCatatan ? (items[i].catatan || '').trim() : ''].filter(Boolean).join('\n');
        if (teksBawah) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(10);
          catatanBaris = doc.splitTextToSize(teksPdf(teksBawah).trim(), W - 2 * M);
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
      info: 'Qwen bisa mengedit gambar dan menjawab dengan teks. Qwen tidak muncul di menu Share? Pakai "Cara cepat" di bawah tombol Kirim.' },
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
    $('tombolBukaAi').textContent = 'Cara cepat: simpan foto + buka ' + ai.nama;
    $('tombolBukaAi').classList.toggle('sorot', elAi.pilih.value === 'qwen');
    const langsung = aiLangsung(elAi.pilih.value);
    $('aiLangsung').checked = langsung;
    $('aiLangsungTeks').textContent = 'Langsung buka ' + ai.nama + ' (tanpa menu Share)';
    $('tombolKirimAi').textContent = langsung ? 'Buka ' + ai.nama + ' sekarang' : 'Kirim ke AI';
    $('tombolBukaAi').hidden = langsung;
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

  // Pilihan "langsung buka" disimpan per AI. Qwen tidak muncul di menu Share, jadi bawaannya langsung.
  function aiLangsung(kunci) {
    let s = {};
    try { s = JSON.parse(localStorage.getItem('ms_ai_langsung') || '{}'); } catch (e) { s = {}; }
    return kunci in s ? !!s[kunci] : kunci === 'qwen';
  }
  $('aiLangsung').addEventListener('change', () => {
    let s = {};
    try { s = JSON.parse(localStorage.getItem('ms_ai_langsung') || '{}'); } catch (e) { s = {}; }
    s[elAi.pilih.value] = $('aiLangsung').checked;
    localStorage.setItem('ms_ai_langsung', JSON.stringify(s));
    perbaruiInfoAi();
  });

  function kirimKeAi() {
    if (aiLangsung(elAi.pilih.value)) return caraCepatAi();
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
  $('tombolBukaAi').addEventListener('click', caraCepatAi);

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
    const files = Array.from(input.files || []).filter((f) => (f.type || tebakMime(f.name)).indexOf('image/') === 0);
    input.value = '';
    if (!files.length) return toast('Pilih file gambar hasil AI.', true);
    if (!itemAi) return;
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

  /* ====================== Cara cepat buka aplikasi AI ====================== */
  // Untuk AI yang tidak muncul di menu Share (misalnya Qwen): foto disimpan ke HP,
  // perintah disalin, lalu aplikasinya dibuka. Di aplikasi AI: tambah foto → pilih
  // foto terbaru → tempel perintah.
  const PAKET_AI = { claude: 'com.anthropic.claude', qwen: 'ai.qwenlm.chat.android', grok: 'ai.x.grok', chatgpt: 'com.openai.chatgpt' };

  function bukaAplikasiAi(kunci) {
    const ai = AI[kunci] || AI.chatgpt;
    if (/Android/i.test(navigator.userAgent) && PAKET_AI[kunci]) {
      location.href = 'intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=' +
        PAKET_AI[kunci] + ';S.browser_fallback_url=' + encodeURIComponent(ai.url) + ';end';
    } else {
      window.open(ai.url, '_blank', 'noopener');
    }
  }

  function simpanKeHp(nama, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nama;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function caraCepatAi() {
    const item = itemAi;
    if (!item) return;
    const kunci = elAi.pilih.value;
    const ai = AI[kunci] || AI.chatgpt;
    const teks = elAi.teks.value.trim();
    if (teks.includes('[tulis')) { elAi.teks.focus(); return toast('Ganti bagian [tulis …] dengan yang Anda maksud.', true); }
    const jalan = (blob) => {
      if (teks) salinTeks(teks);
      simpanKeHp(item.nama, blob);
      elAi.kotakHasil.classList.add('sorot');
      setTimeout(() => bukaAplikasiAi(kunci), 350);
      toast('Foto disimpan dan perintah disalin. Di ' + ai.nama + ': tekan + → pilih foto paling atas → tekan lama kolom chat → Tempel → Kirim.');
    };
    const siap = cacheFile.get(item.id);
    if (siap) return jalan(siap.blob);
    toast('Menyiapkan foto…');
    ambilFile(item).then((f) => {
      el.toast.hidden = true;
      minta({ judul: 'Foto siap', teks: 'Tekan Lanjut untuk menyimpan foto dan membuka ' + ai.nama + '.', ok: 'Lanjut' },
        async () => { jalan(f.blob); });
    }).catch(tanganiError);
  }

  /* ============================ Data produk ============================ */

  function rupiah(n) {
    if (n === '' || n === null || n === undefined || isNaN(Number(n))) return '';
    return 'Rp ' + Number(n).toLocaleString('id-ID');
  }
  function rupiahPendek(n) {
    n = Number(n) || 0;
    if (n >= 1e6) return (Math.round(n / 1e5) / 10).toString().replace('.', ',') + 'jt';
    if (n >= 1000) return (Math.round(n / 100) / 10).toString().replace('.', ',').replace(/,0$/, '') + 'rb';
    return String(n);
  }
  function angkaSaja(t) { return String(t || '').replace(/[^0-9]/g, ''); }
  function adaHarga(it) { return it && it.harga !== '' && it.harga !== undefined && it.harga !== null; }

  function teksProdukPdf(it) {
    const bagian = [];
    if ((it.produk || '').trim()) bagian.push(it.produk.trim());
    if (adaHarga(it)) bagian.push(rupiah(it.harga));
    return bagian.join(' - ');
  }

  function siapkanCekProdukPdf(items) {
    let lab = $('pdfProduk') && $('pdfProduk').parentElement;
    if (!lab) {
      lab = document.createElement('label');
      lab.className = 'centang-baris';
      lab.innerHTML = '<input type="checkbox" id="pdfProduk"> <span>Cetak nama &amp; harga produk di bawah gambar</span>';
      $('pdfCatatan').parentElement.after(lab);
    }
    const ada = items.some((i) => (i.produk || '').trim() || adaHarga(i));
    $('pdfProduk').disabled = !ada;
    $('pdfProduk').checked = ada;
    lab.classList.toggle('mati', !ada);
  }

  function tampilkanProduk(item) {
    const box = $('penampilProduk');
    const ada = item && ((item.produk || '').trim() || adaHarga(item) || (item.stok !== '' && item.stok !== undefined) || (item.label || '').trim());
    box.hidden = !ada;
    box.innerHTML = '';
    if (!ada) return;
    if ((item.produk || '').trim()) { const b = document.createElement('b'); b.textContent = item.produk; box.appendChild(b); }
    if (adaHarga(item)) { const h = document.createElement('span'); h.className = 'harga'; h.textContent = rupiah(item.harga); box.appendChild(h); }
    if (item.stok !== '' && item.stok !== undefined && item.stok !== null) {
      const st = document.createElement('span'); st.textContent = 'Stok ' + item.stok; box.appendChild(st);
    }
    String(item.label || '').split(',').map((x) => x.trim()).filter(Boolean).forEach((l) => {
      const c = document.createElement('span'); c.className = 'chip'; c.textContent = l; box.appendChild(c);
    });
  }

  let itemProduk = null;
  function bukaProduk(item) {
    if (!item) return;
    if (item.pending) return toast('Tunggu sampai unggahan selesai.');
    itemProduk = item;
    $('prThumb').src = item.thumb || '';
    $('prNamaFile').textContent = item.nama;
    $('prNama').value = item.produk || '';
    $('prHarga').value = adaHarga(item) ? Number(item.harga).toLocaleString('id-ID') : '';
    $('prStok').value = item.stok === '' || item.stok === undefined || item.stok === null ? '' : item.stok;
    $('prLabel').value = item.label || '';
    $('prError').textContent = '';
    gambarSaranLabel();
    $('lembarProduk').hidden = false;
    setTimeout(() => $('prNama').focus(), 60);
  }
  function labelTerakhir() {
    try { return JSON.parse(localStorage.getItem('ms_label') || '[]'); } catch (e) { return []; }
  }
  function gambarSaranLabel() {
    const sudah = $('prLabel').value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    const semua = [];
    labelTerakhir().concat(isi.map((i) => i.label || '').join(',').split(',')).forEach((l) => {
      l = String(l).trim();
      if (l && !semua.some((x) => x.toLowerCase() === l.toLowerCase())) semua.push(l);
    });
    const box = $('prSaranLabel');
    box.innerHTML = '';
    semua.filter((l) => !sudah.includes(l.toLowerCase())).slice(0, 10).forEach((l) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = '+ ' + l;
      b.addEventListener('click', () => {
        const v = $('prLabel').value.trim().replace(/,\s*$/, '');
        $('prLabel').value = (v ? v + ', ' : '') + l;
        gambarSaranLabel();
      });
      box.appendChild(b);
    });
  }
  $('prLabel').addEventListener('input', gambarSaranLabel);
  $('prHarga').addEventListener('input', () => {
    const a = angkaSaja($('prHarga').value);
    $('prHarga').value = a ? Number(a).toLocaleString('id-ID') : '';
  });
  $('prTutup').addEventListener('click', () => { $('lembarProduk').hidden = true; });
  $('lembarProduk').addEventListener('click', (ev) => { if (ev.target === $('lembarProduk')) $('lembarProduk').hidden = true; });
  $('formProduk').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const item = itemProduk;
    if (!item) return;
    const b = $('prSimpan');
    b.disabled = true;
    $('prError').textContent = '';
    try {
      const hasil = await api('simpanProduk', {
        id: item.id, produk: $('prNama').value, harga: angkaSaja($('prHarga').value), stok: $('prStok').value, label: $('prLabel').value
      });
      Object.assign(item, { produk: hasil.produk, harga: hasil.harga, stok: hasil.stok, label: hasil.label });
      const baru = String(hasil.label || '').split(',').map((x) => x.trim()).filter(Boolean);
      localStorage.setItem('ms_label', JSON.stringify(baru.concat(labelTerakhir().filter((x) => !baru.includes(x))).slice(0, 30)));
      $('lembarProduk').hidden = true;
      if (!el.penampil.hidden && isi[indexLihat] === item) tampilkanProduk(item);
      gambarIsi();
      toast('Data produk tersimpan.');
    } catch (e) {
      if (e.kodeSalah) { $('lembarProduk').hidden = true; return tanganiError(e); }
      $('prError').textContent = e.message;
    } finally {
      b.disabled = false;
    }
  });

  /* ----- cari di semua album ----- */

  let timerCari = null, nomorCari = 0;
  function jadwalCariSemua() {
    clearTimeout(timerCari);
    const q = el.inputCari.value.trim();
    if (q.length < 2) { $('hasilCari').hidden = true; return; }
    timerCari = setTimeout(() => cariSemua(q), 450);
  }
  async function cariSemua(q) {
    const nomor = ++nomorCari;
    try {
      const hasil = rapikanJenis(await api('cariSemua', { q: q }));
      if (nomor !== nomorCari || el.inputCari.value.trim() !== q) return;
      $('hasilCari').hidden = false;
      $('hasilCariJudul').textContent = hasil.length ? hasil.length + (hasil.length >= 60 ? '+' : '') + ' foto cocok di semua album' : 'Tidak ada foto yang cocok';
      const grid = $('hasilCariGrid');
      grid.innerHTML = '';
      hasil.forEach((it) => {
        const k = document.createElement('div');
        k.className = 'isi';
        if (it.thumb) { const img = document.createElement('img'); img.src = it.thumb; img.alt = ''; img.loading = 'lazy'; k.appendChild(img); }
        else k.innerHTML = it.jenis === 'video' ? SVG_VIDEO : it.jenis === 'audio' ? SVG_MUSIK : SVG_FILE;
        if (adaHarga(it)) { const h = document.createElement('div'); h.className = 'lencana-harga'; h.textContent = rupiahPendek(it.harga); k.appendChild(h); }
        const l = document.createElement('div');
        l.className = 'lencana-album';
        l.textContent = (it.produk || it.nama) + ' · ' + it.albumNama;
        k.appendChild(l);
        k.addEventListener('click', () => {
          const a = albums.find((x) => x.id === it.albumId);
          if (!a) return toast('Album tidak ditemukan. Muat ulang daftar.');
          bukaSetelahMuat = it.id;
          if (albumAktif && albumAktif.id === a.id) { albumAktif = null; }
          bukaAlbum(a);
        });
        grid.appendChild(k);
      });
    } catch (e) {
      if (nomor === nomorCari) tanganiError(e);
    }
  }

  /* ============================ Menu Lainnya ============================ */

  $('tombolLainnyaSatu').addEventListener('click', () => {
    const it = isi[indexLihat];
    if (!it) return;
    const daftar = [
      { teks: 'Simpan ke HP', aksi: () => $('tombolUnduh').click() },
      { teks: 'Pindah / salin ke album lain', aksi: () => $('tombolPindahSatu').click() }
    ];
    if (it.jenis === 'foto') daftar.push({ teks: 'Pasang harga & watermark', aksi: () => bukaCap([it]) });
    daftar.push({ teks: 'Hapus', bahaya: true, aksi: () => $('tombolHapusSatu').click() });
    bukaLembar(it.nama, daftar);
  });
  $('tombolProdukSatu').addEventListener('click', () => bukaProduk(isi[indexLihat]));
  $('tombolEditSatu').addEventListener('click', () => bukaEditor(isi[indexLihat]));

  /* ============================== Editor foto ============================== */

  const ed = {
    el: $('editor'), kanvas: $('edKanvas'), panel: $('edPanel'),
    item: null, base: null, filter: { terang: 100, kontras: 100, saturasi: 100 },
    anot: [], riwayat: [], alat: '', warna: '#ef4444', tebal: 6, ukuranTeks: 6, latarTeks: true,
    crop: null, rasio: 0, tarik: null, aturKotor: false, berubah: false
  };
  const WARNA_ED = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ffffff', '#111111'];
  const UKURAN_KERJA = 2560;

  /* ===================== Latar putih (hapus latar di HP) ===================== */
  // Model ISNet (Apache 2.0, dikompres uint8) dijalankan dengan onnxruntime-web (MIT) di browser.
  // File model dipecah 2 (isnet-1.bin, isnet-2.bin) supaya bisa diunggah lewat web GitHub.
  const lt = { aktif: false, siap: null, c1024: null, mask: null, px: null, garis: [], mode: 'hapus', kuas: 30, tol: 28, ambang: 15, warna: '#ffffff', otomatis: false, sibuk: false };
  let ortSesi = null;

  function muatSkripOrt() {
    if (window.ort) return Promise.resolve(window.ort);
    return new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = 'ort.wasm.min.js?v=1.31.1';
      sc.onload = () => (window.ort ? resolve(window.ort) : reject(new Error('Mesin hapus latar tidak termuat.')));
      sc.onerror = () => reject(new Error('File ort.wasm.min.js belum ada di GitHub.'));
      document.head.appendChild(sc);
    });
  }
  async function ambilDenganProgres(url, onByte) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('File ' + url + ' belum ada di GitHub.');
    if (!res.body || !res.body.getReader) { const b = new Uint8Array(await res.arrayBuffer()); onByte(b.length); return b; }
    const r = res.body.getReader(), bagian = [];
    let n = 0;
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      bagian.push(value); n += value.length; onByte(value.length);
    }
    const out = new Uint8Array(n);
    let o = 0;
    bagian.forEach((b) => { out.set(b, o); o += b.length; });
    return out;
  }
  async function siapkanModelLatar(status) {
    if (ortSesi) return ortSesi;
    const ort = await muatSkripOrt();
    ort.env.wasm.wasmPaths = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
    ort.env.wasm.numThreads = 1;
    // Model dan mesin dipecah kecil-kecil supaya bisa diunggah lewat web GitHub.
    const MODEL = ['isnet-1.bin', 'isnet-2.bin', 'isnet-3.bin', 'isnet-4.bin', 'isnet-5.bin'];
    const MESIN = ['ort-wasm-1.bin', 'ort-wasm-2.bin'];
    const TOTAL = 46360717 + 14848852;
    let dapat = 0;
    const lapor = (n) => { dapat += n; status('Mengunduh model (sekali saja)… ' + Math.min(99, Math.round(dapat / TOTAL * 100)) + '%'); };
    status('Mengunduh model (sekali saja)… 0%');
    const gabung = (daftar) => {
      const out = new Uint8Array(daftar.reduce((n, x) => n + x.length, 0));
      let o = 0;
      daftar.forEach((x) => { out.set(x, o); o += x.length; });
      return out;
    };
    const bagian = await Promise.all(MODEL.concat(MESIN).map((f) => ambilDenganProgres(f, lapor)));
    const model = gabung(bagian.slice(0, MODEL.length));
    ort.env.wasm.wasmBinary = gabung(bagian.slice(MODEL.length)).buffer;
    status('Menyiapkan mesin…');
    ortSesi = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    return ortSesi;
  }

  function ukuranMask() {
    const W = ed.base.width, H = ed.base.height, k = Math.min(1, 1600 / Math.max(W, H));
    return { w: Math.max(1, Math.round(W * k)), h: Math.max(1, Math.round(H * k)), k: k };
  }
  function mulaiLatar() {
    const u = ukuranMask();
    lt.aktif = true; lt.garis = []; lt.otomatis = false; lt.c1024 = null; lt.pesan = '';
    lt.mask = document.createElement('canvas'); lt.mask.width = u.w; lt.mask.height = u.h;
    const kecil = document.createElement('canvas'); kecil.width = u.w; kecil.height = u.h;
    const kc = kecil.getContext('2d');
    kc.drawImage(ed.base, 0, 0, u.w, u.h);
    lt.px = kc.getImageData(0, 0, u.w, u.h);
    bangunMask();
  }

  /** Mask dasar (semua objek, atau hasil model + ambang tepi), lalu ulangi semua coretan kuas/ketuk. */
  function bangunMask() {
    const m = lt.mask, ctx = m.getContext('2d');
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, m.width, m.height);
    if (lt.raw) {
      const c = lt.c1024 || (lt.c1024 = document.createElement('canvas'));
      c.width = 1024; c.height = 1024;
      const cc = c.getContext('2d');
      const img = cc.createImageData(1024, 1024);
      const t = lt.ambang / 100, w = 0.55;
      for (let i = 0; i < lt.raw.length; i++) {
        const v = Math.max(0, Math.min(1, (lt.raw[i] - t) / w));
        img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
        img.data[i * 4 + 3] = Math.round(v * 255);
      }
      cc.putImageData(img, 0, 0);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(c, 0, 0, m.width, m.height);
    } else {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, m.width, m.height);
    }
    lt.garis.forEach((g) => terapkanGaris(ctx, g));
  }
  function terapkanGaris(ctx, g) {
    if (g.t === 'isi') return isiLatar(ctx, g);
    ctx.save();
    ctx.globalCompositeOperation = g.t === 'hapus' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = ctx.fillStyle = '#fff';
    ctx.lineWidth = g.r * 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    g.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    if (g.pts.length === 1) ctx.lineTo(g.pts[0][0] + 0.1, g.pts[0][1]);
    ctx.stroke();
    ctx.restore();
  }
  /** Ketuk latar: warna serupa yang tersambung dengan titik ketuk dijadikan latar. */
  function isiLatar(ctx, g) {
    const W = lt.mask.width, H = lt.mask.height, d = lt.px.data;
    const x0 = Math.round(g.x), y0 = Math.round(g.y);
    if (x0 < 0 || y0 < 0 || x0 >= W || y0 >= H) return;
    const i0 = (y0 * W + x0) * 4, r0 = d[i0], g0 = d[i0 + 1], b0 = d[i0 + 2];
    const tol2 = g.tol * g.tol * 3;
    const tanda = new Uint8Array(W * H), tumpuk = [y0 * W + x0];
    tanda[y0 * W + x0] = 1;
    while (tumpuk.length) {
      const p = tumpuk.pop(), x = p % W, y = (p - x) / W;
      const tetangga = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
      for (const q of tetangga) {
        if (q < 0 || tanda[q]) continue;
        const j = q * 4, dr = d[j] - r0, dg = d[j + 1] - g0, db = d[j + 2] - b0;
        if (dr * dr + dg * dg + db * db <= tol2) { tanda[q] = 1; tumpuk.push(q); }
      }
    }
    const img = ctx.getImageData(0, 0, W, H), a = img.data;
    for (let p = 0; p < tanda.length; p++) {
      if (!tanda[p]) continue;
      a[p * 4 + 3] = 0;
      // lebarkan 1 px supaya tidak ada garis tepi warna latar lama
      const x = p % W;
      if (x > 0) a[(p - 1) * 4 + 3] = Math.min(a[(p - 1) * 4 + 3], 90);
      if (x < W - 1) a[(p + 1) * 4 + 3] = Math.min(a[(p + 1) * 4 + 3], 90);
      if (p >= W) a[(p - W) * 4 + 3] = Math.min(a[(p - W) * 4 + 3], 90);
      if (p + W < tanda.length) a[(p + W) * 4 + 3] = Math.min(a[(p + W) * 4 + 3], 90);
    }
    ctx.putImageData(img, 0, 0);
  }

  /** Bersihkan hasil model: buang bintik kecil yang jauh dari objek utama. */
  function bersihkanMask(o) {
    const N = 1024, fg = new Uint8Array(N * N);
    for (let i = 0; i < o.length; i++) fg[i] = o[i] > 0.5 ? 1 : 0;
    const label = new Int32Array(N * N), ukuran = [0];
    let n = 0;
    for (let s = 0; s < fg.length; s++) {
      if (!fg[s] || label[s]) continue;
      n++; let jml = 0; const st = [s]; label[s] = n;
      while (st.length) {
        const p = st.pop(); jml++;
        const x = p % N;
        const tt = [x > 0 ? p - 1 : -1, x < N - 1 ? p + 1 : -1, p - N, p + N];
        for (const q of tt) if (q >= 0 && q < fg.length && fg[q] && !label[q]) { label[q] = n; st.push(q); }
      }
      ukuran.push(jml);
    }
    const maks = Math.max.apply(null, ukuran);
    const simpan = new Uint8Array(N * N);
    for (let i = 0; i < label.length; i++) if (label[i] && ukuran[label[i]] >= 0.02 * maks) simpan[i] = 1;
    // daerah dekat objek (12 px) boleh tetap semi-transparan, sisanya dibuang
    const R = 12, ii = new Int32Array((N + 1) * (N + 1));
    for (let y = 0; y < N; y++) {
      let baris = 0;
      for (let x = 0; x < N; x++) { baris += simpan[y * N + x]; ii[(y + 1) * (N + 1) + x + 1] = ii[y * (N + 1) + x + 1] + baris; }
    }
    for (let y = 0; y < N; y++) {
      const y1 = Math.max(0, y - R), y2 = Math.min(N, y + R + 1);
      for (let x = 0; x < N; x++) {
        const x1 = Math.max(0, x - R), x2 = Math.min(N, x + R + 1);
        const s = ii[y2 * (N + 1) + x2] - ii[y1 * (N + 1) + x2] - ii[y2 * (N + 1) + x1] + ii[y1 * (N + 1) + x1];
        if (!s) o[y * N + x] = 0;
      }
    }
    return o;
  }

  async function latarOtomatis(status) {
    if (lt.sibuk) return;
    lt.sibuk = true;
    try {
      const sesi = await siapkanModelLatar(status);
      status('Memisahkan objek dari latar… (bisa 10–40 detik di HP)');
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
      const N = 1024, c = document.createElement('canvas');
      c.width = N; c.height = N;
      const cc = c.getContext('2d');
      cc.imageSmoothingQuality = 'high';
      cc.drawImage(ed.base, 0, 0, N, N);
      const d = cc.getImageData(0, 0, N, N).data, inp = new Float32Array(3 * N * N);
      for (let i = 0, j = 0; i < N * N; i++, j += 4) {
        inp[i] = d[j] / 255 - 0.5; inp[i + N * N] = d[j + 1] / 255 - 0.5; inp[i + 2 * N * N] = d[j + 2] / 255 - 0.5;
      }
      const t = new window.ort.Tensor('float32', inp, [1, 3, N, N]);
      const hasil = await sesi.run({ [sesi.inputNames[0]]: t });
      const o = Float32Array.from(hasil[sesi.outputNames[0]].data);
      let mn = Infinity, mx = -Infinity;
      for (let i = 0; i < o.length; i++) { if (o[i] < mn) mn = o[i]; if (o[i] > mx) mx = o[i]; }
      for (let i = 0; i < o.length; i++) o[i] = (o[i] - mn) / (mx - mn || 1);
      lt.raw = bersihkanMask(o);
      lt.otomatis = true;
      bangunMask();
      status('Selesai. Rapikan dengan kuas kalau ada yang kurang pas, lalu tekan Terapkan.');
    } catch (e) {
      console.error(e);
      status('Gagal: ' + (e && e.message ? e.message : e) + '. Pakai "Ketuk latar" atau kuas.');
    } finally {
      lt.sibuk = false;
      gambarEditor();
    }
  }

  /** Gambar foto dengan latar baru (untuk pratinjau dan saat diterapkan). */
  function komposLatar(sumberCtx, W, H, filter) {
    const tmp = document.createElement('canvas');
    tmp.width = W; tmp.height = H;
    const t = tmp.getContext('2d');
    t.filter = filter || 'none';
    t.drawImage(ed.base, 0, 0);
    t.filter = 'none';
    t.globalCompositeOperation = 'destination-in';
    t.imageSmoothingQuality = 'high';
    t.drawImage(lt.mask, 0, 0, W, H);
    sumberCtx.fillStyle = lt.warna;
    sumberCtx.fillRect(0, 0, W, H);
    sumberCtx.drawImage(tmp, 0, 0);
  }
  /**
   * Versi rapi untuk hasil akhir: warna tepi dibersihkan dari sisa warna latar lama
   * (warna latar di sekitar diperkirakan dengan blur, lalu dikurangkan dari piksel tepi).
   */
  function komposLatarRapi(W, H) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    // alpha objek
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(lt.mask, 0, 0, W, H);
    const A = ctx.getImageData(0, 0, W, H).data;
    // perkiraan warna latar lama di sekitar tepi (dihitung di ukuran setengah supaya cepat)
    const w2 = Math.max(1, Math.round(W / 2)), h2 = Math.max(1, Math.round(H / 2));
    const bg = document.createElement('canvas'); bg.width = w2; bg.height = h2;
    const bc = bg.getContext('2d');
    bc.drawImage(ed.base, 0, 0, w2, h2);
    bc.globalCompositeOperation = 'destination-out';
    bc.drawImage(lt.mask, 0, 0, w2, h2);
    const bl = document.createElement('canvas'); bl.width = w2; bl.height = h2;
    const blc = bl.getContext('2d');
    blc.filter = 'blur(' + Math.max(4, Math.round(Math.max(w2, h2) / 120)) + 'px)';
    blc.drawImage(bg, 0, 0);
    blc.filter = 'none';
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(bl, 0, 0, W, H);
    const B = ctx.getImageData(0, 0, W, H).data;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(ed.base, 0, 0);
    const out = ctx.getImageData(0, 0, W, H), I = out.data;
    const lw = parseInt(lt.warna.slice(1), 16), wr = lw >> 16, wg = (lw >> 8) & 255, wb = lw & 255;
    for (let i = 0; i < I.length; i += 4) {
      const a = A[i + 3] / 255;
      if (a >= 0.99) continue;
      if (a <= 0.01) { I[i] = wr; I[i + 1] = wg; I[i + 2] = wb; I[i + 3] = 255; continue; }
      const adaB = B[i + 3] > 8;
      let r = I[i], g = I[i + 1], b = I[i + 2];
      if (adaB) {
        r = Math.min(255, Math.max(0, (r - (1 - a) * B[i]) / a));
        g = Math.min(255, Math.max(0, (g - (1 - a) * B[i + 1]) / a));
        b = Math.min(255, Math.max(0, (b - (1 - a) * B[i + 2]) / a));
      }
      I[i] = r * a + wr * (1 - a); I[i + 1] = g * a + wg * (1 - a); I[i + 2] = b * a + wb * (1 - a); I[i + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
    return c;
  }

  function terapkanLatar() {
    if (!lt.aktif) return;
    const ubah = lt.otomatis || lt.garis.length;
    if (ubah) {
      simpanRiwayat();
      ed.base = komposLatarRapi(ed.base.width, ed.base.height);
    }
    lt.aktif = false; lt.raw = null; lt.mask = null; lt.px = null; lt.garis = [];
    return ubah;
  }
  function batalLatar() { lt.aktif = false; lt.raw = null; lt.mask = null; lt.px = null; lt.garis = []; }

  async function bukaEditor(item) {
    if (!item) return;
    if (item.jenis !== 'foto') return toast('Editor hanya untuk foto.');
    try {
      toast('Membuka editor…');
      const f = await ambilFile(item);
      const img = await muatGambar(f.blob);
      ed.base = gambarKeKanvas(img, UKURAN_KERJA);
      URL.revokeObjectURL(img.src);
    } catch (e) { return tanganiError(e); }
    el.toast.hidden = true;
    ed.item = item;
    ed.filter = { terang: 100, kontras: 100, saturasi: 100 };
    ed.anot = []; ed.riwayat = []; ed.crop = null; ed.berubah = false;
    batalLatar(); ed.alat = '';
    history.pushState({ layar: 'edit' }, '');
    ed.el.hidden = false;
    pilihAlat('atur');
    gambarEditor();
  }

  function salinKanvas(c) {
    const n = document.createElement('canvas');
    n.width = c.width; n.height = c.height;
    n.getContext('2d').drawImage(c, 0, 0);
    return n;
  }
  function simpanRiwayat() {
    ed.riwayat.push({ base: ed.base, filter: Object.assign({}, ed.filter), anot: JSON.parse(JSON.stringify(ed.anot)) });
    if (ed.riwayat.length > 30) ed.riwayat.shift();
    ed.berubah = true;
  }
  function urungkan() {
    if (lt.aktif && lt.garis.length) { lt.garis.pop(); bangunMask(); gambarEditor(); return; }
    if (lt.aktif && lt.otomatis) { lt.raw = null; lt.otomatis = false; bangunMask(); pilihAlat('latar'); return; }
    const r = ed.riwayat.pop();
    if (!r) return toast('Tidak ada yang bisa diurungkan.');
    ed.base = r.base; ed.filter = r.filter; ed.anot = r.anot;
    if (ed.alat === 'potong') ed.crop = { x: 0, y: 0, w: ed.base.width, h: ed.base.height };
    pilihAlat(ed.alat);
    gambarEditor();
  }

  function filterCss(f) { return 'brightness(' + f.terang + '%) contrast(' + f.kontras + '%) saturate(' + f.saturasi + '%)'; }

  function gambarAnotasi(ctx) {
    ed.anot.forEach((a) => {
      ctx.save();
      ctx.strokeStyle = a.c; ctx.fillStyle = a.c; ctx.lineWidth = a.w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (a.t === 'garis') {
        ctx.beginPath();
        a.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        if (a.pts.length === 1) ctx.lineTo(a.pts[0][0] + 0.1, a.pts[0][1]);
        ctx.stroke();
      } else if (a.t === 'panah') {
        const [x1, y1] = a.a, [x2, y2] = a.b;
        const sudut = Math.atan2(y2 - y1, x2 - x1);
        const kepala = Math.max(a.w * 3.2, 14);
        ctx.beginPath(); ctx.moveTo(x1, y1);
        ctx.lineTo(x2 - Math.cos(sudut) * kepala * 0.6, y2 - Math.sin(sudut) * kepala * 0.6); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - kepala * Math.cos(sudut - 0.45), y2 - kepala * Math.sin(sudut - 0.45));
        ctx.lineTo(x2 - kepala * Math.cos(sudut + 0.45), y2 - kepala * Math.sin(sudut + 0.45));
        ctx.closePath(); ctx.fill();
      } else if (a.t === 'teks') {
        const kotak = ukurTeks(ctx, a);
        if (a.latar) {
          ctx.fillStyle = a.c === '#111111' ? 'rgba(255,255,255,.75)' : 'rgba(0,0,0,.55)';
          bulat(ctx, kotak.x, kotak.y, kotak.w, kotak.h, a.s * 0.25); ctx.fill();
        } else {
          ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = a.s * 0.15;
        }
        ctx.fillStyle = a.c; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = 'bold ' + a.s + 'px system-ui, sans-serif';
        const baris = a.teks.split('\n');
        baris.forEach((b, i) => ctx.fillText(b, a.x, a.y + (i - (baris.length - 1) / 2) * a.s * 1.2));
      }
      ctx.restore();
    });
  }
  function ukurTeks(ctx, a) {
    ctx.save();
    ctx.font = 'bold ' + a.s + 'px system-ui, sans-serif';
    const baris = a.teks.split('\n');
    const w = Math.max.apply(null, baris.map((b) => ctx.measureText(b).width)) + a.s * 0.8;
    const h = baris.length * a.s * 1.2 + a.s * 0.4;
    ctx.restore();
    return { x: a.x - w / 2, y: a.y - h / 2, w: w, h: h };
  }
  function bulat(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function renderEditor(kanvas, denganBantu) {
    const W = ed.base.width, H = ed.base.height;
    if (kanvas.width !== W) kanvas.width = W;
    if (kanvas.height !== H) kanvas.height = H;
    const ctx = kanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    if (lt.aktif && lt.mask) komposLatar(ctx, W, H, filterCss(ed.filter));
    else {
      ctx.filter = filterCss(ed.filter);
      ctx.drawImage(ed.base, 0, 0);
      ctx.filter = 'none';
    }
    gambarAnotasi(ctx);
    if (denganBantu && ed.alat === 'potong' && ed.crop) {
      const c = ed.crop;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(c.x, c.y, c.w, c.h); ctx.fill('evenodd');
      const u = skalaLayar();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * u; ctx.strokeRect(c.x, c.y, c.w, c.h);
      ctx.lineWidth = 1 * u; ctx.strokeStyle = 'rgba(255,255,255,.5)';
      for (let i = 1; i < 3; i++) {
        ctx.beginPath(); ctx.moveTo(c.x + c.w * i / 3, c.y); ctx.lineTo(c.x + c.w * i / 3, c.y + c.h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(c.x, c.y + c.h * i / 3); ctx.lineTo(c.x + c.w, c.y + c.h * i / 3); ctx.stroke();
      }
      ctx.fillStyle = '#f59e0b';
      const s = 14 * u;
      [[c.x, c.y], [c.x + c.w, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h]].forEach((p) => ctx.fillRect(p[0] - s / 2, p[1] - s / 2, s, s));
      ctx.restore();
    }
  }
  function gambarEditor() {
    if (!ed.base) return;
    renderEditor(ed.kanvas, true);
    // Ukuran tampilan kanvas dihitung sendiri supaya foto selalu muat di layar.
    const area = $('edArea');
    const aw = area.clientWidth - 16, ah = area.clientHeight - 16;
    if (aw > 0 && ah > 0) {
      const k = Math.min(aw / ed.base.width, ah / ed.base.height);
      const w = Math.round(ed.base.width * k), h = Math.round(ed.base.height * k);
      ed.kanvas.style.width = w + 'px';
      ed.kanvas.style.height = h + 'px';
      ed.kanvas.style.left = Math.round((area.clientWidth - w) / 2) + 'px';
      ed.kanvas.style.top = Math.round((area.clientHeight - h) / 2) + 'px';
    }
  }
  function skalaLayar() {
    const r = ed.kanvas.getBoundingClientRect();
    return r.width ? ed.base.width / r.width : 1;
  }
  function titikBase(ev) {
    const r = ed.kanvas.getBoundingClientRect();
    return [(ev.clientX - r.left) * ed.base.width / r.width, (ev.clientY - r.top) * ed.base.height / r.height];
  }

  function pilihAlat(alat) {
    if (ed.alat === 'potong' && alat !== 'potong') ed.crop = null;
    if (ed.alat === 'latar' && alat !== 'latar' && lt.aktif && !lt.sibuk) { if (terapkanLatar()) toast('Latar diterapkan.'); }
    ed.alat = alat;
    $$('#edAlat button').forEach((b) => b.classList.toggle('aktif', b.dataset.alat === alat));
    const p = ed.panel;
    p.innerHTML = '';
    const tombol = (teks, fn, kelas) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'tombol ' + (kelas || ''); b.textContent = teks;
      b.addEventListener('click', fn); return b;
    };
    const baris = () => { const d = document.createElement('div'); d.className = 'baris'; p.appendChild(d); return d; };
    const geser = (label, min, max, nilai, fn) => {
      const d = baris();
      const s = document.createElement('span'); s.textContent = label;
      const r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.value = nilai;
      const v = document.createElement('span'); v.className = 'nilai'; v.textContent = nilai;
      r.addEventListener('input', () => { v.textContent = r.value; fn(Number(r.value)); });
      r.addEventListener('change', () => { ed.aturKotor = false; });
      d.append(s, r, v);
      return r;
    };
    const pilihWarna = () => {
      const d = baris();
      WARNA_ED.forEach((w) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'warna' + (ed.warna === w ? ' aktif' : ''); b.style.background = w;
        b.setAttribute('aria-label', 'Warna ' + w);
        b.addEventListener('click', () => { ed.warna = w; $$('.editor-panel .warna').forEach((x) => x.classList.toggle('aktif', x === b)); });
        d.appendChild(b);
      });
    };

    if (alat === 'atur') {
      const ubah = (k) => (n) => { if (!ed.aturKotor) { simpanRiwayat(); ed.aturKotor = true; } ed.filter[k] = n; gambarEditor(); };
      geser('Terang', 40, 170, ed.filter.terang, ubah('terang'));
      geser('Kontras', 40, 170, ed.filter.kontras, ubah('kontras'));
      geser('Warna', 0, 200, ed.filter.saturasi, ubah('saturasi'));
      const d = baris();
      d.appendChild(tombol('Otomatis', () => { simpanRiwayat(); ed.filter = { terang: 108, kontras: 112, saturasi: 115 }; pilihAlat('atur'); gambarEditor(); }));
      d.appendChild(tombol('Reset', () => { simpanRiwayat(); ed.filter = { terang: 100, kontras: 100, saturasi: 100 }; pilihAlat('atur'); gambarEditor(); }));
    } else if (alat === 'putar') {
      const d = baris();
      d.appendChild(tombol('⟲ Kiri', () => putar(-1)));
      d.appendChild(tombol('⟳ Kanan', () => putar(1)));
      d.appendChild(tombol('⇋ Balik', () => balik()));
    } else if (alat === 'potong') {
      ed.crop = ed.crop || { x: 0, y: 0, w: ed.base.width, h: ed.base.height };
      const d = document.createElement('div'); d.className = 'pil'; p.appendChild(d);
      [['Bebas', 0], ['1:1', 1], ['4:5', 4 / 5], ['3:4', 3 / 4], ['4:3', 4 / 3], ['9:16', 9 / 16], ['16:9', 16 / 9]].forEach(([n, r]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = n; b.className = ed.rasio === r ? 'aktif' : '';
        b.addEventListener('click', () => { ed.rasio = r; terapkanRasio(); pilihAlat('potong'); gambarEditor(); });
        d.appendChild(b);
      });
      const d2 = baris();
      d2.appendChild(tombol('Terapkan potong', terapkanPotong, 'utama'));
      d2.appendChild(tombol('Batal', () => { ed.crop = { x: 0, y: 0, w: ed.base.width, h: ed.base.height }; gambarEditor(); }));
    } else if (alat === 'coret' || alat === 'panah') {
      pilihWarna();
      geser('Tebal', 2, 30, ed.tebal, (n) => { ed.tebal = n; });
      const d = baris();
      const s = document.createElement('span'); s.style.width = 'auto';
      s.textContent = alat === 'coret' ? 'Geser jari di foto untuk mencoret.' : 'Tarik dari pangkal ke ujung panah.';
      d.appendChild(s);
    } else if (alat === 'latar') {
      if (!lt.aktif) mulaiLatar();
      const st = document.createElement('div');
      st.className = 'latar-status';
      const status = (t) => { lt.pesan = t; st.textContent = t; };
      const d0 = baris();
      const bOto = tombol(lt.otomatis ? '✨ Ulangi otomatis' : '✨ Hapus latar otomatis', () => {
        bOto.disabled = true;
        latarOtomatis(status).then(() => { if (ed.alat === 'latar') pilihAlat('latar'); });
      }, 'utama');
      if (lt.sibuk) bOto.disabled = true;
      d0.appendChild(bOto);
      p.appendChild(st);
      status(lt.sibuk ? (lt.pesan || 'Sedang memproses…') : lt.pesan ? lt.pesan : lt.otomatis ? 'Rapikan dengan kuas kalau perlu, lalu tekan Terapkan.' : 'Otomatis: model diunduh sekali (±46 MB). Latar polos? Cukup pakai "Ketuk latar".');
      const pil = document.createElement('div'); pil.className = 'pil'; p.appendChild(pil);
      [['hapus', 'Kuas hapus'], ['balik', 'Kuas kembalikan'], ['ketuk', 'Ketuk latar']].forEach(([m, n]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = n; b.className = lt.mode === m ? 'aktif' : '';
        b.addEventListener('click', () => { lt.mode = m; pilihAlat('latar'); });
        pil.appendChild(b);
      });
      if (lt.mode === 'ketuk') geser('Kemiripan', 5, 80, lt.tol, (n) => { lt.tol = n; });
      else geser('Kuas', 6, 120, lt.kuas, (n) => { lt.kuas = n; });
      if (lt.otomatis) geser('Tepi', 2, 60, lt.ambang, (n) => { lt.ambang = n; bangunMask(); gambarEditor(); });
      const d2 = baris();
      const sp = document.createElement('span'); sp.textContent = 'Latar'; d2.appendChild(sp);
      [['#ffffff', 'Putih'], ['#f3f4f6', 'Abu muda']].forEach(([w, n]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'tombol' + (lt.warna === w ? ' utama' : ''); b.textContent = n;
        b.addEventListener('click', () => { lt.warna = w; pilihAlat('latar'); });
        d2.appendChild(b);
      });
      const d3 = baris();
      d3.appendChild(tombol('Terapkan', () => { if (terapkanLatar()) toast('Latar diterapkan.'); pilihAlat('latar'); }, 'utama'));
      d3.appendChild(tombol('Batal', () => { batalLatar(); mulaiLatar(); pilihAlat('latar'); }));
    } else if (alat === 'teks') {
      pilihWarna();
      geser('Ukuran', 2, 16, ed.ukuranTeks, (n) => { ed.ukuranTeks = n; });
      const d = baris();
      const lab = document.createElement('label'); lab.className = 'centang-baris';
      lab.innerHTML = '<input type="checkbox"' + (ed.latarTeks ? ' checked' : '') + '> <span style="width:auto">Kotak latar</span>';
      lab.querySelector('input').addEventListener('change', (e) => { ed.latarTeks = e.target.checked; });
      d.appendChild(lab);
      const s = document.createElement('span'); s.style.width = 'auto';
      s.textContent = 'Ketuk foto untuk menambah teks. Ketuk teks untuk mengubah, geser untuk memindah.';
      baris().appendChild(s);
    }
    gambarEditor();
  }

  function transformAnot(fn) {
    ed.anot.forEach((a) => {
      if (a.t === 'garis') a.pts = a.pts.map((p) => fn(p[0], p[1]));
      else if (a.t === 'panah') { a.a = fn(a.a[0], a.a[1]); a.b = fn(a.b[0], a.b[1]); }
      else if (a.t === 'teks') { const q = fn(a.x, a.y); a.x = q[0]; a.y = q[1]; }
    });
  }
  function putar(arah) {
    simpanRiwayat();
    const W = ed.base.width, H = ed.base.height;
    const c = document.createElement('canvas');
    c.width = H; c.height = W;
    const ctx = c.getContext('2d');
    ctx.translate(H / 2, W / 2);
    ctx.rotate(arah * Math.PI / 2);
    ctx.drawImage(ed.base, -W / 2, -H / 2);
    ed.base = c;
    transformAnot(arah > 0 ? (x, y) => [H - y, x] : (x, y) => [y, W - x]);
    gambarEditor();
  }
  function balik() {
    simpanRiwayat();
    const W = ed.base.width;
    const c = salinKanvas(ed.base);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.translate(W, 0); ctx.scale(-1, 1);
    ctx.drawImage(ed.base, 0, 0);
    ed.base = c;
    transformAnot((x, y) => [W - x, y]);
    gambarEditor();
  }
  function terapkanRasio() {
    if (!ed.crop) return;
    const W = ed.base.width, H = ed.base.height;
    if (!ed.rasio) return;
    let w = W, h = W / ed.rasio;
    if (h > H) { h = H; w = H * ed.rasio; }
    w *= 0.9; h *= 0.9;
    ed.crop = { x: (W - w) / 2, y: (H - h) / 2, w: w, h: h };
  }
  function terapkanPotong() {
    const c = ed.crop;
    if (!c || (c.x <= 0.5 && c.y <= 0.5 && Math.abs(c.w - ed.base.width) < 1 && Math.abs(c.h - ed.base.height) < 1)) return toast('Geser kotak potong dulu.');
    simpanRiwayat();
    const n = document.createElement('canvas');
    n.width = Math.max(1, Math.round(c.w)); n.height = Math.max(1, Math.round(c.h));
    n.getContext('2d').drawImage(ed.base, Math.round(c.x), Math.round(c.y), n.width, n.height, 0, 0, n.width, n.height);
    ed.base = n;
    transformAnot((x, y) => [x - Math.round(c.x), y - Math.round(c.y)]);
    ed.crop = { x: 0, y: 0, w: n.width, h: n.height };
    gambarEditor();
    toast('Foto dipotong.');
  }

  function cariTeks(p) {
    const ctx = ed.kanvas.getContext('2d');
    for (let i = ed.anot.length - 1; i >= 0; i--) {
      const a = ed.anot[i];
      if (a.t !== 'teks') continue;
      const k = ukurTeks(ctx, a);
      if (p[0] >= k.x && p[0] <= k.x + k.w && p[1] >= k.y && p[1] <= k.y + k.h) return a;
    }
    return null;
  }

  ed.kanvas.addEventListener('pointerdown', (ev) => {
    if (!ed.base) return;
    ev.preventDefault();
    ed.kanvas.setPointerCapture(ev.pointerId);
    const p = titikBase(ev);
    const u = skalaLayar();
    if (ed.alat === 'latar' && lt.aktif && !lt.sibuk) {
      const k = lt.mask.width / ed.base.width;
      ed.berubah = true;
      if (lt.mode === 'ketuk') {
        lt.garis.push({ t: 'isi', x: p[0] * k, y: p[1] * k, tol: lt.tol });
        bangunMask(); gambarEditor();
        return;
      }
      lt.garis.push({ t: lt.mode, r: lt.kuas / 2 * u * k, pts: [[p[0] * k, p[1] * k]] });
      ed.tarik = { mode: 'kuasLatar' };
      terapkanGaris(lt.mask.getContext('2d'), lt.garis[lt.garis.length - 1]);
      gambarEditor();
      return;
    }
    if (ed.alat === 'coret') {
      simpanRiwayat();
      ed.anot.push({ t: 'garis', c: ed.warna, w: ed.tebal * u, pts: [p] });
      ed.tarik = { mode: 'garis' };
    } else if (ed.alat === 'panah') {
      simpanRiwayat();
      ed.anot.push({ t: 'panah', c: ed.warna, w: ed.tebal * u, a: p, b: p });
      ed.tarik = { mode: 'panah' };
    } else if (ed.alat === 'teks') {
      const a = cariTeks(p);
      ed.tarik = { mode: 'teks', a: a, awal: p, gerak: false, asal: a ? [a.x, a.y] : null, simpan: false };
    } else if (ed.alat === 'potong' && ed.crop) {
      const c = ed.crop, r = 28 * u;
      const sudut = [['kiri-atas', c.x, c.y], ['kanan-atas', c.x + c.w, c.y], ['kiri-bawah', c.x, c.y + c.h], ['kanan-bawah', c.x + c.w, c.y + c.h]]
        .find((s) => Math.abs(p[0] - s[1]) < r && Math.abs(p[1] - s[2]) < r);
      if (sudut) ed.tarik = { mode: 'sudut', sudut: sudut[0], c0: Object.assign({}, c) };
      else if (p[0] > c.x && p[0] < c.x + c.w && p[1] > c.y && p[1] < c.y + c.h) ed.tarik = { mode: 'geser', awal: p, c0: Object.assign({}, c) };
      else ed.tarik = { mode: 'baru', awal: p };
    }
  });
  ed.kanvas.addEventListener('pointermove', (ev) => {
    if (!ed.tarik) return;
    const p = titikBase(ev);
    const t = ed.tarik;
    if (t.mode === 'kuasLatar') {
      const k = lt.mask.width / ed.base.width, g = lt.garis[lt.garis.length - 1];
      g.pts.push([p[0] * k, p[1] * k]);
      const ctx = lt.mask.getContext('2d');
      terapkanGaris(ctx, { t: g.t, r: g.r, pts: g.pts.slice(-2) });
      gambarEditor();
      return;
    }
    const W = ed.base.width, H = ed.base.height;
    const batas = (v, a, b) => Math.max(a, Math.min(b, v));
    if (t.mode === 'garis') ed.anot[ed.anot.length - 1].pts.push(p);
    else if (t.mode === 'panah') ed.anot[ed.anot.length - 1].b = p;
    else if (t.mode === 'teks' && t.a) {
      if (!t.gerak && Math.hypot(p[0] - t.awal[0], p[1] - t.awal[1]) > 8 * skalaLayar()) {
        t.gerak = true;
        if (!t.simpan) { simpanRiwayat(); t.simpan = true; t.a = ed.anot[ed.riwayat.length ? ed.anot.indexOf(t.a) : 0] || t.a; }
      }
      if (t.gerak) { t.a.x = t.asal[0] + p[0] - t.awal[0]; t.a.y = t.asal[1] + p[1] - t.awal[1]; }
    } else if (t.mode === 'geser') {
      const c0 = t.c0;
      ed.crop.x = batas(c0.x + p[0] - t.awal[0], 0, W - c0.w);
      ed.crop.y = batas(c0.y + p[1] - t.awal[1], 0, H - c0.h);
    } else if (t.mode === 'sudut' || t.mode === 'baru') {
      let x1, y1, x2, y2;
      if (t.mode === 'baru') { [x1, y1] = t.awal; [x2, y2] = p; }
      else {
        const c0 = t.c0;
        x1 = t.sudut.includes('kiri') ? c0.x + c0.w : c0.x;
        y1 = t.sudut.includes('atas') ? c0.y + c0.h : c0.y;
        [x2, y2] = p;
      }
      x2 = batas(x2, 0, W); y2 = batas(y2, 0, H);
      let w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
      if (ed.rasio) { if (w / h > ed.rasio) w = h * ed.rasio; else h = w / ed.rasio; }
      const min = 30 * skalaLayar();
      w = Math.max(min, w); h = Math.max(min, h);
      const x = x2 < x1 ? x1 - w : x1, y = y2 < y1 ? y1 - h : y1;
      ed.crop = { x: batas(x, 0, W - w), y: batas(y, 0, H - h), w: Math.min(w, W), h: Math.min(h, H) };
    }
    gambarEditor();
  });
  const selesaiTarik = async () => {
    const t = ed.tarik;
    ed.tarik = null;
    if (!t) return;
    if (t.mode === 'teks' && !t.gerak) {
      if (t.a) {
        const baru = await minta({ judul: 'Ubah teks', teks: 'Kosongkan untuk menghapus teks ini.', input: t.a.teks, ok: 'Simpan', izinKosong: true });
        if (baru === null) return;
        simpanRiwayat();
        const i = ed.anot.indexOf(t.a);
        const target = i > -1 ? ed.anot[i] : null;
        if (!target) return;
        if (!baru) ed.anot.splice(i, 1); else target.teks = baru;
      } else {
        const teks = await minta({ judul: 'Tambah teks', input: '', placeholder: 'mis. PROMO 50%', ok: 'Tambah' });
        if (!teks) return;
        simpanRiwayat();
        const s = Math.round(Math.min(ed.base.width, ed.base.height) * ed.ukuranTeks / 100);
        ed.anot.push({ t: 'teks', teks: teks, c: ed.warna, s: Math.max(12, s), latar: ed.latarTeks, x: t.awal[0], y: t.awal[1] });
      }
      gambarEditor();
    }
  };
  ed.kanvas.addEventListener('pointerup', selesaiTarik);
  ed.kanvas.addEventListener('pointercancel', () => { ed.tarik = null; });

  $$('#edAlat button').forEach((b) => b.addEventListener('click', () => pilihAlat(b.dataset.alat)));
  $('edUndo').addEventListener('click', urungkan);
  $('edTutup').addEventListener('click', async () => {
    if (ed.berubah) {
      const ya = await minta({ judul: 'Buang hasil edit?', teks: 'Perubahan belum disimpan. Foto asli tidak berubah.', ok: 'Buang', bahaya: true });
      if (!ya) return;
    }
    history.back();
  });
  $('edSimpan').addEventListener('click', async () => {
    const item = ed.item;
    if (!item || !ed.base) return;
    if (lt.sibuk) return toast('Tunggu sampai hapus latar selesai.');
    if (lt.aktif) terapkanLatar();
    if (!ed.berubah) return toast('Belum ada perubahan.');
    const b = $('edSimpan');
    b.disabled = true;
    try {
      const out = document.createElement('canvas');
      renderEditor(out, false);
      const blob = await kanvasKeBlob(out, 'image/jpeg', 0.92);
      const dasar = item.nama.replace(/\.[^.]+$/, '');
      const album = albums.find((a) => a.id === item.albumId) || albumAktif;
      const file = new File([blob], dasar + ' (edit).jpg', { type: 'image/jpeg' });
      ed.berubah = false;
      await new Promise((r) => { window.addEventListener('popstate', () => setTimeout(r, 60), { once: true }); history.back(); });
      if (album) antreUnggah([file], album, false, { nama: dasar + ' (edit)' });
      toast('Hasil edit disimpan sebagai foto baru. Foto asli tetap ada.');
    } catch (e) {
      tanganiError(e);
    } finally {
      b.disabled = false;
    }
  });
  window.addEventListener('resize', () => { if (!ed.el.hidden) gambarEditor(); });

  /* ========================= Harga & watermark ========================= */

  const cap = { items: [], harga: {}, gambar: new Map() };
  function setelanCap() {
    try { return Object.assign({ toko: '', tambahan: '', posisi: 'kiri-bawah', ukuran: 'asli', logo: '' }, JSON.parse(localStorage.getItem('ms_cap') || '{}')); }
    catch (e) { return { toko: '', tambahan: '', posisi: 'kiri-bawah', ukuran: 'asli', logo: '' }; }
  }
  function simpanSetelanCap(s) { try { localStorage.setItem('ms_cap', JSON.stringify(s)); } catch (e) { toast('Logo terlalu besar untuk disimpan.', true); } }

  function bukaCap(items) {
    const foto = items.filter((i) => i.jenis === 'foto' && !i.pending);
    if (!foto.length) return toast('Pilih minimal satu foto.', true);
    if (foto.length > 30) return toast('Maksimal 30 foto sekaligus.', true);
    cap.items = foto;
    cap.harga = {};
    foto.forEach((i) => { cap.harga[i.id] = adaHarga(i) ? Number(i.harga).toLocaleString('id-ID') : ''; });
    const s = setelanCap();
    $('capToko').value = s.toko;
    $('capTambahan').value = s.tambahan;
    pilihSeg('capPosisi', s.posisi);
    pilihSeg('capUkuran', s.ukuran);
    tampilLogo(s.logo);
    gambarDaftarCap();
    history.pushState({ layar: 'cap' }, '');
    $('layarCap').hidden = false;
    foto.forEach((i) => ambilFile(i).catch(() => {}));
    jadwalPratinjau();
  }
  function pilihSeg(id, nilai) {
    $$('#' + id + ' button').forEach((b) => b.classList.toggle('aktif', b.dataset.nilai === nilai));
  }
  function nilaiSeg(id) {
    const b = document.querySelector('#' + id + ' button.aktif');
    return b ? b.dataset.nilai : '';
  }
  ['capPosisi', 'capUkuran'].forEach((id) => $$('#' + id + ' button').forEach((b) => b.addEventListener('click', () => {
    pilihSeg(id, b.dataset.nilai);
    simpanCapSekarang();
  })));
  function simpanCapSekarang() {
    const s = setelanCap();
    s.toko = $('capToko').value.trim();
    s.tambahan = $('capTambahan').value.trim();
    s.posisi = nilaiSeg('capPosisi') || 'kiri-bawah';
    s.ukuran = nilaiSeg('capUkuran') || 'asli';
    simpanSetelanCap(s);
    jadwalPratinjau();
  }
  $('capToko').addEventListener('input', simpanCapSekarang);
  $('capTambahan').addEventListener('input', simpanCapSekarang);
  function tampilLogo(data) {
    $('capLogoPrev').hidden = !data;
    $('capLogoHapus').hidden = !data;
    if (data) $('capLogoPrev').src = data;
  }
  $('capLogoPilih').addEventListener('click', () => $('capLogoFile').click());
  $('capLogoHapus').addEventListener('click', () => { const s = setelanCap(); s.logo = ''; simpanSetelanCap(s); tampilLogo(''); jadwalPratinjau(); });
  $('capLogoFile').addEventListener('change', async () => {
    const f = $('capLogoFile').files[0];
    $('capLogoFile').value = '';
    if (!f) return;
    try {
      const img = await muatGambar(f);
      const sisi = 400, sk = Math.min(1, sisi / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * sk); c.height = Math.round(img.naturalHeight * sk);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      const s = setelanCap(); s.logo = c.toDataURL('image/png'); simpanSetelanCap(s);
      tampilLogo(s.logo); jadwalPratinjau();
    } catch (e) { toast('Logo tidak bisa dibaca.', true); }
  });

  function gambarDaftarCap() {
    const ol = $('capDaftar');
    ol.innerHTML = '';
    cap.items.forEach((it, i) => {
      const li = document.createElement('li');
      const img = document.createElement('img'); img.alt = ''; if (it.thumb) img.src = it.thumb;
      const nm = document.createElement('div'); nm.className = 'nm';
      const n1 = document.createElement('div'); n1.textContent = it.produk || it.nama;
      nm.appendChild(n1);
      const inp = document.createElement('input');
      inp.type = 'text'; inp.inputMode = 'numeric'; inp.placeholder = 'Harga'; inp.value = cap.harga[it.id] || '';
      inp.addEventListener('input', () => {
        const a = angkaSaja(inp.value);
        inp.value = a ? Number(a).toLocaleString('id-ID') : '';
        cap.harga[it.id] = inp.value;
        if (i === 0) jadwalPratinjau();
      });
      li.append(img, nm, inp);
      ol.appendChild(li);
    });
    $('capBuat').textContent = 'Buat ' + cap.items.length + ' foto';
  }

  async function gambarCap(item) {
    if (cap.gambar.has(item.id)) return cap.gambar.get(item.id);
    const f = await ambilFile(item);
    const img = await muatGambar(f.blob);
    cap.gambar.set(item.id, img);
    return img;
  }
  let logoImg = null, logoSumber = '';
  function muatLogo(data) {
    if (!data) return Promise.resolve(null);
    if (logoImg && logoSumber === data) return Promise.resolve(logoImg);
    return new Promise((res) => { const i = new Image(); i.onload = () => { logoImg = i; logoSumber = data; res(i); }; i.onerror = () => res(null); i.src = data; });
  }

  /** Gambar foto + harga + watermark ke kanvas baru. */
  async function renderCap(img, hargaTeks, s, sisiMaks) {
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    let W, H;
    if (s.ukuran === 'status') { W = 1080; H = 1920; }
    else if (s.ukuran === 'kotak') { W = 1440; H = 1440; }
    else { const k = Math.min(1, 2048 / Math.max(w0, h0)); W = Math.round(w0 * k); H = Math.round(h0 * k); }
    const skala = Math.min(1, (sisiMaks || 99999) / Math.max(W, H));
    W = Math.round(W * skala); H = Math.round(H * skala);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    if (s.ukuran === 'asli') {
      ctx.drawImage(img, 0, 0, W, H);
    } else {
      const cover = Math.max(W / w0, H / h0);
      ctx.filter = 'blur(' + Math.round(Math.min(W, H) / 25) + 'px) brightness(70%)';
      ctx.drawImage(img, (W - w0 * cover) / 2, (H - h0 * cover) / 2, w0 * cover, h0 * cover);
      ctx.filter = 'none';
      const muat = Math.min(W / w0, H / h0) * (s.ukuran === 'status' ? 1 : 0.92);
      ctx.drawImage(img, (W - w0 * muat) / 2, (H - h0 * muat) / 2, w0 * muat, h0 * muat);
    }
    const u = Math.min(W, H) / 100;
    const m = 4 * u;
    ctx.textBaseline = 'middle';

    // Harga
    let kotakHarga = null;
    if (hargaTeks) {
      const teks = 'Rp ' + hargaTeks;
      ctx.font = '800 ' + (7 * u) + 'px system-ui, sans-serif';
      const tw = ctx.measureText(teks).width, bw = tw + 5 * u, bh = 10.5 * u;
      const kanan = s.posisi.includes('kanan'), atas = s.posisi.includes('atas');
      const x = kanan ? W - m - bw : m;
      const y = atas ? m : H - m - bh;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 2 * u; ctx.shadowOffsetY = 0.6 * u;
      ctx.fillStyle = '#e11d48';
      bulat(ctx, x, y, bw, bh, 2 * u); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
      ctx.fillText(teks, x + bw / 2, y + bh / 2 + 0.3 * u);
      kotakHarga = { x: x, y: y, w: bw, h: bh, atas: atas };
    }
    // Teks tambahan di dekat harga
    if (s.tambahan) {
      ctx.font = '700 ' + (3.6 * u) + 'px system-ui, sans-serif';
      const tw = ctx.measureText(s.tambahan).width, bw = tw + 3.4 * u, bh = 6 * u;
      const kanan = s.posisi.includes('kanan');
      let x, y;
      if (kotakHarga) {
        x = kanan ? kotakHarga.x + kotakHarga.w - bw : kotakHarga.x;
        y = kotakHarga.atas ? kotakHarga.y + kotakHarga.h + 1.2 * u : kotakHarga.y - bh - 1.2 * u;
      } else { x = kanan ? W - m - bw : m; y = s.posisi.includes('atas') ? m : H - m - bh; }
      ctx.fillStyle = '#facc15';
      bulat(ctx, x, y, bw, bh, 1.5 * u); ctx.fill();
      ctx.fillStyle = '#111827'; ctx.textAlign = 'center';
      ctx.fillText(s.tambahan, x + bw / 2, y + bh / 2 + 0.2 * u);
    }
    // Watermark toko + logo di sudut bawah yang lain
    const logo = await muatLogo(s.logo);
    if (s.toko || logo) {
      const kiri = s.posisi === 'kanan-bawah';
      ctx.font = '700 ' + (3.8 * u) + 'px system-ui, sans-serif';
      const tw = s.toko ? ctx.measureText(s.toko).width : 0;
      const lh = 8 * u, lw = logo ? logo.naturalWidth * lh / logo.naturalHeight : 0;
      const total = lw + (logo && s.toko ? 1.5 * u : 0) + tw;
      let x = kiri ? m : W - m - total;
      const yTengah = H - m - lh / 2;
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 1.5 * u;
      if (logo) { ctx.drawImage(logo, x, yTengah - lh / 2, lw, lh); x += lw + (s.toko ? 1.5 * u : 0); }
      if (s.toko) { ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(s.toko, x, yTengah); }
      ctx.restore();
    }
    return c;
  }

  let timerPrat = null;
  function jadwalPratinjau() { clearTimeout(timerPrat); timerPrat = setTimeout(pratinjauCap, 200); }
  async function pratinjauCap() {
    const it = cap.items[0];
    if (!it || $('layarCap').hidden) return;
    try {
      const img = await gambarCap(it);
      const c = await renderCap(img, cap.harga[it.id], setelanCap(), 720);
      const p = $('capPratinjau');
      p.width = c.width; p.height = c.height;
      p.getContext('2d').drawImage(c, 0, 0);
    } catch (e) { /* pratinjau gagal: abaikan */ }
  }

  $('capTutup').addEventListener('click', () => history.back());
  $('capBuat').addEventListener('click', async () => {
    const b = $('capBuat');
    if (b.disabled) return;
    const items = cap.items.slice();
    const s = setelanCap();
    if (!s.toko && !s.logo && !s.tambahan && !items.some((i) => angkaSaja(cap.harga[i.id]))) return toast('Isi harga, nama toko, atau teks tambahan dulu.', true);
    b.disabled = true;
    try {
      const files = [];
      const album = albumAktif;
      for (let i = 0; i < items.length; i++) {
        b.textContent = 'Membuat ' + (i + 1) + ' dari ' + items.length + '…';
        const it = items[i];
        const img = await gambarCap(it);
        const c = await renderCap(img, cap.harga[it.id], s);
        const blob = await kanvasKeBlob(c, 'image/jpeg', 0.9);
        const dasar = it.nama.replace(/\.[^.]+$/, '');
        files.push({ file: new File([blob], dasar + ' - harga.jpg', { type: 'image/jpeg' }), nama: dasar + ' - harga' });
        // Harga yang diketik ikut disimpan ke data produk foto aslinya.
        const h = angkaSaja(cap.harga[it.id]);
        if (h && String(it.harga) !== h) {
          api('simpanProduk', { id: it.id, produk: it.produk || '', harga: h, stok: it.stok, label: it.label || '' }, { diam: true })
            .then((r) => { it.harga = r.harga; }).catch(() => {});
        }
      }
      await new Promise((r) => { window.addEventListener('popstate', () => setTimeout(r, 60), { once: true }); history.back(); });
      keluarModePilih();
      const baru = [];
      files.forEach((f) => { baru.push.apply(baru, antreUnggah([f.file], album, false, { nama: f.nama })); });
      minta({
        judul: files.length + ' foto berharga jadi',
        teks: 'Foto baru sedang disimpan ke album "' + album.nama + '" (foto asli tetap ada). Mau langsung dibagikan ke WhatsApp/status?',
        ok: 'Bagikan'
      }, async () => { bagikan(baru); });
    } catch (e) {
      tanganiError(e);
    } finally {
      b.disabled = false;
      b.textContent = 'Buat ' + cap.items.length + ' foto';
    }
  });
  $('tombolCapPilih').addEventListener('click', () => {
    if (!dipilih.size) return toast('Pilih foto dulu.');
    bukaCap(Array.from(dipilih).map((id) => isi.find((i) => i.id === id)).filter(Boolean));
  });

  /* ============================== Unggah ============================== */

  function menuTambahIsi() {
    bukaLembar('Tambah ke "' + albumAktif.nama + '"', [
      { teks: '📷  Ambil foto', aksi: () => el.pilihFoto.click() },
      { teks: '🎥  Rekam video', aksi: () => el.pilihVideo.click() },
      { teks: '🖼️  Pilih dari galeri', aksi: () => el.pilihGaleri.click() },
      { teks: '📁  Pilih dari album Galeri / folder HP', sub: 'Buka aplikasi Galeri atau File Saya, lalu masuk ke albumnya', aksi: () => $('pilihFolder').click() },
      { teks: '🎵  Pilih musik / audio (MP3, MP4)', aksi: () => $('pilihAudio').click() }
    ]);
  }

  [el.pilihFoto, el.pilihVideo, el.pilihGaleri, $('pilihAudio'), $('pilihFolder')].forEach((input) => {
    input.addEventListener('change', () => {
      const files = Array.from(input.files || []);
      const dariKamera = input === el.pilihFoto || input === el.pilihVideo;
      input.value = '';
      if (files.length && albumAktif) antreUnggah(files, albumAktif, dariKamera);
    });
  });

  // Di PC: seret file dari folder (Explorer) ke layar album untuk mengunggah.
  let hitungSeret = 0;
  const adaFile = (ev) => ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes('Files');
  window.addEventListener('dragenter', (ev) => {
    if (!adaFile(ev) || !albumAktif || el.layarIsi.hidden) return;
    ev.preventDefault(); hitungSeret++; document.body.classList.add('seret');
  });
  window.addEventListener('dragover', (ev) => { if (adaFile(ev)) ev.preventDefault(); });
  window.addEventListener('dragleave', () => { hitungSeret = Math.max(0, hitungSeret - 1); if (!hitungSeret) document.body.classList.remove('seret'); });
  window.addEventListener('drop', (ev) => {
    if (!adaFile(ev)) return;
    ev.preventDefault(); hitungSeret = 0; document.body.classList.remove('seret');
    if (!albumAktif || el.layarIsi.hidden) return toast('Buka albumnya dulu, lalu seret file ke sini.');
    const files = Array.from(ev.dataTransfer.files || []);
    if (files.length) antreUnggah(files, albumAktif, false);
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
      const jenis = jenisDariMime(mime);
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
    rapikanJenis([item]);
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
    const jenis = jenisDariMime(mime);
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
      nama = (jenis === 'video' ? 'Video ' : jenis === 'foto' ? 'Foto ' : jenis === 'audio' ? 'Audio ' : 'File ') + capWaktu() + '.' + (ext && ext.length <= 4 && nama.includes('.') ? ext : ekstensiDariMime(outMime));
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
      mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp', pdf: 'application/pdf',
      mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac' })[ext] || 'application/octet-stream';
  }
  function ekstensiDariMime(mime) {
    return ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic',
      'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp', 'application/pdf': 'pdf',
      'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/aac': 'aac', 'audio/flac': 'flac' })[mime] || 'bin';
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
        if (pakaiInput && !nilai && !opsi.izinKosong) { el.dialogError.textContent = 'Isian tidak boleh kosong.'; return; }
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
    if (st.layar !== 'edit') $('editor').hidden = true;
    if (st.layar !== 'cap') $('layarCap').hidden = true;
    $('lembarAi').hidden = true;
    $('lembarProduk').hidden = true;
    if (st.layar === 'pdf' || st.layar === 'edit' || st.layar === 'cap') { history.back(); return; }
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
  el.inputCari.addEventListener('input', () => { gambarAlbum(); jadwalCariSemua(); });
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
