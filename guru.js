// Fungsi Mode Guru: bentuk datanya sama dengan Code.gs lama
import { auth as authSiswa, getAuth, getFirestore, signInWithEmailAndPassword, doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, onSnapshot, query, where, writeBatch, Timestamp } from "./firebase.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
// Login guru dipisah dari login siswa agar tidak saling menimpa
const appGuru = initializeApp(authSiswa.app.options, "guru");
const auth = getAuth(appGuru), db = getFirestore(appGuru);
export function _hitungSkorDocx(kunci, jawabanArr) {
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

function _tipeDariKunci(k) {
  if (typeof k === "string") return "PG";
  if (Array.isArray(k)) return (k.length && String(k[0]).length > 1) ? "BS" : "PGK";
  return "MJ";
}


const tanda = p => [p.status, p.event, p.pelanggaran].join("|");
const bolehHapus = async l => {
  const jalan = (await semua("ujian")).filter(u => u.selesai.toDate() > new Date()).map(u => u.id);
  return l.filter(p => p.status === "selesai" || !jalan.includes(p.token));
};
const ok = (x = {}) => ({ status: "success", ...x }), no = msg => ({ status: "error", msg });
const semua = async n => (await getDocs(collection(db, n))).docs.map(d => ({ id: d.id, ...d.data() }));
const banyak = async (list, f) => { for (let i = 0; i < list.length; i += 400) { const b = writeBatch(db); list.slice(i, i + 400).forEach(x => f(b, x)); await b.commit(); } };
const iso = t => t?.toDate ? t.toDate().toISOString() : "";
const waktu = v => { const d = new Date(v); return Timestamp.fromDate(isNaN(d) ? new Date() : d); };
const ambil = async (n, id) => (await getDoc(doc(db, n, id))).data();
const soalTeks = async (t, n) => (await Promise.all([...Array(n).keys()].map(i => ambil("soal", t + "_" + i)))).map(d => d.isi).join("");

async function simpanPaket(token, info, soalJson, kunciJson) {
  const soal = JSON.parse(soalJson).soal, hit = { PGK: 0, BS: 0, MJ: 0 };
  soal.forEach(q => { if (q.tipe in hit) hit[q.tipe]++; });
  const bagian = soalJson.match(/[\s\S]{1,300000}/g);
  for (let i = 0; i < bagian.length; i++) await setDoc(doc(db, "soal", token + "_" + i), { isi: bagian[i] });
  await setDoc(doc(db, "kunci", token), { isi: kunciJson });
  await setDoc(doc(db, "ujian", token), { ...info, jumlah: soal.length, pgk: hit.PGK, bs: hit.BS, mj: hit.MJ, bagian: bagian.length });
  return soal.length;
}
async function rowsUjian() {
  return [[], ...(await semua("ujian")).map(u => [u.id, u.mapel, u.kelas || "", "", u.jumlah - u.pgk - u.bs - u.mj, u.jumlah, "", "", u.id, iso(u.mulai), iso(u.selesai), true, u.pgk, u.bs, u.mj, "", u.durasi, "DOCX"])];
}
const rowsSiswa = async () => [["NIS","Nama","Kelas"], ...(await semua("siswa")).map(s => [s.id, s.nama, s.kelas]).sort((a, b) => (a[2] + a[1]).localeCompare(b[2] + b[1]))];

// Log realtime: hanya kelas dan tanggal yang dipilih
let kunciPantau, pantau, stop, lepas, peserta = [];
function pantauPeserta() {
  const k = document.getElementById("log-kelas").value, t = document.getElementById("log-tgl").value;
  const kunci = k && t ? t + "|" + k : "";
  if (pantau && kunci === kunciPantau) return pantau;
  stop?.(); lepas?.(); stop = null; peserta = []; kunciPantau = kunci;
  if (!kunci) return pantau = Promise.resolve();
  const saring = k === "*" ? where("hari", "==", t) : where("hk", "==", kunci);
  return pantau = new Promise((res, rej) => {
    lepas = res;
    stop = onSnapshot(query(collection(db, "peserta"), saring),
      q => { peserta = q.docs.map(d => ({ id: d.id, ...d.data() })); res(); setTimeout(() => window.muatLogTabel(), 0); },
      e => { pantau = null; rej(e); });
  });
}
// Daftar kelas disimpan dalam 1 dokumen supaya tidak membaca semua siswa
const lupaKelas = () => deleteDoc(doc(db, "pengaturan", "kelas"));

async function ubahSesi(id, f) {
  const token = id.split("|")[0], u = await ambil("ujian", token);
  if (!u) return no("Ujian tidak ditemukan.");
  await updateDoc(doc(db, "ujian", token), { sesi: f(u.sesi || []) });
  return ok();
}

window.cekPasswordAdmin = async () => {
  const el = id => document.getElementById(id);
  try {
    const { user } = await signInWithEmailAndPassword(auth, el("input-email-admin").value.trim(), el("input-pw-admin").value);
    if (!(await ambil("admins", user.uid))) throw new Error("bukan admin");
    window.tutupModalAdmin();
    el("login-section").classList.add("hidden");
    el("admin-section").classList.remove("hidden");
    window.switchTab("bank");
  } catch (e) { el("pesan-pw-salah").classList.remove("hidden"); el("pesan-pw-salah").textContent = "Gagal masuk: " + (e.code || e.message); }
};

// Impor data lama: CSV BANK_SOAL + CSV UJIAN + file JSON dari Drive
function csv(t) {
  const out = [[]]; let v = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { v += c; i++; } else q = false; } else v += c; }
    else if (c === '"') q = true;
    else if (c === ",") { out.at(-1).push(v); v = ""; }
    else if (c === "\n") { out.at(-1).push(v.replace(/\r$/, "")); v = ""; out.push([]); }
    else v += c;
  }
  out.at(-1).push(v); return out;
}
window.imporLama = async input => {
  const info = document.getElementById("impor-info");
  try {
    const files = [...input.files], cari = f => files.find(f);
    const fb = cari(f => /BANK_SOAL.*\.csv$/i.test(f.name)), fu = cari(f => /UJIAN\.csv$/i.test(f.name) && !/BANK/i.test(f.name));
    if (!fb || !fu) throw new Error("Pilih juga CSV BANK_SOAL dan CSV UJIAN.");
    const bank = csv(await fb.text()), ujian = csv(await fu.text());
    let n = 0; const lewat = [];
    for (const u of ujian.slice(1)) {
      const b = bank.find(x => x[0] === u[0]), f = cari(f => f.name.startsWith(u[0]) && /\.json$/i.test(f.name));
      if (!b || !f || !u[8]) { if (u[0]) lewat.push(u[1] + " " + u[2]); continue; }
      info.textContent = "Mengimpor " + u[1] + " " + u[2] + "...";
      await simpanPaket(u[8].trim().toUpperCase(), { mapel: u[1], kelas: u[2], mulai: waktu(u[9]), selesai: waktu(u[10]), durasi: +u[16] || 90 }, await f.text(), b[2]);
      n++;
    }
    info.textContent = n + " ujian diimpor, token sama seperti lama." + (lewat.length ? " Dilewati: " + lewat.join(", ") : "");
  } catch (e) { info.textContent = "Gagal: " + e.message; }
};

