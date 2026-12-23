let _bank = null;
const BANK_MAX_W = 900;

// ── Muat mammoth.js (pembaca .docx) saat pertama dibutuhkan
function bankMuatMammoth() {
  return new Promise((ok, gagal) => {
    if (window.mammoth) return ok();
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/mammoth@1.6.0/mammoth.browser.min.js';
    s.onload = () => ok();
    s.onerror = () => gagal(new Error('Gagal memuat pembaca Word (cek internet).'));
    document.head.appendChild(s);
  });
}

// ── Kompres gambar → WebP, lebar maks BANK_MAX_W
function bankKompres(b64, mime) {
  return new Promise(res => {
    const asli = 'data:' + mime + ';base64,' + b64;
    const img = new Image();
    img.onload = () => {
      let w = img.width, h = img.height;
      if (w > BANK_MAX_W) { h = Math.round(h * BANK_MAX_W / w); w = BANK_MAX_W; }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
      x.drawImage(img, 0, 0, w, h);
      let u = c.toDataURL('image/webp', 0.75);
      if (u.indexOf('data:image/webp') !== 0) u = c.toDataURL('image/jpeg', 0.75);
      res(u.length < asli.length ? u : asli);
    };
    img.onerror = () => res(asli);
    img.src = asli;
  });
}

// ════════════════ PARSER ════════════════
// Hapus awalan teks (mis. "A." / "1." / "KIRI:") dari teks pertama elemen, kembalikan innerHTML
function bankBuangAwalan(el, re) {
  const c = el.cloneNode(true);
  const tw = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = tw.nextNode())) {
    if (n.nodeValue.trim() === '') continue;
    n.nodeValue = n.nodeValue.replace(/^\s+/, '').replace(re, '');
    break;
  }
  return c.innerHTML.trim();
}

function bankBacaBlok(html) {
  const box = document.createElement('div');
  // Baris baru lunak (Shift+Enter) di dalam paragraf dipecah menjadi paragraf sendiri,
  // agar penanda/nomor/opsi/KUNCI yang ditulis "menempel" dengan Shift+Enter tetap terbaca.
  box.innerHTML = html.replace(/<p>([\s\S]*?)<\/p>/g, (m, d) => '<p>' + d.replace(/<br\s*\/?>/gi, '</p><p>') + '</p>');
  const blok = [];
  Array.from(box.children).forEach(el => {
    if (el.tagName === 'OL' || el.tagName === 'UL') {
      el.querySelectorAll(':scope > li').forEach(li => {
        const p = document.createElement('p'); p.innerHTML = li.innerHTML; blok.push(p);
      });
    } else blok.push(el);
  });
  const raw = { soal: [], wacana: [], warn: [] };
  let cur = null, wac = null;
  const selesai = () => { if (cur) { raw.soal.push(cur); cur = null; } };
  const adaKonten = el => (el.textContent || '').trim() !== '' || !!el.querySelector('img,table');

  for (const el of blok) {
    const t = (el.textContent || '').trim();
    let m;
    if ((m = t.match(/^\[WACANA\s+(\d+)\s*[-–—]\s*(\d+)\s*\]$/i))) {
      selesai(); wac = { id: 'W' + (raw.wacana.length + 1), dari: +m[1], sampai: +m[2], html: '' }; continue;
    }
    if (/^\[\/WACANA\]$/i.test(t)) { if (wac) { raw.wacana.push(wac); wac = null; } continue; }
    if (wac) { wac.html += el.outerHTML; continue; }
    if ((m = t.match(/^\[(PGK|PG|BS|MJ)\]$/i))) {
      selesai();
      cur = { tipe: m[1].toUpperCase(), no: null, soal: '', opsi: [], pernyataan: [], kiri: [], kanan: [], kunci: null, _last: null };
      continue;
    }
    if (!cur) {
      if (raw.soal.length && t) raw.warn.push('Teks di luar penanda diabaikan: "' + t.slice(0, 40) + '"');
      continue;
    }
    if ((m = t.match(/^KUNCI\s*:\s*(.*)$/i))) { cur.kunci = m[1].trim(); cur._last = null; continue; }
    if (!adaKonten(el)) continue;

    if (cur.tipe === 'MJ' && /^KIRI\s*:/i.test(t)) {
      cur._last = { k: String(cur.kiri.length + 1), html: bankBuangAwalan(el, /^KIRI\s*:\s*/i) };
      cur.kiri.push(cur._last); continue;
    }
    if (cur.tipe === 'MJ' && /^KANAN\s*:/i.test(t)) {
      cur._last = { k: String.fromCharCode(65 + cur.kanan.length), html: bankBuangAwalan(el, /^KANAN\s*:\s*/i) };
      cur.kanan.push(cur._last); continue;
    }
    if ((cur.tipe === 'PG' || cur.tipe === 'PGK') && (m = t.match(/^([A-Ea-e])\s*[.)]\s*/))) {
      let h = bankBuangAwalan(el, /^[A-Ea-e]\s*[.)]\s*/);
      const tetap = /\[TETAP\]/i.test(h);
      h = h.replace(/\s*\[TETAP\]/ig, '');
      cur._last = { k: m[1].toUpperCase(), html: h, tetap };
      cur.opsi.push(cur._last); continue;
    }
    if (cur.tipe === 'BS' && (m = t.match(/^([a-eA-E])\s*[.)]\s*/))) {
      cur._last = { k: m[1].toLowerCase(), html: bankBuangAwalan(el, /^[a-eA-E]\s*[.)]\s*/) };
      cur.pernyataan.push(cur._last); continue;
    }
    if (cur.no === null && (m = t.match(/^(\d+)\s*[.)]\s*/))) {
      cur.no = +m[1];
      cur.soal += '<p>' + bankBuangAwalan(el, /^\d+\s*[.)]\s*/) + '</p>'; continue;
    }
    if (cur._last) cur._last.html += el.outerHTML;   // gambar/tabel lanjutan milik opsi terakhir
    else cur.soal += el.outerHTML;
  }
  selesai();
  return raw;
}

