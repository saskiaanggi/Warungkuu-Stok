import { useCallback, useEffect, useMemo, useState } from 'react'
import './style.css'

const VERSI = 'v1.1'

const rp = (n) => 'Rp ' + Number(n).toLocaleString('id-ID')

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = new Error(d.error || 'Terjadi kesalahan, coba lagi')
    e.status = r.status
    throw e
  }
  return d
}

function Brand({ center }) {
  return (
    <div className={center ? 'center' : ''}>
      <h1 className="brand">WarungKu Stok</h1>
      <p className="brand-sub">Catat stok, langsung tahu mana yang hampir habis.</p>
    </div>
  )
}

function Login({ onLogin }) {
  const [f, setF] = useState({ role: 'admin', identifier: '', password: '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const submit = async (e) => {
    e.preventDefault()
    setErr('')
    try {
      onLogin(await api('/login', 'POST', f))
    } catch (x) {
      setErr(x.message)
    }
  }

  return (
    <>
      <Brand center />
      <section className="card login">
        <h3>Masuk ke WarungKu Stok</h3>
        <p className="muted">Pilih peran, lalu masukkan username atau email dan password.</p>
        <form onSubmit={submit}>
          <fieldset>
            <legend>Masuk sebagai</legend>
            <label><input type="radio" name="role" value="karyawan" checked={f.role === 'karyawan'} onChange={set('role')} /> Karyawan</label>
            <label><input type="radio" name="role" value="admin" checked={f.role === 'admin'} onChange={set('role')} /> Admin</label>
          </fieldset>
          <label htmlFor="ident">Username atau email</label>
          <input id="ident" required autoComplete="username" value={f.identifier} onChange={set('identifier')} />
          <label htmlFor="pw">Password</label>
          <input id="pw" type="password" required autoComplete="current-password" value={f.password} onChange={set('password')} />
          <p className="err" role="alert">{err}</p>
          <button className="btn" style={{ marginTop: 0 }}>Masuk</button>
        </form>
      </section>
    </>
  )
}

const KOSONG = { nama: '', kategori: '', harga: '', stok: '', stok_min: 5 }
const ANGKA = ['harga', 'stok']

function Dashboard({ user, onKeluar, onLogout }) {
  const [data, setData] = useState({ items: [], ringkasan: {}, kategori: [] })
  const [qIn, setQIn] = useState('')
  const [q, setQ] = useState('')
  const [kf, setKf] = useState('')
  const [form, setForm] = useState(KOSONG)
  const [editId, setEditId] = useState(null)
  const [tab, setTab] = useState('stok')
  const [semua, setSemua] = useState([])
  const [sort, setSort] = useState({ key: null, dir: 1 })
  const admin = user.role === 'admin'

  const muat = useCallback(async () => {
    try {
      setData(await api(`/barang?q=${encodeURIComponent(q)}&kategori=${encodeURIComponent(kf)}`))
    } catch (e) {
      if (e.status === 401) onKeluar()
      else alert(e.message)
    }
  }, [q, kf, onKeluar])

  useEffect(() => { muat() }, [muat])

  // Daftar belanja memakai semua barang (tanpa filter pencarian)
  useEffect(() => {
    // Daftar Belanja hanya dimuat untuk admin.
    if (!admin || tab !== 'belanja') return
    api('/barang?q=&kategori=').then((d) => setSemua(d.items || [])).catch(() => {})
  }, [admin, tab, data])

  const jalankan = async (fn) => {
    try { await fn(); await muat() } catch (e) { alert(e.message) }
  }
  const batal = () => { setEditId(null); setForm(KOSONG) }
  const setF = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  const simpan = (e) => {
    e.preventDefault()
    const b = { ...form, kategori: form.kategori || data.kategori[0] }
    jalankan(async () => {
      await (editId ? api(`/barang/${editId}`, 'PUT', b) : api('/barang', 'POST', b))
      batal()
    })
  }
  const ubahStok = (id, j) => jalankan(() => api(`/barang/${id}/stok`, 'POST', { jumlah: j }))
  const hapus = (i) => confirm(`Hapus "${i.nama}"?`) && jalankan(() => api(`/barang/${i.id}`, 'DELETE'))
  const mulaiUbah = (i) => {
    setEditId(i.id)
    setForm({ nama: i.nama, kategori: i.kategori, harga: i.harga, stok: i.stok, stok_min: i.stok_min })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Urutkan kolom dengan klik pada judul kolom
  const urut = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : 1 }))
  const panah = (k) => (sort.key === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : '')
  const items = useMemo(() => {
    if (!sort.key) return data.items
    return [...data.items].sort((a, b) => {
      const x = a[sort.key]
      const y = b[sort.key]
      const c = ANGKA.includes(sort.key)
        ? Number(x) - Number(y)
        : String(x).localeCompare(String(y), 'id')
      return c * sort.dir
    })
  }, [data.items, sort])

  // Daftar belanja: barang yang stoknya sudah di batas minimum atau kurang
  const butuh = useMemo(
    () => semua.filter((i) => Number(i.stok) <= Number(i.stok_min)).sort((a, b) => Number(a.stok) - Number(b.stok)),
    [semua],
  )
  const saran = (i) => Math.max(Number(i.stok_min) * 2 - Number(i.stok), 1)

  const unduhCsv = () => {
    const esc = (v) => {
      let s = String(v)
      if (/^[=+\-@]/.test(s)) s = "'" + s
      return '"' + s.replace(/"/g, '""') + '"'
    }
    const baris = [
      ['Barang', 'Kategori', 'Stok', 'Batas minimum', 'Saran beli'],
      ...butuh.map((i) => [i.nama, i.kategori, i.stok, i.stok_min, saran(i)]),
    ]
    const csv = '\uFEFF' + baris.map((b) => b.map(esc).join(',')).join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    a.download = 'daftar-belanja.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const r = data.ringkasan
  const ringkas = [
    ['jenis barang', r.jenis ?? 0],
    ['total stok', r.total_stok ?? 0],
    ...(admin ? [['nilai stok', rp(r.nilai_stok ?? 0)]] : []),
    ['hampir habis', r.hampir_habis ?? 0, 'warn'],
    ['barang habis', r.habis ?? 0, 'low'],
  ]

  return (
    <>
      <Brand />
      <div className="top">
        <div>
          <h2>{admin ? 'Dashboard Admin' : `Halo, ${user.nama}`}</h2>
          <p>{admin ? 'Kelola data dan stok barang WarungKu.' : 'Lihat daftar barang dan ubah stok dengan tombol + / -.'}</p>
        </div>
        <button className="logout" onClick={onLogout}>Logout</button>
      </div>

      <div className="sum" style={{ '--n': ringkas.length }}>
        {ringkas.map(([label, val, low]) => (
          <div key={label} className={low ? 'low' : ''}><b>{val}</b><span>{label}</span></div>
        ))}
      </div>

      <div className="tabs">
        <button type="button" className={'btn-out' + (tab === 'stok' ? ' aktif' : '')} onClick={() => setTab('stok')}>Daftar Stok</button>
        {admin && (
          <button type="button" className={'btn-out' + (tab === 'belanja' ? ' aktif' : '')} onClick={() => setTab('belanja')}>Daftar Belanja</button>
        )}
      </div>

      {admin && tab === 'belanja' ? (
        <section className="card">
          <div className="belanja-head">
            <div>
              <h3>Daftar Belanja</h3>
              <p className="muted">Barang yang stoknya sudah di batas minimum atau kurang. Saran beli mengisi stok sampai dua kali batas minimum.</p>
            </div>
            <button type="button" className="btn-out" onClick={unduhCsv} disabled={butuh.length === 0}>Unduh CSV</button>
          </div>
          <div className="tbl">
            <table>
              <thead>
                <tr><th>Barang</th><th>Kategori</th><th className="r">Stok</th><th className="r">Batas</th><th className="r">Saran beli</th></tr>
              </thead>
              <tbody>
                {butuh.length === 0 && (
                  <tr><td colSpan="5" className="muted">Semua stok masih aman. Belum ada yang perlu dibeli.</td></tr>
                )}
                {butuh.map((i) => (
                  <tr key={i.id} className={Number(i.stok) === 0 ? 'habis' : 'low'}>
                    <td><span className="nama">{i.nama}</span></td>
                    <td>{i.kategori}</td>
                    <td className="r">{i.stok}</td>
                    <td className="r">{i.stok_min}</td>
                    <td className="r"><b>{saran(i)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
      <div className={'cols' + (admin ? ' admin' : '')}>
        {admin && (
          <form className="card" onSubmit={simpan}>
            <h3>{editId ? 'Ubah barang' : 'Tambah barang'}</h3>
            <label htmlFor="f-nama">Nama barang</label>
            <input id="f-nama" placeholder="Contoh: Beras 5 kg" required maxLength={100} value={form.nama} onChange={setF('nama')} />
            <label htmlFor="f-kat">Kategori</label>
            <select id="f-kat" value={form.kategori || data.kategori[0] || ''} onChange={setF('kategori')}>
              {data.kategori.map((k) => <option key={k}>{k}</option>)}
            </select>
            <div className="dua">
              <div>
                <label htmlFor="f-harga">Harga (Rp)</label>
                <input id="f-harga" type="number" min="0" required value={form.harga} onChange={setF('harga')} />
              </div>
              <div>
                <label htmlFor="f-stok">Stok</label>
                <input id="f-stok" type="number" min="0" required value={form.stok} onChange={setF('stok')} />
              </div>
            </div>
            <label htmlFor="f-min">Batas stok hampir habis</label>
            <input id="f-min" type="number" min="0" required value={form.stok_min} onChange={setF('stok_min')} />
            <p className="hint">Barang ditandai jika stoknya sama dengan atau di bawah angka ini.</p>
            <button className="btn">Simpan barang</button>
            {editId && <p style={{ textAlign: 'center', margin: '12px 0 0' }}><button type="button" className="link" onClick={batal}>Batal ubah</button></p>}
          </form>
        )}

        <div>
          <form className="cari" onSubmit={(e) => { e.preventDefault(); setQ(qIn) }}>
            <input placeholder="Cari nama barang" value={qIn} onChange={(e) => setQIn(e.target.value)} />
            <select value={kf} onChange={(e) => setKf(e.target.value)}>
              <option value="">Semua kategori</option>
              {data.kategori.map((k) => <option key={k}>{k}</option>)}
            </select>
            <button className="btn-out">Cari</button>
          </form>

          <div className="tbl">
            <table>
              <thead>
                <tr>
                  <th className="sortable" onClick={() => urut('nama')}>Barang{panah('nama')}</th>
                  <th className="sortable" onClick={() => urut('kategori')}>Kategori{panah('kategori')}</th>
                  <th className="r sortable" onClick={() => urut('harga')}>Harga{panah('harga')}</th>
                  <th className="r sortable" onClick={() => urut('stok')}>Stok{panah('stok')}</th>
                  {admin && <th>Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <tr><td colSpan="5" className="muted">Belum ada barang yang cocok.{admin && ' Tambahkan lewat form di sebelah kiri.'}</td></tr>
                )}
                {items.map((i) => (
                  <tr key={i.id} className={i.stok === 0 ? 'habis' : i.stok <= i.stok_min ? 'low' : ''}>
                    <td><span className="nama">{i.nama}</span>{i.stok === 0
  ? <span className="badge habis">Barang habis</span>
  : i.stok <= i.stok_min && <span className="badge">Hampir habis</span>}</td>
                    <td>{i.kategori}</td>
                    <td className="r">{rp(i.harga)}</td>
                    <td className="r">
                      <span className="stok">
                        <button className="rb" disabled={i.stok === 0} title={i.stok === 0 ? 'Stok sudah habis' : ''} onClick={() => ubahStok(i.id, -1)} aria-label="Kurangi stok">−</button>
                        <span className="n">{i.stok}</span>
                        <button className="rb" onClick={() => ubahStok(i.id, 1)} aria-label="Tambah stok">+</button>
                      </span>
                    </td>
                    {admin && (
                      <td>
                        <button className="link" onClick={() => mulaiUbah(i)}>Edit</button>{' '}
                        <button className="link del" onClick={() => hapus(i)}>Hapus</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      )}
    </>
  )
}

export default function App() {
  const [user, setUser] = useState(undefined)
  useEffect(() => { api('/me').then((d) => setUser(d.role ? d : null)).catch(() => setUser(null)) }, [])
  const keluar = useCallback(() => setUser(null), [])
  const logout = async () => { await api('/logout', 'POST').catch(() => {}); keluar() }

  if (user === undefined) return null
  return (
    <>
      <div className="awning" />
      <main>
        {user ? <Dashboard user={user} onKeluar={keluar} onLogout={logout} /> : <Login onLogin={setUser} />}
        <p className="foot">WarungKu Stok · UAS (React, Flask, PostgreSQL, OpenShift) · {VERSI}</p>
      </main>
    </>
  )
}
