"""
CropMind XiaoZhi WebSocket-to-MCP Bridge
Connects XiaoZhi Voice Assistant (wss://api.xiaozhi.me/mcp/?token=...)
to the local CropMind MCP server (ai_service/cropmind_mcp.py) over stdio.
"""

import asyncio
import os
import sys
import websockets

MCP_ENDPOINT = os.environ.get("MCP_ENDPOINT", "").strip()
if not MCP_ENDPOINT:
    # Load from .env in project root if present
    env_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env")
    if os.path.exists(env_path):
        with open(env_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line.startswith("MCP_ENDPOINT="):
                    MCP_ENDPOINT = line.split("=", 1)[1].strip().strip('"').strip("'")
                    break

MCP_SCRIPT = os.path.join(os.path.dirname(__file__), "cropmind_mcp.py")


async def bridge_once(endpoint: str):
    print(f"[XiaoZhi Bridge] Connecting to XiaoZhi MCP endpoint...", flush=True)
    async with websockets.connect(endpoint, ping_interval=20, ping_timeout=20) as ws:
        print("[XiaoZhi Bridge] Connected to XiaoZhi!", flush=True)
        proc = await asyncio.create_subprocess_exec(
            sys.executable,
            MCP_SCRIPT,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=sys.stderr,
        )
        print(f"[XiaoZhi Bridge] Started {os.path.basename(MCP_SCRIPT)} (PID {proc.pid})", flush=True)

        async def ws_to_mcp():
            try:
                async for message in ws:
                    if isinstance(message, bytes):
                        message = message.decode("utf-8", errors="replace")
                    line = message.rstrip("\r\n") + "\n"
                    if proc.stdin:
                        proc.stdin.write(line.encode("utf-8"))
                        await proc.stdin.drain()
            except Exception as e:
                print(f"[XiaoZhi Bridge] WS->MCP ended: {e}", flush=True)

        async def mcp_to_ws():
            try:
                assert proc.stdout is not None
                while True:
                    raw = await proc.stdout.readline()
                    if not raw:
                        break
                    text = raw.decode("utf-8", errors="replace").strip()
                    if text:
                        await ws.send(text)
            except Exception as e:
                print(f"[XiaoZhi Bridge] MCP->WS ended: {e}", flush=True)

        try:
            await asyncio.gather(ws_to_mcp(), mcp_to_ws())
        finally:
            if proc.returncode is None:
                proc.terminate()
                await proc.wait()


async def main():
    if not MCP_ENDPOINT:
        print("[XiaoZhi Bridge] ERROR: MCP_ENDPOINT is not set.", file=sys.stderr)
        sys.exit(1)

    backoff = 2
    while True:
        try:
            await bridge_once(MCP_ENDPOINT)
            backoff = 2
        except Exception as e:
            print(f"[XiaoZhi Bridge] Connection error: {e}. Reconnecting in {backoff}s...", flush=True)
            await asyncio.sleep(backoff)
            backoff = min(30, backoff * 2)


if __name__ == "__main__":
    asyncio.run(main())