export default {
  async simpanUjianDocx(m, soalJson, kunciJson) {
    const token = "TK-" + Math.random().toString(36).slice(2, 8).toUpperCase();
    const jumlah = await simpanPaket(token, { mapel: m.mapel, kelas: m.kelas, mulai: waktu(m.tglMulai), selesai: waktu(m.tglSelesai), durasi: m.durasi }, soalJson, kunciJson);
    return ok({ token, jumlah });
  },
  getDataUjian: rowsUjian,
  async editSoal(d) {
    if (d.token !== d.id) return no("Token tidak bisa diganti di versi ini.");
    await updateDoc(doc(db, "ujian", d.id), { mulai: waktu(d.mulai), selesai: waktu(d.selesai), durasi: d.durasi });
    return ok();
  },
  async hapusSoal(t) {
    const u = await ambil("ujian", t);
    for (let i = 0; i < (u?.bagian || 0); i++) await deleteDoc(doc(db, "soal", t + "_" + i));
    await deleteDoc(doc(db, "kunci", t)); await deleteDoc(doc(db, "ujian", t));
    return ok();
  },
  async getDataUntukSesi() {
    const sesi = (await semua("ujian")).flatMap(u => (u.sesi || []).map(s => [s.id, s.nama, u.id, u.mapel, s.nisList, s.mulai, s.selesai, s.aktif]));
    return { ujian: await rowsUjian(), siswa: await rowsSiswa(), sesi: [[], ...sesi], jumlahSesi: sesi.length + 1 };
  },
  simpanSesiUjian: d => ubahSesi(d.idUjian, l => [...l, { id: d.idUjian + "|" + Date.now(), nama: d.nama, nisList: d.nisList, mulai: d.mulai, selesai: d.selesai, aktif: true }]),
  editSesiUjian: d => ubahSesi(d.id, l => l.map(s => s.id === d.id ? { ...s, ...d } : s)),
  hapusSesiUjian: id => ubahSesi(id, l => l.filter(s => s.id !== id)),
  toggleAktifSesi: (id, aktif) => ubahSesi(id, l => l.map(s => s.id === id ? { ...s, aktif } : s)),
  async getLogAktivitas() {
    await pantauPeserta();
    return [["Waktu","Nama","Kelas","ID","Event","NIS","Status"], ...peserta.filter(p => p.sembunyi !== tanda(p)).map(p =>
      [iso(p.waktu), p.nama, p.kelas, p.token, p.event || "LOGIN", p.nis, p.status === "selesai" ? "SELESAI" : "SEDANG UJIAN", p.id])];
  },
  async resetStatusLogin(nis) {
    await pantauPeserta();
    const l = peserta.filter(p => p.nis === nis && p.status !== "selesai");
    await banyak(l, (b, p) => b.update(doc(db, "peserta", p.id), { uid: "", status: "ujian", usir: false, event: "DIRESET" }));
    return ok({ msg: "Reset berhasil, siswa bisa login ulang." });
  },
  async hapusSemuaLog() {
    await pantauPeserta();
    await banyak(await bolehHapus(peserta.filter(p => p.sembunyi !== tanda(p))), (b, p) => b.update(doc(db, "peserta", p.id), { sembunyi: tanda(p) }));
    return "Log dibersihkan. Hasil ujian tetap tersimpan.";
  },
  async hapusLogPilihan(ids) {
    await pantauPeserta();
    const l = await bolehHapus(peserta.filter(p => ids.includes(p.id)));
    await banyak(l, (b, p) => b.update(doc(db, "peserta", p.id), { sembunyi: tanda(p) }));
    return ok({ msg: l.length + " log dihapus. Siswa yang belum selesai pada ujian berjalan tetap tampil." });
  },
  async keluarkanOlehGuru(id) {
    await updateDoc(doc(db, "peserta", id), { usir: true, event: "DIKELUARKAN oleh pengawas" });
    return ok();
  },
  async editSiswa(d) { await updateDoc(doc(db, "siswa", d.nis), { nama: d.nama, kelas: d.kelas }); await lupaKelas(); return ok(); },
  async hapusSatuSiswa(nis) { await deleteDoc(doc(db, "siswa", nis)); await lupaKelas(); return ok(); },
  async simpanPengaturan(p) { await setDoc(doc(db, "pengaturan", "umum"), p, { merge: true }); return ok(); },
  async daftarKelas() {
    const ada = await ambil("pengaturan", "kelas");
    if (ada) return ada.daftar;
    const daftar = [...new Set((await semua("siswa")).map(x => x.kelas))].sort();
    await setDoc(doc(db, "pengaturan", "kelas"), { daftar });
    return daftar;
  },
  async getHasilLengkap() {
    const ujian = await rowsUjian(), kunci = Object.fromEntries((await semua("kunci")).map(k => [k.id, JSON.parse(k.isi)]));
    const hasil = (await semua("peserta")).filter(p => p.status === "selesai" && kunci[p.token]).map(p => {
      const h = _hitungSkorDocx(kunci[p.token], p.jawaban);
      return [iso(p.waktu), p.token, p.nama, p.kelas, p.jawaban.join(","), (h.maks ? h.poin / h.maks * 100 : 0).toFixed(2), h.poin, p.pelanggaran, ujian.find(u => u[0] === p.token)?.[1] || "-"];
    });
    return { hasil: [[], ...hasil], ujian };
  },
  async hapusHasilMapel(mapel) {
    const t = (await semua("ujian")).filter(u => u.mapel === mapel).map(u => u.id);
    const l = (await semua("peserta")).filter(p => p.status === "selesai" && t.includes(p.token));
    await banyak(l, (b, p) => b.delete(doc(db, "peserta", p.id)));
    return ok({ msg: l.length + " data hasil dihapus." });
  },
  getDataSiswa: rowsSiswa,
  async tambahSiswa(d) {
    if (await ambil("siswa", d.nis)) return no("NIS sudah terdaftar!");
    await setDoc(doc(db, "siswa", d.nis), { nama: d.nama, kelas: d.kelas }); await lupaKelas(); return ok();
  },
  async uploadBulkSiswa(l) {
    await banyak(l, (b, s) => b.set(doc(db, "siswa", s.nis), { nama: s.nama, kelas: s.kelas }));
    await lupaKelas();
    return ok({ msg: l.length + " siswa disimpan." });
  },
  async hapusSiswaKelas(k) {
    const l = (await semua("siswa")).filter(s => !k || s.kelas === k);
    await banyak(l, (b, s) => b.delete(doc(db, "siswa", s.id)));
    await lupaKelas();
    return ok({ msg: l.length + " siswa dihapus." });
  },
  async getDaftarUjianAnalisis() {
    const p = await semua("peserta");
    return (await semua("ujian")).map(u => ({ id: u.id, mapel: u.mapel, kelas: u.kelas, mode: "DOCX", jml: p.filter(x => x.token === u.id && x.status === "selesai").length }));
  },
  async getDataAnalisis(t) {
    const u = await ambil("ujian", t), kunci = JSON.parse((await ambil("kunci", t)).isi);
    const meta = Object.fromEntries(JSON.parse(await soalTeks(t, u.bagian)).soal.map(q => [q.id, q]));
    const soal = Object.keys(kunci).map(Number).sort((a, b) => a - b).map(id => {
      const tipe = _tipeDariKunci(kunci[id]), q = meta[id] || {};
      return { no: id, tipe, kunci: kunci[id], opsi: q.opsi?.map(o => o.k).sort(), pern: q.pernyataan?.map(x => x.k) };
    });
    const jawaban = (await semua("peserta")).filter(p => p.token === t && p.status === "selesai").map(p => ({ nama: p.nama, kelas: p.kelas, jwb: p.jawaban.join(",") }));
    return ok({ mode: "DOCX", mapel: u.mapel, kelas: u.kelas, soal, jawaban });
  }
};
