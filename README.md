# WarungKu Stok

Aplikasi pencatatan stok barang warung. Arsitektur tiga lapis: **frontend** (React + Vite, disajikan Nginx), **backend** (Flask + Gunicorn), dan **database** (PostgreSQL).

Aplikasi dapat dijalankan dengan dua cara:

- **Lokal** dengan Docker Compose (Adminer ikut disertakan untuk melihat isi database).
- **Produksi di OpenShift (Kubernetes)** dengan replikasi, autoscaling (HPA), CI/CD dari GitHub, dan monitoring.

Proyek ini dikembangkan bertahap: tugas UTS (multi-container dengan Docker Compose dan CI/CD ke Docker Hub) dan tugas UAS (deployment ke OpenShift).

## Fitur

- Login dua peran: **admin** (tambah, ubah, hapus barang, dan ubah stok) dan **karyawan** (ubah stok saja)
- Tombol +/- stok, penanda "hampir habis" dan "stok habis"
- Pencarian nama dan filter kategori
- Ringkasan: jenis barang, total stok, nilai stok, jumlah barang hampir habis dan habis
- **Daftar Belanja**: tab berisi barang yang stoknya sudah di batas minimum, dengan saran jumlah beli dan tombol **Unduh CSV**
- **Urut kolom**: klik judul kolom Barang, Kategori, Harga, atau Stok untuk mengurutkan (▲ ▼)
- Footer versi aplikasi (v1.1)

## Arsitektur

```
Browser --HTTPS--> Route/Nginx (frontend :8080) --/api/*--> api (Flask :5000) --> db (PostgreSQL :5432)
```

| Komponen   | Teknologi                                                          | Port | Peran                                         |
| ---------- | ------------------------------------------------------------------ | ---- | --------------------------------------------- |
| `frontend` | build dari `frontend/` (multi-stage: node → `nginx-unprivileged`)  | 8080 | Menyajikan React dan meneruskan `/api/`       |
| `api`      | build dari `backend/` (python:3.12-slim), Gunicorn, user non-root  | 5000 | API Flask                                     |
| `db`       | PostgreSQL 16                                                      | 5432 | Penyimpanan data (volume/PVC)                 |
| `adminer`  | `adminer` (khusus Docker Compose lokal)                            | 8080 | GUI database, tidak dipasang di OpenShift     |

> Frontend memakai `nginx-unprivileged` dan port **8080** karena OpenShift menjalankan container sebagai user acak non-root dan melarang port di bawah 1024.

## Struktur

```
backend/    app.py, requirements.txt, Dockerfile
frontend/   src/, index.html, package.json, vite.config.js, nginx.conf, Dockerfile
adminer/    adminer.css
k8s/        manifest OpenShift tahap awal
.github/workflows/
            ci-cd.yml              CI: lint dan uji (dan publish image ke Docker Hub saat tag v*)
            deploy-openshift.yml   CD: build dan rollout ke OpenShift
docker-compose.yml          (build lokal)
docker-compose.deploy.yml   (tarik image dari Docker Hub)
.env.example                (nama variabel konfigurasi, tanpa nilai asli)
```

## Menjalankan secara lokal (Docker Compose)

```bash
cp .env.example .env        # lalu ganti password dan SECRET_KEY
docker compose up -d --build
docker compose ps           # semua container harus running/healthy
```

- Aplikasi: <http://localhost:5000> (frontend dipetakan `5000:8080`)
- Adminer: <http://localhost:8080> (sistem PostgreSQL, server `db`, isi user/password/database sesuai `.env`)

Perintah lain:

```bash
docker compose logs --tail=50 <nama-service>   # lihat log
docker compose down                            # hentikan
docker compose down -v                         # hentikan dan hapus data database
```

Akun contoh ada di `.env.example` (hanya untuk demo).

### Variabel konfigurasi (`.env`)

| Variabel                                          | Fungsi                                                         |
| ------------------------------------------------- | -------------------------------------------------------------- |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD`               | Database PostgreSQL                                            |
| `DB_HOST`                                         | Alamat database (`db` di Compose dan OpenShift)                |
| `SECRET_KEY`                                      | Kunci sesi Flask, harus sama di semua replika backend          |
| `ADMIN_USER`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`     | Akun admin awal                                                |
| `KARYAWAN_USER`, `KARYAWAN_EMAIL`, `KARYAWAN_PASSWORD` | Akun karyawan awal                                        |

Jangan pernah meng-commit berkas `.env`.

## API singkat

| Method            | Endpoint                          | Akses           |
| ----------------- | --------------------------------- | --------------- |
| POST              | `/api/login`, `/api/logout`       | publik          |
| GET               | `/api/me`, `/api/health`          | publik          |
| GET               | `/api/barang?q=&kategori=`        | login           |
| POST              | `/api/barang/<id>/stok`           | admin, karyawan |
| POST, PUT, DELETE | `/api/barang`, `/api/barang/<id>` | admin           |

## Deployment di OpenShift

Aplikasi berjalan di Red Hat Developer Sandbox (OpenShift), project `saskiaanggi-dev`. Image dibangun langsung di dalam cluster dari repositori ini lewat BuildConfig (Import from Git), jadi tidak bergantung pada Docker Hub.

