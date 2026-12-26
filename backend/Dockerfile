# syntax=docker/dockerfile:1
# Python Image
FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76

# Set working directory
WORKDIR /app

# ✅ 1. Install System Dependencies & Fonts (Critical Fix)
# এই অংশটি আপনার ফাইলে মিসিং ছিল, যা ফন্ট এরর সরাবে
RUN apt-get update && apt-get install -y \
    libcairo2 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf-2.0-0 \
    libffi-dev \
    shared-mime-info \
    libpangoft2-1.0-0 \
    libharfbuzz-subset0 \
    libjpeg-dev \
    libopenjp2-7-dev \
    fonts-liberation \
    fontconfig \
    fonts-dejavu-core \
    build-essential \
    wget \
    && rm -rf /var/lib/apt/lists/*

# ✅ 1.5 Install TA-Lib C Library (Required for Python TA-Lib)
# Source: http://prdownloads.sourceforge.net/ta-lib/ta-lib-0.4.0-src.tar.gz
RUN wget http://prdownloads.sourceforge.net/ta-lib/ta-lib-0.4.0-src.tar.gz && \
    tar -xvzf ta-lib-0.4.0-src.tar.gz && \
    cd ta-lib/ && \
    ./configure --prefix=/usr && \
    make && \
    make install && \
    cd .. && \
    rm -rf ta-lib-0.4.0-src.tar.gz ta-lib/

# ✅ 2. Fix Cache Directories (Fontconfig Permission Fix)
# ওয়ার্কার যাতে ক্যাশ লিখতে পারে তার জন্য ফোল্ডার পারমিশন সেট করা
ENV XDG_CACHE_HOME=/tmp/.cache
ENV MPLCONFIGDIR=/tmp/.matplotlib

RUN mkdir -p /tmp/.cache && chmod 777 /tmp/.cache \
    && mkdir -p /tmp/.matplotlib && chmod 777 /tmp/.matplotlib

# Install dependencies
COPY requirements.txt .
COPY requirements-advanced-rl.txt .
COPY requirements-nextgen.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install "pip<24.1" setuptools wheel packaging && \
    pip install --retries 10 --default-timeout=1000 -r requirements.txt -r requirements-advanced-rl.txt && \
    pip install --retries 10 --default-timeout=1000 --no-build-isolation -r requirements-nextgen.txt

# ✅ 2.5 Install PostgreSQL 16 Client (pg_dump / psql) for 1-Click Admin Panel Full Backup & Restore
# Placed AFTER pip install so Docker reuses cached TA-Lib & Python layers (~15s rebuild on VPS)
RUN apt-get update && apt-get install -y --no-install-recommends curl gnupg ca-certificates \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    && . /etc/os-release \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-16 \
    && rm -rf /var/lib/apt/lists/*

# Copy all backend files
COPY . .

# Fix line endings and permissions for prestart.sh (Windows/Linux compatibility)
RUN sed -i 's/\r$//' /app/prestart.sh && chmod +x /app/prestart.sh

# Expose port
EXPOSE 8000

# Run safe idempotent migrations via prestart.sh on API container startup
# (Celery workers/beat override `command:` in docker-compose.yml so only backend runs migrations)
CMD ["bash", "-c", "bash /app/prestart.sh && uvicorn app.main:app --host 0.0.0.0 --port 8000 --timeout-keep-alive 65"]