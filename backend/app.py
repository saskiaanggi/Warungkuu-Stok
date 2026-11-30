import hmac
import os
import time
from contextlib import contextmanager
from functools import wraps

import psycopg2
import psycopg2.extras
from flask import Flask, jsonify, request, session

app = Flask(__name__)
app.secret_key = os.environ["SECRET_KEY"]
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax")

KATEGORI = ["Sembako", "Minuman", "Makanan Ringan", "Bumbu Dapur", "Kebersihan", "Lainnya"]
AKUN = {
    peran: {k: os.environ[f"{peran.upper()}_{k.upper()}"] for k in ("user", "email", "password")}
    for peran in ("admin", "karyawan")
}
DSN = dict(
    host=os.environ.get("DB_HOST", "db"),
    dbname=os.environ["DB_NAME"],
    user=os.environ["DB_USER"],
    password=os.environ["DB_PASSWORD"],
)


@contextmanager
def db():
    conn = psycopg2.connect(**DSN)
    try:
        with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            yield cur
    finally:
        conn.close()


def init_db():
    for _ in range(15):
        try:
            with db() as cur:
                cur.execute("SELECT pg_advisory_xact_lock(42)")  # cegah bentrok antar worker
                cur.execute(
                    """CREATE TABLE IF NOT EXISTS barang (
                        id SERIAL PRIMARY KEY,
                        nama VARCHAR(100) NOT NULL,
                        kategori VARCHAR(50) NOT NULL,
                        harga INTEGER NOT NULL CHECK (harga >= 0),
                        stok INTEGER NOT NULL CHECK (stok >= 0),
                        stok_min INTEGER NOT NULL DEFAULT 5 CHECK (stok_min >= 0),
                        dibuat TIMESTAMP DEFAULT NOW())"""
                )
            return
        except psycopg2.OperationalError:
            time.sleep(2)
    raise RuntimeError("Database tidak dapat dihubungi")


init_db()


def butuh(*peran):
    def deco(f):
        @wraps(f)
        def wrapper(*a, **kw):
            if "role" not in session:
                return jsonify(error="Silakan login terlebih dahulu"), 401
            if peran and session["role"] not in peran:
                return jsonify(error="Peran Anda tidak boleh melakukan ini"), 403
            return f(*a, **kw)
        return wrapper
    return deco


def bersih(d):
    try:
        nama = str(d.get("nama", "")).strip()
        kategori = d.get("kategori")
        harga, stok, stok_min = int(d["harga"]), int(d["stok"]), int(d.get("stok_min", 5))
    except (AttributeError, KeyError, TypeError, ValueError):
        return None
    if not nama or len(nama) > 100 or kategori not in KATEGORI or min(harga, stok, stok_min) < 0:
        return None
    return nama, kategori, harga, stok, stok_min


@app.get("/api/health")
def health():
    return jsonify(status="ok")


@app.post("/api/login")
def login():
    d = request.get_json(silent=True) or {}
    akun = AKUN.get(d.get("role"))
    ident, pw = str(d.get("identifier", "")).strip().lower(), str(d.get("password", ""))
    ok = akun and ident in (akun["user"].lower(), akun["email"].lower()) \
        and hmac.compare_digest(pw.encode(), akun["password"].encode())
    if not ok:
        return jsonify(error="Peran, username/email, atau kata sandi salah"), 401
    session.clear()
    session["role"], session["nama"] = d["role"], akun["user"]
    return jsonify(role=d["role"], nama=akun["user"])


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


@app.get("/api/me")
def me():
    return jsonify(role=session.get("role"), nama=session.get("nama"))


@app.get("/api/barang")
@butuh()
def daftar():
    q, kat = request.args.get("q", "").strip(), request.args.get("kategori", "")
    with db() as cur:
        cur.execute(
            """SELECT id, nama, kategori, harga, stok, stok_min FROM barang
               WHERE (%s = '' OR nama ILIKE %s) AND (%s = '' OR kategori = %s)
               ORDER BY nama""",
            (q, f"%{q}%", kat, kat),
        )
        items = cur.fetchall()
        cur.execute(
            """SELECT COUNT(*) AS jenis, COALESCE(SUM(stok), 0) AS total_stok,
                      COALESCE(SUM(stok * harga), 0) AS nilai_stok,
                      COUNT(*) FILTER (WHERE stok > 0 AND stok <= stok_min) AS hampir_habis,
                      COUNT(*) FILTER (WHERE stok = 0) AS habis FROM barang"""
        )
        ringkasan = cur.fetchone()
    return jsonify(items=items, ringkasan=ringkasan, kategori=KATEGORI)


@app.post("/api/barang")
@butuh("admin")
def tambah():
    v = bersih(request.get_json(silent=True))
    if not v:
        return jsonify(error="Data barang tidak valid"), 400
    with db() as cur:
        cur.execute("INSERT INTO barang (nama, kategori, harga, stok, stok_min) VALUES (%s,%s,%s,%s,%s) RETURNING id", v)
        return jsonify(id=cur.fetchone()["id"]), 201


@app.put("/api/barang/<int:bid>")
@butuh("admin")
def ubah(bid):
    v = bersih(request.get_json(silent=True))
    if not v:
        return jsonify(error="Data barang tidak valid"), 400
    with db() as cur:
        cur.execute("UPDATE barang SET nama=%s, kategori=%s, harga=%s, stok=%s, stok_min=%s WHERE id=%s", v + (bid,))
        if not cur.rowcount:
            return jsonify(error="Barang tidak ditemukan"), 404
    return jsonify(ok=True)


@app.delete("/api/barang/<int:bid>")
@butuh("admin")
def hapus(bid):
    with db() as cur:
        cur.execute("DELETE FROM barang WHERE id=%s", (bid,))
        if not cur.rowcount:
            return jsonify(error="Barang tidak ditemukan"), 404
    return jsonify(ok=True)


@app.post("/api/barang/<int:bid>/stok")
@butuh("admin", "karyawan")
def ubah_stok(bid):
    try:
        j = 1 if int((request.get_json(silent=True) or {}).get("jumlah")) > 0 else -1
    except (TypeError, ValueError):
        return jsonify(error="Jumlah tidak valid"), 400
    with db() as cur:
        cur.execute("UPDATE barang SET stok = GREATEST(stok + %s, 0) WHERE id=%s RETURNING stok", (j, bid))
        row = cur.fetchone()
    if not row:
        return jsonify(error="Barang tidak ditemukan"), 404
    return jsonify(stok=row["stok"])
