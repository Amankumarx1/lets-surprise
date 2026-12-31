from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
_DEFAULT_DATA_DIR = Path("/tmp/lets-surprise-data") if os.getenv("VERCEL") else BASE_DIR / "data"
DATA_DIR = Path(os.getenv("NEW_YEAR_CHIT_DATA_DIR", os.getenv("MY_SANTA_DATA_DIR", str(_DEFAULT_DATA_DIR))))
DB_PATH = Path(os.getenv("NEW_YEAR_CHIT_DB_PATH", os.getenv("MY_SANTA_DB_PATH", str(DATA_DIR / "new_year_chit.db"))))
_DEFAULT_FRONTEND_DIR = BASE_DIR / "public" if (BASE_DIR / "public").exists() else BASE_DIR / "frontend"
FRONTEND_DIR = _DEFAULT_FRONTEND_DIR

ROOM_CODE_PREFIX = "NY27-"
ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
ROOM_CODE_SUFFIX_LEN = 4

MIN_PARTICIPANTS = 2
MAX_PARTICIPANTS = 100
DEFAULT_TARGET_COUNT = 8

AVATAR_PALETTE = [
    "#F5B73B",  # sparkler gold
    "#E04B96",  # firework magenta
    "#2AA9E0",  # electric cyan
    "#8B5CF6",  # royal violet
    "#10B981",  # emerald
    "#F97316",  # warm amber
    "#3B82F6",  # midnight blue
    "#EC4899",  # neon rose
]

APP_HOST = os.getenv("NEW_YEAR_CHIT_HOST", os.getenv("MY_SANTA_HOST", "127.0.0.1"))
APP_PORT = int(os.getenv("NEW_YEAR_CHIT_PORT", os.getenv("MY_SANTA_PORT", "8000")))
PUBLIC_BASE_URL = os.getenv("NEW_YEAR_CHIT_PUBLIC_URL", os.getenv("MY_SANTA_PUBLIC_URL", "")).rstrip("/")
