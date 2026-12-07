# CropMind Unified Startup Script
# Launches:
# 1. Python Swin Transformer AI Inference Service (port 5001)
# 2. XiaoZhi MCP WebSocket Bridge (connects to wss://api.xiaozhi.me/mcp/...)
# 3. Node.js Express Backend & Frontend (port 4001)

Write-Host "Starting CropMind AI Inference Service (port 5001)..." -ForegroundColor Green
Start-Process python -ArgumentList "ai_service\inference.py" -WorkingDirectory $PSScriptRoot

Start-Sleep -Seconds 3

Write-Host "Starting XiaoZhi MCP Bridge..." -ForegroundColor Cyan
Start-Process python -ArgumentList "ai_service\xiaozhi_bridge.py" -WorkingDirectory $PSScriptRoot

Write-Host "Starting CropMind Web Server (port 4001)..." -ForegroundColor Green
Set-Location $PSScriptRoot
node server.js