function bankSusun(raw) {
  const warn = raw.warn.slice();
  const soal = [], kunci = {};
  raw.soal.forEach((q, i) => {
    const id = i + 1, masalah = [];
    const out = { id, tipe: q.tipe, wacana: null, soal: q.soal };
    const w = raw.wacana.find(x => q.no !== null && q.no >= x.dari && q.no <= x.sampai);
    if (w) out.wacana = w.id;
    if (q.no === null) masalah.push('Nomor soal (mis. "1.") tidak ditemukan');
    if (!q.soal.trim()) masalah.push('Teks soal kosong');
    const kRaw = (q.kunci || '').trim();
    if (!kRaw) masalah.push('KUNCI belum ditulis');

    if (q.tipe === 'PG' || q.tipe === 'PGK') {
      out.opsi = q.opsi.map(o => ({ k: o.k, html: o.html, tetap: o.tetap }));
      if (q.opsi.length < 2) masalah.push('Opsi kurang dari 2');
      const hurufAda = q.opsi.map(o => o.k);
      if (new Set(hurufAda).size !== hurufAda.length) masalah.push('Huruf opsi dobel');
      if (kRaw) {
        const hs = Array.from(new Set(kRaw.toUpperCase().replace(/[^A-E]/g, '').split(''))).sort();
        if (!hs.length) masalah.push('Kunci tidak valid: "' + kRaw + '"');
        else if (hs.some(h => !hurufAda.includes(h))) masalah.push('Kunci "' + hs.join(',') + '" tidak ada di opsi (' + hurufAda.join('') + ')');
        else if (q.tipe === 'PG') { if (hs.length !== 1) masalah.push('PG hanya boleh 1 kunci'); else kunci[id] = hs[0]; }
        else kunci[id] = hs;
      }
    } else if (q.tipe === 'BS') {
      out.pernyataan = q.pernyataan.map(p => ({ k: p.k, html: p.html }));
      if (!q.pernyataan.length) masalah.push('Pernyataan (a. b. c.) tidak ditemukan');
      if (kRaw) {
        const arr = kRaw.split(/[,;]/).map(s => s.trim().toUpperCase()).filter(Boolean)
          .map(s => (s === 'B' || s === 'BENAR') ? 'BENAR' : (s === 'S' || s === 'SALAH') ? 'SALAH' : '?');
        if (arr.includes('?')) masalah.push('Kunci BS harus BENAR/SALAH');
        else if (arr.length !== q.pernyataan.length) masalah.push('Jumlah kunci (' + arr.length + ') ≠ jumlah pernyataan (' + q.pernyataan.length + ')');
        else kunci[id] = arr;
      }
    } else if (q.tipe === 'MJ') {
      out.kiri = q.kiri.map(p => ({ k: p.k, html: p.html }));
      out.kanan = q.kanan.map(p => ({ k: p.k, html: p.html }));
      if (!q.kiri.length) masalah.push('Baris "KIRI:" tidak ditemukan');
      if (q.kanan.length < 2) masalah.push('Baris "KANAN:" kurang dari 2');
      if (kRaw) {
        const peta = {}; let m; const re = /(\d+)\s*[-=:]\s*([A-Za-z])/g;
        while ((m = re.exec(kRaw))) peta[m[1]] = m[2].toUpperCase();
        const hurufKanan = q.kanan.map(p => p.k);
        const kurang = q.kiri.filter(p => !peta[p.k]).map(p => p.k);
        const ngawur = Object.keys(peta).filter(k => !q.kiri.some(p => p.k === k) || !hurufKanan.includes(peta[k]));
        if (kurang.length) masalah.push('Kunci belum lengkap untuk nomor kiri: ' + kurang.join(','));
        else if (ngawur.length) masalah.push('Kunci menunjuk item yang tidak ada: ' + ngawur.join(','));
        else kunci[id] = peta;
      }
    }
    out._masalah = masalah; out._noAsli = q.no;
    soal.push(out);
  });
  raw.wacana.forEach(w => {
    if (!soal.some(s => s.wacana === w.id)) warn.push('Wacana ' + w.dari + '-' + w.sampai + ' tidak dipakai soal mana pun (cek rentang nomor).');
  });
  return { soal, wacana: raw.wacana.map(w => ({ id: w.id, html: w.html })), kunci, warn };
}

