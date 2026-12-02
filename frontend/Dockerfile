
# Tahap 1: Build aplikasi React + Vite
FROM node:20-alpine AS build

WORKDIR /app

# Gunakan registry NPM resmi
RUN npm config set registry https://registry.npmjs.org/

# Salin package dan lockfile
COPY package*.json ./

# Install dependencies
RUN npm install --no-audit --no-fund

# Salin seluruh source code
COPY . .

# Build aplikasi
RUN npm run build

# Tahap 2: Nginx non-root untuk OpenShift
FROM nginxinc/nginx-unprivileged

COPY nginx.conf /etc/nginx/conf.d/default.conf

COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
