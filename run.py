"""Single-command launcher for Let's Surprise with automatic free-port selection."""

from __future__ import annotations

import socket
import sys

import uvicorn

from backend.config import APP_HOST, APP_PORT


def _can_bind(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind((host, port))
            return True
        except OSError:
            return False


def _choose_port(host: str, preferred: int, max_offset: int = 20) -> int:
    if _can_bind(host, preferred):
        return preferred
    for candidate in range(preferred + 1, preferred + max_offset + 1):
        if _can_bind(host, candidate):
            print(
                f"Note: Port {preferred} is already in use — starting Let's Surprise on free port {candidate} instead."
            )
            return candidate
    print(
        f"Error: Ports {preferred}-{preferred + max_offset} are all in use. "
        "Close an existing server or set NEW_YEAR_CHIT_PORT.",
        file=sys.stderr,
    )
    sys.exit(1)


if __name__ == "__main__":
    port = _choose_port(APP_HOST, APP_PORT)
    print(f"Let's Surprise is starting at http://{APP_HOST}:{port}")
    uvicorn.run("backend.main:app", host=APP_HOST, port=port, reload=False)