async function bankBacaFile(ev) {
  const f = ev.target.files[0]; if (!f) return;
  const info = document.getElementById('bk-info');
  if (!/\.docx$/i.test(f.name)) { tampilNotif('⚠️', 'Gunakan file .docx (simpan ulang dari Word jika masih .doc).'); return; }
  info.innerText = '⏳ Membaca ' + f.name + ' ...';
  try {
    await bankMuatMammoth();
    const buf = await f.arrayBuffer();
    const r = await mammoth.convertToHtml({ arrayBuffer: buf }, {
      convertImage: mammoth.images.imgElement(img =>
        img.read('base64').then(b => bankKompres(b, img.contentType)).then(src => ({ src })))
    });
    _bank = bankSusun(bankBacaBlok(r.value));
    _bank.mammothWarn = (r.messages || []).map(m => m.message);
    info.innerText = '✅ ' + f.name;
    bankRender();
  } catch (e) {
    _bank = null;
    info.innerText = '❌ Gagal membaca file';
    tampilNotif('❌', 'Gagal membaca file:\n' + (e.message || e));
  }
}

function bankKunciTeks(q, k) {
  if (k === undefined) return '—';
  if (q.tipe === 'PGK') return k.join(', ');
  if (q.tipe === 'BS') return q.pernyataan.map((p, i) => p.k + '=' + k[i]).join('  ');
  if (q.tipe === 'MJ') return Object.keys(k).map(a => a + '→' + k[a]).join('  ');
  return k;
}

