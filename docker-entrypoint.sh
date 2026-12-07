#!/bin/bash
set -e

echo "[CropMind] Starting Python AI Inference Service (port 5001)..."
/opt/venv/bin/python /app/ai_service/inference.py &

if [ -n "$MCP_ENDPOINT" ]; then
  echo "[CropMind] Starting XiaoZhi MCP Bridge..."
  /opt/venv/bin/python /app/ai_service/xiaozhi_bridge.py &
else
  echo "[CropMind] MCP_ENDPOINT not set; skipping XiaoZhi Bridge."
fi

echo "[CropMind] Starting Node.js Server (port 4001)..."
exec node /app/server.js
