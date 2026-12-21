# syntax=docker/dockerfile:1

# ---------- Frontend Build Stage ----------
FROM node:24-slim AS frontend
WORKDIR /app/carpaintr-front
COPY carpaintr-front/package*.json ./
RUN npm install
COPY calculation-engine/ /app/calculation-engine/
COPY assets/ /app/assets/
COPY carpaintr-front/ .
RUN npm run build --production

# ---------- Backend Build Stage ----------
FROM rust:1.93 AS backend
WORKDIR /app/backend-service-rust
# Create dummy static to prevent cargo build issues before copying frontend
RUN mkdir -p static
# Copy all backend source
COPY calculation-engine/ /app/calculation-engine/
COPY backend-service-rust/ .
# Copy frontend build artifacts
COPY --from=frontend /app/carpaintr-front/dist ./static
# Dependencies and incremental output persist in BuildKit cache mounts between builds.
RUN --mount=type=cache,id=autolab-cargo-registry,target=/usr/local/cargo/registry \
    --mount=type=cache,id=autolab-cargo-git,target=/usr/local/cargo/git \
    --mount=type=cache,id=autolab-rust-target,target=/app/backend-service-rust/target \
    cargo build --release && cp target/release/rust-web-service /rust-web-service

# ---------- Autolab CLI Build Stage ----------
# Built on the exact same base image as the runtime stage so the PyInstaller
# onefile binary links against a matching glibc.
FROM debian:stable-slim AS autolab-cli-builder
RUN apt-get update && apt-get install -y --no-install-recommends \
        python3 python3-venv python3-pip python3-dev build-essential \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY autolab-cli/ .
RUN python3 -m venv /opt/autolab-cli-venv \
    && /opt/autolab-cli-venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/autolab-cli-venv/bin/pip install --no-cache-dir . pyinstaller \
    && /opt/autolab-cli-venv/bin/pyinstaller --onefile --name autolab run_autolab.py

# ---------- Runtime Stage ----------
FROM debian:stable-slim
# Install only necessary runtime dependencies
RUN apt-get update && apt-get install -y ca-certificates git rsync --no-install-recommends && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# Copy only the binary and static files
COPY --from=backend /rust-web-service /app/backend
COPY --from=backend /app/backend-service-rust/static /app/static
# autolab-cli - precompiled, self-contained (bundles its own Python + deps)
COPY --from=autolab-cli-builder /build/dist/autolab /usr/local/bin/autolab
RUN chmod +x /usr/local/bin/autolab
COPY data/ /var/initialdata
COPY entrypoint.sh /entrypoint.sh
COPY prune-removed-data.sh /prune-removed-data.sh

# Set the binary as the entrypoint for better container behavior
ENTRYPOINT ["/entrypoint.sh"]

EXPOSE 8080