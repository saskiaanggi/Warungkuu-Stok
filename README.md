# WarungKu Stok

Aplikasi pencatatan stok barang warung. Arsitektur tiga lapis yang dijalankan dengan Docker Compose: **frontend** (React + Vite, disajikan Nginx), **backend** (Flask + Gunicorn), dan **database** (PostgreSQL), ditambah Adminer untuk melihat isi database.

## Fitur
- Login dua peran: **admin** (tambah, ubah, hapus barang, dan ubah stok) dan **karyawan** (ubah stok saja)
- Tombol +/- stok, penanda "hampir habis" dan "stok habis"
- Pencarian nama dan filter kategori
- Ringkasan: jenis barang, total stok, nilai stok, jumlah barang hampir habis

## Arsitektur
```
Browser --:80--> nginx (frontend) --/api/*--> api (Flask:5000) --> db (PostgreSQL)
                                                                     ^
                                                   adminer :8080 ----+
```

| Container | Image | Peran | Port ke host |
|---|---|---|---|
| `warungku_frontend` | build dari `frontend/` (multi-stage: node → nginx) | Menyajikan React dan meneruskan `/api/` | 80 |
| `warungku_api` | build dari `backend/` (python:3.12-slim) | API Flask, Gunicorn 2 worker, user non-root | - (hanya jaringan internal) |
| `warungku_db` | `postgres:16-alpine` | Penyimpanan data, volume `dbdata`, healthcheck | - |
| `warungku_adminer` | `adminer` | GUI database (tema `adminer/adminer.css`) | 8080 |

Semua container berada di jaringan `warungku-net`. Urutan start: db sehat → api sehat → nginx.

## Struktur
```
backend/    app.py, requirements.txt, Dockerfile
frontend/   src/, index.html, package.json, vite.config.js, nginx.conf, Dockerfile
adminer/    adminer.css
.github/workflows/ci-cd.yml
docker-compose.yml          (build lokal)
docker-compose.deploy.yml   (tarik image dari Docker Hub)
```

## Menjalankan
```bash
cp .env.example .env        # lalu ganti password dan SECRET_KEY
docker compose up --build
```
- Aplikasi: http://localhost
- Adminer: http://localhost:8080 (sistem PostgreSQL, server `db`, isi user/password/database sesuai `.env`)

Akun contoh ada di `.env.example` (hanya untuk demo).

## API singkat
| Method | Endpoint | Akses |
|---|---|---|
| POST | `/api/login`, `/api/logout` | publik |
| GET | `/api/me`, `/api/health` | publik |
| GET | `/api/barang?q=&kategori=` | login |
| POST | `/api/barang/<id>/stok` | admin, karyawan |
| POST, PUT, DELETE | `/api/barang`, `/api/barang/<id>` | admin |

## CI/CD (GitHub Actions)
| Job | Kapan | Isi |
|---|---|---|
| `lint` | setiap push dan PR | flake8 untuk Python, hadolint untuk Dockerfile |
| `build-test` | setelah lint | build semua container, uji halaman, API tanpa login (401), login admin, baca data |
| `publish` | tag `v*` | push `warungku-api` dan `warungku-frontend` ke Docker Hub (tag versi dan `latest`) |
| `deploy` | setelah publish | tarik image dari Docker Hub, jalankan `docker-compose.deploy.yml`, uji, tulis ringkasan |

Secret yang diperlukan: `DOCKERHUB_USERNAME` dan `DOCKERHUB_TOKEN`. Rilis dengan:
```bash
git tag v1.0.0 && git push origin v1.0.0
```

## Kubernetes
Manifest, HPA, dan panduan klaster ada di `k8s/` (lihat `k8s/README.md`). Konfigurasi monitoring (Prometheus + Grafana) ada di `monitoring/`.
Workflow CI/CD kini menerbitkan image pada setiap push ke `main` (tag `latest` dan SHA commit) lalu men-deploy ke Kubernetes lewat self-hosted runner.
