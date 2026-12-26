# ==========================================
# Stage 1: Build the React app (Node.js)
# ==========================================
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS builder

# Set working directory
WORKDIR /app

# Install dependencies first (caching layer)
COPY package*.json ./
RUN npm install --legacy-peer-deps

# Copy source files and build (4GB heap prevents V8 OOM on large CCXT/Chart bundles)
COPY . .
ENV NODE_OPTIONS="--max-old-space-size=4096"
# This will output the optimized static files to the /app/dist directory
RUN npm run build


# ==========================================
# Stage 2: Serve the app with Nginx
# ==========================================
FROM nginx:alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8

# Remove default nginx static assets
RUN rm -rf /usr/share/nginx/html/*

# Copy the built static files from the builder stage
COPY --from=builder /app/dist /usr/share/nginx/html

# Copy our custom Nginx configuration file
# This handles React routing and proxies API/WebSocket requests to the backend
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Expose the port (same as Vite was using so we don't have to change docker-compose.yml)
EXPOSE 2026

# Start Nginx
CMD ["nginx", "-g", "daemon off;"]