function bankRender() {
  const b = _bank, hit = { PG: 0, PGK: 0, BS: 0, MJ: 0 };
  let err = 0, nGambar = 0;
  b.soal.forEach(q => { hit[q.tipe]++; err += q._masalah.length; });
  const semuaHtml = b.soal.map(q => JSON.stringify(q)).join('') + b.wacana.map(w => w.html).join('');
  nGambar = (semuaHtml.match(/<img/g) || []).length;
  const kb = Math.round((JSON.stringify({ soal: b.soal, wacana: b.wacana }).length) / 1024);

  let h = '<div class="d-flex flex-wrap gap-2 align-items-center">' +
    '<span class="badge bg-primary fs-6">' + b.soal.length + ' soal</span>' +
    '<span class="badge bg-secondary">PG ' + hit.PG + '</span><span class="badge bg-success">PGK ' + hit.PGK + '</span>' +
    '<span class="badge bg-info text-dark">BS ' + hit.BS + '</span><span class="badge bg-warning text-dark">MJ ' + hit.MJ + '</span>' +
    '<span class="badge bg-light text-dark border">🖼️ ' + nGambar + ' gambar</span>' +
    '<span class="badge bg-light text-dark border">📦 ' + kb + ' KB</span>' +
    '<span class="badge bg-light text-dark border">📖 ' + b.wacana.length + ' wacana</span></div>';
  if (err) h += '<div class="alert alert-danger py-2 mt-2 mb-0" style="font-size:0.85rem;">❌ ' + err + ' masalah ditemukan. Perbaiki file Word lalu upload ulang.</div>';
  else if (b.soal.length) h += '<div class="alert alert-success py-2 mt-2 mb-0" style="font-size:0.85rem;">✅ Semua soal valid. Periksa pratinjau lalu klik TERBITKAN.</div>';
  else h += '<div class="alert alert-warning py-2 mt-2 mb-0">Tidak ada soal terbaca. Pastikan ada penanda [PG], [PGK], [BS], atau [MJ].</div>';
  if (kb > 6000) h += '<div class="alert alert-warning py-2 mt-2 mb-0" style="font-size:0.85rem;">⚠️ Ukuran besar (' + kb + ' KB). Kurangi jumlah/ukuran gambar.</div>';
  b.warn.slice(0, 6).forEach(w => { h += '<div class="text-warning" style="font-size:0.8rem;">⚠️ ' + w + '</div>'; });
  const mw = (b.mammothWarn || []).filter(m => !/^Unrecognised paragraph style/i.test(m));
  if (mw.length) h += '<div class="text-muted" style="font-size:0.78rem;">ℹ️ Catatan pembaca: ' + mw.slice(0, 3).join(' | ') + '. (Rumus Word tidak terbaca; jadikan gambar.)</div>';
  document.getElementById('bk-ringkas').innerHTML = h;

  const wTampil = {};
  let p = '';
  b.soal.forEach(q => {
    if (q.wacana && !wTampil[q.wacana]) {
      wTampil[q.wacana] = 1;
      const w = b.wacana.find(x => x.id === q.wacana);
      if (w) p += '<div class="card border-info mb-2"><div class="card-header bg-info bg-opacity-10 fw-bold py-1">📖 Wacana</div><div class="card-body py-2 bk-isi">' + w.html + '</div></div>';
    }
    const badge = { PG: 'bg-secondary', PGK: 'bg-success', BS: 'bg-info text-dark', MJ: 'bg-warning text-dark' }[q.tipe];
    p += '<div class="card mb-2 ' + (q._masalah.length ? 'border-danger' : '') + '"><div class="card-body py-2">' +
      '<div class="d-flex gap-2 align-items-center mb-1"><b>No. ' + q.id + '</b><span class="badge ' + badge + '">' + q.tipe + '</span>' +
      '<span class="ms-auto badge bg-success bg-opacity-10 text-success border border-success">Kunci: ' + bankKunciTeks(q, b.kunci[q.id]) + '</span></div>' +
      q._masalah.map(m => '<div class="text-danger fw-bold" style="font-size:0.82rem;">❌ ' + m + '</div>').join('') +
      '<div class="bk-isi">' + q.soal + '</div>';
    if (q.opsi) q.opsi.forEach(o => {
      const benar = (q.tipe === 'PG' && b.kunci[q.id] === o.k) || (q.tipe === 'PGK' && (b.kunci[q.id] || []).includes(o.k));
      p += '<div class="d-flex gap-2 py-1 ' + (benar ? 'bg-success bg-opacity-10 rounded' : '') + '"><b>' + o.k + '.</b><div class="bk-isi">' + o.html + (o.tetap ? ' <span class="badge bg-dark">TETAP</span>' : '') + '</div></div>';
    });
    if (q.pernyataan) q.pernyataan.forEach((o, i) => {
      p += '<div class="d-flex gap-2 py-1"><b>' + o.k + '.</b><div class="bk-isi flex-grow-1">' + o.html + '</div><span class="badge ' + ((b.kunci[q.id] || [])[i] === 'BENAR' ? 'bg-success' : 'bg-danger') + '">' + ((b.kunci[q.id] || [])[i] || '?') + '</span></div>';
    });
    if (q.tipe === 'MJ') {
      p += '<div class="row"><div class="col-6">' + q.kiri.map(o => '<div class="py-1"><b>' + o.k + '.</b> <span class="bk-isi">' + o.html + '</span></div>').join('') + '</div>' +
        '<div class="col-6">' + q.kanan.map(o => '<div class="py-1"><b>' + o.k + '.</b> <span class="bk-isi">' + o.html + '</span></div>').join('') + '</div></div>';
    }
    p += '</div></div>';
  });
  const pv = document.getElementById('bk-preview');
  pv.innerHTML = p;
  pv.querySelectorAll('.bk-isi').forEach(e => { e.innerHTML = bidiRapikan(e.innerHTML); });
  pv.querySelectorAll('img').forEach(i => { i.style.maxWidth = '100%'; i.style.height = 'auto'; });
  pv.querySelectorAll('table').forEach(t => { t.className = 'table table-bordered table-sm w-auto'; });
  document.getElementById('bk-btn-terbit').disabled = !(b.soal.length && err === 0);
}

