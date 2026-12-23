// Pengganti google.script.run: tampilan lama tetap, datanya dari Firestore
import { auth, db, signInAnonymously, doc, getDoc, setDoc, updateDoc, serverTimestamp, onSnapshot } from "./firebase.js";

import guru, { _hitungSkorDocx } from "./guru.js";

let ref = null;
const simpan = data => ref ? updateDoc(ref, data) : Promise.reject(new Error("Silakan login ulang."));
// Setelah halaman di-refresh, ambil lagi lokasi data siswa
auth.authStateReady().then(() => {
  const s = JSON.parse(sessionStorage.getItem("sesiUjian") || "null");
  if (s) ref = doc(db, "peserta", s.ujian.id + "_" + s.siswa.nis);
});

const api = {
  async loginSiswa(nis, token) {
    token = token.toUpperCase();
    const gagal = msg => ({ status: "error", msg });
    if (!nis || !token) return gagal("Isi NIS dan token.");
    const { user } = await signInAnonymously(auth);
    const [uj, sw] = await Promise.all([getDoc(doc(db, "ujian", token)), getDoc(doc(db, "siswa", nis))]);
    if (!uj.exists()) return gagal("Token salah!");
    if (!sw.exists()) return gagal("NIS tidak ditemukan!");
    const u = uj.data(), s = sw.data(), now = new Date();
    if (now < u.mulai.toDate()) return gagal("UJIAN BELUM DIMULAI!");
    if (now > u.selesai.toDate()) return gagal("WAKTU UJIAN SUDAH HABIS!");
    if (!u.bagian) return gagal("Ujian ini belum punya soal Word.");
    const sesi = u.sesi || [];
    if (sesi.length && !sesi.some(x => x.aktif && x.nisList.split(",").includes(nis) && now >= new Date(x.mulai) && now <= new Date(x.selesai)))
      return gagal("Anda tidak terdaftar pada sesi yang sedang berlangsung.");
    ref = doc(db, "peserta", token + "_" + nis);
    let draft = null;
    let idDraf = token + "_" + nis + "_" + crypto.randomUUID();
    const hari = new Date().toLocaleDateString("en-CA");
    try {
      await setDoc(ref, { hari, hk: hari + "|" + s.kelas, draf: idDraf, uid: user.uid, nis, token, nama: s.nama, kelas: s.kelas,
        status: "ujian", jawaban: [], pelanggaran: 0, waktu: serverTimestamp() });
    } catch (e) {
      if (e.code !== "permission-denied") throw e;
      const lama = await getDoc(ref).catch(() => null);
      // uid kosong = sudah di-reset guru; selain itu ditolak, di perangkat mana pun
      if (!lama || lama.data().status !== "ujian" || lama.data().uid !== "")
        return gagal("Anda sudah login atau selesai. Hubungi pengawas untuk reset.");
      await updateDoc(ref, { uid: user.uid });
      const p = lama.data();
      idDraf = p.draf || "";
      const simpanan = idDraf ? (await getDoc(doc(db, "draf", idDraf))).data() : null;
      const d = { ...p, ...simpanan }, jawaban = { 0: "" };
      (d.jawaban || []).forEach((j, i) => { if (j && j !== "-") jawaban[i + 1] = j; });
      const sisa = u.durasi * 60 - Math.floor((Date.now() - d.waktu.toMillis()) / 1000);
      draft = { jawaban, pelanggaran: d.pelanggaran, sisaDetik: Math.max(1, sisa) };
    }
    sessionStorage.setItem("idDraf", idDraf);
    return { status: "success", siswa: { nis, nama: s.nama, kelas: s.kelas }, draft,
      ujian: { id: token, mapel: u.mapel, link: "", durasi: u.durasi,
               jumlah: u.jumlah, pgk: u.pgk, bs: u.bs, mj: u.mj, mode: "DOCX" } };
  },
  async ambilSoalUjian(nis, token) {
    await auth.authStateReady();
    // Pantau perintah "Keluarkan" dari pengawas
    onSnapshot(doc(db, "peserta", token + "_" + nis), s => { if (s.data()?.usir) window.usirSiswa(); });
    const n = (await getDoc(doc(db, "ujian", token))).data().bagian;
    const isi = await Promise.all([...Array(n).keys()].map(i => getDoc(doc(db, "soal", token + "_" + i))));
    return { status: "success", data: isi.map(d => d.data().isi).join("") };
  },
  simpanDraft: p => {
    const isi = { jawaban: p.jawaban, pelanggaran: p.pelanggaran }, id = sessionStorage.getItem("idDraf");
    return id ? setDoc(doc(db, "draf", id), isi) : simpan(isi);
  },
  catatLog: (nama, kelas, id, event) => simpan({ event }),
  async keluarkanSiswa(p) {
    await api.simpanDraft(p);
    await simpan({ jawaban: p.jawaban, pelanggaran: p.pelanggaran,
      status: "dikeluarkan", event: p.event || "DIKELUARKAN (keluar tab)" });
  },
  async submitJawaban(p) {
    await simpan({ jawaban: p.jawaban, pelanggaran: p.pelanggaran, status: "selesai", event: "SUBMIT" });
    try {
      // Kunci baru bisa dibaca setelah jawaban terkunci berstatus selesai
      await setDoc(doc(db, "selesai", p.idUjian + "_" + auth.currentUser.uid), { token: p.idUjian, nis: String(p.nis) });
      const k = JSON.parse((await getDoc(doc(db, "kunci", p.idUjian))).data().isi);
      const h = _hitungSkorDocx(k, p.jawaban);
      return { status: "success", nilai: (h.maks ? h.poin / h.maks * 100 : 0).toFixed(2) };
    } catch (e) {
      console.error(e);
      return { status: "success", nilai: "belum bisa ditampilkan, tanyakan ke guru" };
    }
  }
};

Object.assign(api, guru);

// Pasang nama ujian dan logo sekolah dari pengaturan
function terapkan(p) {
  if (p.nama) {
    window.namaUjian = document.title = p.nama;
    const brand = document.querySelector(".navbar-brand");
    brand.replaceChildren(brand.querySelector("img"), p.nama);
  }
  if (p.logo) document.querySelectorAll(".logo-navbar, .logo-sekolah, #instruction-overlay img").forEach(i => i.src = p.logo);
}
window.terapkanPengaturan = terapkan;
terapkan(JSON.parse(localStorage.getItem("pengaturan") || "{}"));
getDoc(doc(db, "pengaturan", "umum")).then(d => {
  if (!d.exists()) return;
  localStorage.setItem("pengaturan", JSON.stringify(d.data()));
  terapkan(d.data());
}).catch(console.error);

const runner = (ok, err) => new Proxy({}, { get(_, nama) {
  if (nama === "withSuccessHandler") return f => runner(f, err);
  if (nama === "withFailureHandler") return f => runner(ok, f);
  return (...args) => {
    const salah = err || (e => window.tampilNotif("❌", e.message));
    if (!api[nama]) return salah(new Error("Fitur ini belum dipindahkan."));
    api[nama](...args).then(r => ok && ok(r)).catch(salah);
  };
}});
window.google = { script: { get run() { return runner(); } } };
