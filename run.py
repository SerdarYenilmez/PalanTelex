"""
Application launcher script for PalanTelex — The Eye of Flight Ops.
Handles cross-platform startup, frees port if previously occupied, opens web browser, and starts the Uvicorn server.
"""

import sys
import os
import time
import socket
import subprocess
import threading
import webbrowser
import config

def is_port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        check_host = "127.0.0.1" if config.HOST == "0.0.0.0" else config.HOST
        return s.connect_ex((check_host, port)) == 0

def free_port(port: int = 8000):
    if not is_port_in_use(port):
        return
    print(f"[INFO] Port {port} is currently in use. Clearing previous instance...")
    try:
        if sys.platform == "win32":
            output = subprocess.check_output(f'netstat -ano | findstr :{port}', shell=True, text=True)
            pids = set()
            for line in output.strip().splitlines():
                parts = line.split()
                if len(parts) >= 5 and "LISTENING" in line.upper():
                    pids.add(parts[-1])
            current_pid = str(os.getpid())
            for pid in pids:
                if pid and pid != "0" and pid != current_pid:
                    subprocess.run(f"taskkill /F /PID {pid}", shell=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            time.sleep(1.0)
    except Exception as e:
        print(f"[WARN] Port clearing note: {e}")

def open_browser():
    """Waits for server to start, then opens the browser."""
    time.sleep(1.2)
    browser_host = "127.0.0.1" if config.HOST == "0.0.0.0" else config.HOST
    url = f"http://{browser_host}:{config.PORT}"
    print(f"\n[INFO] Opening browser: {url}")
    webbrowser.open(url)

def main():
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    print("=" * 65)
    print("   PalanTelex (v1.0)")
    print("   The Eye of Flight Ops")
    print("=" * 65)

    # Free port if previously occupied by a stale process
    free_port(config.PORT)

    browser_host = "127.0.0.1" if config.HOST == "0.0.0.0" else config.HOST
    print(f"\n[OK] Starting server: http://{browser_host}:{config.PORT}")
    print("[INFO] Press Ctrl+C to stop the application.\n")

    # Start browser in background thread
    threading.Thread(target=open_browser, daemon=True).start()

    # Start uvicorn
    import uvicorn
    uvicorn.run("app:app", host=config.HOST, port=config.PORT, reload=False, log_level="info")

if __name__ == "__main__":
    main()