function bankTerbitkan() {
  if (!_bank || !_bank.soal.length) return;
  const g = id => document.getElementById(id).value.trim();
  const meta = { mapel: g('bk-mapel'), kelas: g('bk-kelas'), tglMulai: g('bk-mulai'), tglSelesai: g('bk-selesai'), durasi: parseInt(g('bk-durasi')) || 90 };
  if (!meta.mapel || !meta.kelas) { tampilNotif('⚠️', 'Mata Pelajaran dan Kelas wajib diisi!'); return; }
  if (!meta.tglMulai || !meta.tglSelesai) { tampilNotif('⚠️', 'Waktu mulai dan selesai wajib diisi!'); return; }
  if (new Date(meta.tglMulai) >= new Date(meta.tglSelesai)) { tampilNotif('⚠️', 'Waktu selesai harus lebih besar dari waktu mulai!'); return; }
  const soalBersih = _bank.soal.map(q => { const c = Object.assign({}, q); delete c._masalah; delete c._noAsli; return c; });
  const soalJson = JSON.stringify({ soal: soalBersih, wacana: _bank.wacana });
  const kunciJson = JSON.stringify(_bank.kunci);
  const btn = document.getElementById('bk-btn-terbit');
  btn.innerText = '⏳ Menyimpan...'; btn.disabled = true;
  const pulih = () => { btn.innerText = '3️⃣ TERBITKAN'; btn.disabled = false; };
  google.script.run
    .withSuccessHandler(res => {
      pulih();
      if (res.status === 'success') tampilNotif('✅', 'BERHASIL!\n' + res.jumlah + ' soal tersimpan.\nToken Ujian: ' + res.token);
      else tampilNotif('❌', 'Gagal: ' + res.msg);
    })
    .withFailureHandler(err => { pulih(); tampilNotif('❌', 'Error Server: ' + err); })
    .simpanUjianDocx(meta, soalJson, kunciJson);
}

const BD_L = '\\u0610-\\u061A\\u0620-\\u063F\\u0641-\\u065F\\u0670-\\u06D3\\u06D5-\\u06DC\\u06DF-\\u06E8\\u06EA-\\u06ED\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF';
const BD_TOK = new RegExp('([' + BD_L + '\\u0640]+)|(\\s+)|([^\\s' + BD_L + '\\u0640]+)', 'g');
const BD_ADA = new RegExp('[' + BD_L + ']');
const BD_SEP = /^\s*[-–—ـ,،؛]+\s*$/;