| Resource                | Nama                    | Keterangan                                                    |
| ----------------------- | ----------------------- | ------------------------------------------------------------- |
| Secret                  | `warungku-env`          | Semua variabel konfigurasi di atas                            |
| PersistentVolumeClaim   | `db-pvc`                | 1Gi, menyimpan data PostgreSQL                                |
| Deployment              | `db`                    | 1 replika, strategi Recreate                                  |
| Deployment              | `api`                   | 2 replika (HPA 2–5), probe `/api/health` di port 5000         |
| Deployment              | `frontend`              | 2 replika (HPA 2–5), probe `/` di port 8080                   |
| Service                 | `db`, `api`, `frontend` | Jaringan internal                                             |
| Route                   | `frontend`              | HTTPS (TLS edge), HTTP dialihkan ke HTTPS                     |
| BuildConfig             | `api`, `frontend`       | Strategi Dockerfile, source `main`, context `/backend` dan `/frontend` |
| HorizontalPodAutoscaler | `api-hpa`, `frontend-hpa` | Target CPU 50%, minimum 2, maksimum 5 replika               |

Catatan:

- Database hanya 1 replika karena PostgreSQL tidak dapat direplikasi hanya dengan menambah jumlah pod. Data diamankan oleh PVC dan self-healing.
- Utilisasi CPU untuk HPA dihitung terhadap `requests`, sehingga requests wajib diisi di tiap Deployment.
- Urutan menyalakan aplikasi: **db dulu**, baru `api` dan `frontend`.

### Menyalakan ulang setelah Sandbox tertidur

Sandbox men-scale deployment ke 0 setelah sekitar 12 jam tidak aktif. Data tetap aman di PVC. Setelah `oc login`:

```bash
oc project saskiaanggi-dev
oc scale deployment/db --replicas=1
oc get pods -w                      # tunggu db 1/1 Running, lalu Ctrl+C
oc scale deployment/api deployment/frontend --replicas=2
oc get hpa                          # pastikan HPA aktif
oc get route frontend               # URL aplikasi
```

### Autoscaling (HPA)

```bash
oc autoscale deployment/api --min=2 --max=5 --cpu-percent=50
oc autoscale deployment/frontend --min=2 --max=5 --cpu-percent=50
oc get hpa -w
```

Uji dengan beban buatan (Deployment `load-generator` berbasis busybox), amati replika naik dan event `SuccessfulRescale`, lalu hapus beban dan replika kembali ke 2.

## CI/CD (GitHub Actions)

Alur: `git push` → **CI** (lint dan uji) → bila lolos, **Deploy to OpenShift** → build di cluster → rolling update → smoke test.

| Workflow                  | Kapan                          | Isi                                                                                   |
| ------------------------- | ------------------------------ | ------------------------------------------------------------------------------------- |
| `ci-cd.yml`               | setiap push dan PR             | `lint` (flake8 untuk Python, hadolint untuk Dockerfile), `build-test` (build container, uji halaman, API tanpa login 401, login admin, baca data) |
| `ci-cd.yml` (job `publish`) | tag `v*`                     | Push `warungku-api` dan `warungku-frontend` ke Docker Hub (tag versi dan `latest`)    |
| `deploy-openshift.yml`    | setelah CI sukses (`workflow_run`) | `oc login`, `oc start-build api` dan `frontend`, `oc rollout status`, smoke test `/api/health` lewat Route, ringkasan run |

Job `deploy` lama dari UTS (runner self-hosted) dinonaktifkan dengan `if: false` karena runner tidak tersedia; penggantinya adalah workflow `deploy-openshift.yml`.

### Secret GitHub yang diperlukan

| Secret                | Isi                                                                 |
| --------------------- | ------------------------------------------------------------------- |
| `OPENSHIFT_SERVER`    | Alamat API publik OpenShift (`https://api.…openshiftapps.com:6443`) |
| `OPENSHIFT_TOKEN`     | Token ServiceAccount `github-deployer` (peran `edit` di project)    |
| `OPENSHIFT_NAMESPACE` | `saskiaanggi-dev`                                                   |
| `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` | Hanya untuk job `publish` ke Docker Hub (dari UTS) |

Bila login ke OpenShift gagal dengan `Unauthorized`, token kedaluwarsa. Buat ulang dan perbarui `OPENSHIFT_TOKEN`:

```bash
oc create token github-deployer -n saskiaanggi-dev --duration=24h
```

Lalu buka tab Actions dan tekan **Re-run failed jobs**.

Rilis image ke Docker Hub (opsional):

```bash
git tag v1.1.0 && git push origin v1.1.0
```

Rollback cepat:

```bash
git revert HEAD --no-edit && git push origin main    # lewat Git (pipeline men-deploy versi sebelumnya)
oc rollout undo deployment/api                       # atau langsung di cluster
```

## Monitoring

Monitoring memakai Prometheus bawaan OpenShift (menu **Observe**), tanpa alat tambahan:

- **Dashboards**: *Kubernetes / Compute Resources / Namespace (Pods)* untuk CPU dan memori tiap pod
- **Metrics**: kueri seperti `sum by (pod) (rate(container_cpu_usage_seconds_total{container!=""}[5m]))` dan `kube_deployment_status_replicas_available`
- **Alerts** dan **Events**: alert bawaan project dan kejadian pod
- Log: `oc logs --tail=20 deploy/api`

## Keterbatasan

- Database 1 replika (lihat catatan di atas)
- Sandbox tertidur sekitar 12 jam; replika perlu dinyalakan lagi
- Adminer tidak dipasang di OpenShift karena image-nya berjalan sebagai root; periksa data dengan `oc rsh deploy/db` lalu `psql`
