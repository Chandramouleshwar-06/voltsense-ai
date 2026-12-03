"""Serve VoltSense on your local network so other devices (phones, the projector laptop, a
professor's laptop) on the same Wi-Fi can open the demo.

    python scripts/serve_lan.py            # port 8000
    python scripts/serve_lan.py --port 8080

On Windows, allow Python through the firewall for *private* networks when prompted.
"""
import argparse
import socket
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def lan_ip() -> str:
    """The address other devices on this network can reach (no packets are sent)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('10.255.255.255', 1))
        return s.getsockname()[0]
    except OSError:
        return '127.0.0.1'
    finally:
        s.close()


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--port', type=int, default=8000)
    port = p.parse_args().port
    ip = lan_ip()
    print(f"""
  VoltSense demo is starting on your network
  ------------------------------------------
  This computer : http://127.0.0.1:{port}/
  Other devices : http://{ip}:{port}/          (same Wi-Fi)
  Straight to the game: http://{ip}:{port}/login?next=/demo

  Sign in with the demo account shown on the login page. Ctrl+C to stop.
""")
    sys.path.insert(0, str(ROOT))
    import uvicorn
    uvicorn.run('backend.app.main:app', host='0.0.0.0', port=port)


if __name__ == '__main__':
    main()