function bidiPecahNode(s) {
  if (!BD_ADA.test(s)) return null;
  const tok = []; let m; BD_TOK.lastIndex = 0;
  while ((m = BD_TOK.exec(s))) {
    if (m[1] !== undefined) tok.push({ t: BD_ADA.test(m[1]) ? 'A' : 'O', v: m[1] });
    else if (m[2] !== undefined) tok.push({ t: 'S', v: m[2] });
    else tok.push({ t: 'O', v: m[3] });
  }
  // gabung kata Arab yang dipisah spasi biasa menjadi satu frasa
  const it = [];
  for (let i = 0; i < tok.length; i++) {
    if (tok[i].t === 'A') {
      let v = tok[i].v, n = 1;
      while (i + 2 < tok.length && tok[i + 1].t === 'S' && tok[i + 2].t === 'A') { v += tok[i + 1].v + tok[i + 2].v; n++; i += 2; }
      it.push({ ph: true, v: v, n: n });
    } else {
      const last = it[it.length - 1];
      if (last && !last.ph) last.v += tok[i].v; else it.push({ ph: false, v: tok[i].v });
    }
  }
  const frasa = it.filter(x => x.ph);
  if (frasa.length < 2 || frasa.some(x => x.n > 3)) return null;         // kalimat biasa → biarkan
  let daftar = false;
  for (let i = 0; i + 2 < it.length; i++) if (it[i].ph && it[i + 2].ph && BD_SEP.test(it[i + 1].v)) { daftar = true; break; }
  return daftar ? it : null;
}

function bidiRapikan(html) {
  if (!html || !BD_ADA.test(html)) return html;
  const box = document.createElement('div'); box.innerHTML = html;
  const tw = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), nodes = []; let n;
  while ((n = tw.nextNode())) nodes.push(n);
  let ubah = false;
  nodes.forEach(t => {
    const it = bidiPecahNode(t.nodeValue); if (!it) return;
    const frag = document.createDocumentFragment();
    it.forEach(x => {
      if (x.ph) { const b = document.createElement('bdi'); b.setAttribute('dir', 'rtl'); b.textContent = x.v; frag.appendChild(b); }
      else frag.appendChild(document.createTextNode(x.v));
    });
    let a = t.parentNode;
    while (a && a !== box && !/^(P|LI|TD|TH|DIV|H[1-6])$/.test(a.tagName)) a = a.parentNode;
    if (a && a !== box) a.setAttribute('dir', 'ltr');                     // paragraf mengalir kiri-ke-kanan
    t.parentNode.replaceChild(frag, t); ubah = true;
  });
  return ubah ? box.innerHTML : html;
}
function _hitungSkorDocx(kunci, jawabanArr) {
  const ids = Object.keys(kunci);
  let poin = 0, maks = 0;
  ids.forEach(id => {
    const k = kunci[id];
    const ans = String(jawabanArr[parseInt(id) - 1] || "").trim().toUpperCase();
    const kosong = (!ans || ans === "-");
    if (typeof k === "string") {                                                // PG
      maks += 1;
      if (!kosong && ans === k) poin += 1;
    } else if (Array.isArray(k) && k.length && String(k[0]).length > 1) {      // BS
      maks += k.length;
      if (kosong) return;
      const p = ans.split("|");
      k.forEach((x, i) => { if (p[i] === x) poin += 1; });
    } else if (Array.isArray(k)) {                                              // PGK
      maks += k.length;
      if (kosong) return;
      const dj = Array.from(new Set(ans.replace(/[^A-E]/g, "").split(""))).filter(Boolean);
      let s = 0; dj.forEach(h => { s += k.includes(h) ? 1 : -1; });
      poin += Math.max(0, s);
    } else {                                                                    // MJ
      const kk = Object.keys(k);
      maks += kk.length;
      if (kosong) return;
      const m = {}; ans.split("|").forEach(x => { const t = x.match(/^(\d+)-([A-Z])$/); if (t) m[t[1]] = t[2]; });
      kk.forEach(x => { if (m[x] === String(k[x]).toUpperCase()) poin += 1; });
    }
  });
  return { poin: Math.round(poin * 100) / 100, maks: maks };
}

