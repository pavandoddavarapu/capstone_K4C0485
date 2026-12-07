FROM node:20-bookworm-slim

WORKDIR /app

# Install Python, build tools for better-sqlite3, and curl
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip python3-venv build-essential ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Node.js dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Install Python dependencies in an isolated venv
COPY requirements.txt ./
RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt

# Copy application source
COPY . .
RUN chmod +x /app/docker-entrypoint.sh

ENV PORT=4001
ENV MODEL_PATH=/app/models/highest_accuracy_plant_disease_model.pth

EXPOSE 4001

CMD ["/app/docker-entrypoint.sh"]
