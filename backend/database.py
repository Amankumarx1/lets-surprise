"""SQLite persistence layer with atomic transactions and hashed room-scoped tokens."""

from __future__ import annotations

import hashlib
import json
import secrets
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator, Optional

from backend.config import (
    AVATAR_PALETTE,
    DB_PATH,
    MAX_PARTICIPANTS,
    MIN_PARTICIPANTS,
    ROOM_CODE_ALPHABET,
    ROOM_CODE_PREFIX,
    ROOM_CODE_SUFFIX_LEN,
)
from backend.draw import generate_derangement


class RoomError(Exception):
    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def normalize_room_code(code: str) -> str:
    return code.strip().upper()


def generate_room_code() -> str:
    suffix = "".join(secrets.choice(ROOM_CODE_ALPHABET) for _ in range(ROOM_CODE_SUFFIX_LEN))
    return f"{ROOM_CODE_PREFIX}{suffix}"


def generate_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_recovery_pin() -> str:
    return f"{secrets.randbelow(9000) + 1000}"


def hash_recovery_pin(room_id: str, pin: str) -> str:
    return hashlib.sha256(f"{room_id}:{pin.strip()}".encode("utf-8")).hexdigest()


def _pick_avatar_color(index: int) -> str:
    return AVATAR_PALETTE[index % len(AVATAR_PALETTE)]


def _parse_chit_style(raw: Optional[str]) -> Optional[dict[str, Any]]:
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def _dump_chit_style(style: Optional[dict[str, Any]]) -> Optional[str]:
    if not style:
        return None
    return json.dumps(style, separators=(",", ":"))


class Database:
    def __init__(self, db_path: Path = DB_PATH) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        conn.execute("PRAGMA busy_timeout=5000;")
        return conn

    @contextmanager
    def transaction(self, immediate: bool = False) -> Iterator[sqlite3.Connection]:
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE" if immediate else "BEGIN")
            yield conn
            conn.execute("COMMIT")
        except Exception:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()

    def init_schema(self) -> None:
        conn = self._connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS rooms (
                    id TEXT PRIMARY KEY,
                    code TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    host_name TEXT NOT NULL,
                    host_token_hash TEXT NOT NULL,
                    host_avatar_color TEXT NOT NULL,
                    target_count INTEGER NOT NULL DEFAULT 8,
                    status TEXT NOT NULL DEFAULT 'lobby'
                        CHECK (status IN ('lobby', 'drawn', 'completed')),
                    round_number INTEGER NOT NULL DEFAULT 1,
                    total_participants INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    locked_at TEXT,
                    drawn_at TEXT,
                    completed_at TEXT,
                    finale_revealed_at TEXT
                );

                CREATE TABLE IF NOT EXISTS participants (
                    id TEXT PRIMARY KEY,
                    room_id TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    display_name_norm TEXT NOT NULL,
                    avatar_color TEXT NOT NULL,
                    chit_style_json TEXT,
                    token_hash TEXT NOT NULL UNIQUE,
                    recovery_pin_hash TEXT,
                    guess_giver_id TEXT,
                    is_host INTEGER NOT NULL DEFAULT 0,
                    is_ready INTEGER NOT NULL DEFAULT 0,
                    joined_at TEXT NOT NULL,
                    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
                    UNIQUE (room_id, display_name_norm)
                );

                CREATE TABLE IF NOT EXISTS exclusions (
                    room_id TEXT NOT NULL,
                    participant_a TEXT NOT NULL,
                    participant_b TEXT NOT NULL,
                    PRIMARY KEY (room_id, participant_a, participant_b),
                    CHECK (participant_a != participant_b),
                    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
                    FOREIGN KEY (participant_a) REFERENCES participants(id) ON DELETE CASCADE,
                    FOREIGN KEY (participant_b) REFERENCES participants(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS assignments (
                    room_id TEXT NOT NULL,
                    giver_id TEXT NOT NULL,
                    receiver_id TEXT NOT NULL,
                    secret_note TEXT,
                    note_sent_at TEXT,
                    note_shared_at TEXT,
                    created_at TEXT NOT NULL,
                    revealed_at TEXT,
                    PRIMARY KEY (room_id, giver_id),
                    UNIQUE (room_id, receiver_id),
                    CHECK (giver_id != receiver_id),
                    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
                    FOREIGN KEY (giver_id) REFERENCES participants(id) ON DELETE CASCADE,
                    FOREIGN KEY (receiver_id) REFERENCES participants(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS activity_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_id TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    display_name TEXT,
                    avatar_color TEXT,
                    message TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS chat_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_id TEXT NOT NULL,
                    participant_id TEXT,
                    display_name TEXT NOT NULL,
                    avatar_color TEXT NOT NULL,
                    avatar_style TEXT,
                    avatar_seed TEXT,
                    is_host INTEGER NOT NULL DEFAULT 0,
                    message TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_rooms_code ON rooms(code);
                CREATE INDEX IF NOT EXISTS idx_participants_room ON participants(room_id, joined_at);
                CREATE INDEX IF NOT EXISTS idx_activity_room ON activity_events(room_id, id DESC);
                CREATE INDEX IF NOT EXISTS idx_chat_room ON chat_messages(room_id, id DESC);
                """
            )
            # Idempotent schema upgrades for existing local databases.
            p_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(participants)").fetchall()
            }
            if "chit_style_json" not in p_cols:
                conn.execute("ALTER TABLE participants ADD COLUMN chit_style_json TEXT")
            if "is_ready" not in p_cols:
                conn.execute("ALTER TABLE participants ADD COLUMN is_ready INTEGER NOT NULL DEFAULT 0")
            if "recovery_pin_hash" not in p_cols:
                conn.execute("ALTER TABLE participants ADD COLUMN recovery_pin_hash TEXT")
            if "guess_giver_id" not in p_cols:
                conn.execute("ALTER TABLE participants ADD COLUMN guess_giver_id TEXT")
            r_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(rooms)").fetchall()
            }
            if "finale_revealed_at" not in r_cols:
                conn.execute("ALTER TABLE rooms ADD COLUMN finale_revealed_at TEXT")
            if "round_number" not in r_cols:
                conn.execute("ALTER TABLE rooms ADD COLUMN round_number INTEGER NOT NULL DEFAULT 1")
            a_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(assignments)").fetchall()
            }
            if "secret_note" not in a_cols:
                conn.execute("ALTER TABLE assignments ADD COLUMN secret_note TEXT")
            if "note_sent_at" not in a_cols:
                conn.execute("ALTER TABLE assignments ADD COLUMN note_sent_at TEXT")
            if "note_shared_at" not in a_cols:
                conn.execute("ALTER TABLE assignments ADD COLUMN note_shared_at TEXT")
        finally:
            conn.close()

    def _resolve_auth(
        self, conn: sqlite3.Connection, room: sqlite3.Row, token: Optional[str]
    ) -> Optional[dict[str, Any]]:
        if not token:
            return None
        tok_hash = hash_token(token.strip())
        is_host = secrets.compare_digest(tok_hash, room["host_token_hash"])

        participant = conn.execute(
            "SELECT * FROM participants WHERE room_id = ? AND token_hash = ?",
            (room["id"], tok_hash),
        ).fetchone()

        if not is_host and participant is None:
            return None

        if participant is not None:
            return {
                "role": "host" if is_host else "participant",
                "is_host": is_host,
                "is_participant": True,
                "is_ready": bool(participant["is_ready"]),
                "participant_id": participant["id"],
                "display_name": participant["display_name"],
                "avatar_color": participant["avatar_color"],
                "my_guess_id": participant["guess_giver_id"],
                "chit_style": _parse_chit_style(participant["chit_style_json"]),
            }

        return {
            "role": "host",
            "is_host": True,
            "is_participant": False,
            "is_ready": False,
            "participant_id": None,
            "display_name": room["host_name"],
            "avatar_color": room["host_avatar_color"],
            "my_guess_id": None,
            "chit_style": None,
        }

    def _build_room_payload(
        self, conn: sqlite3.Connection, room: sqlite3.Row, auth: Optional[dict[str, Any]]
    ) -> dict[str, Any]:
        counts = conn.execute(
            """
            SELECT
                (SELECT COUNT(*) FROM participants WHERE room_id = ?) AS participant_count,
                (SELECT COUNT(*) FROM participants WHERE room_id = ? AND is_ready = 1) AS ready_count,
                (SELECT COUNT(*) FROM participants WHERE room_id = ? AND guess_giver_id IS NOT NULL) AS guesses_count,
                (SELECT COUNT(*) FROM assignments WHERE room_id = ? AND secret_note IS NOT NULL) AS notes_count,
                (SELECT COUNT(*) FROM assignments WHERE room_id = ? AND note_shared_at IS NOT NULL) AS shared_notes_count,
                (SELECT COUNT(*) FROM assignments WHERE room_id = ? AND revealed_at IS NOT NULL) AS revealed_count,
                (SELECT COUNT(*) FROM chat_messages WHERE room_id = ?) AS chat_count
            """,
            (room["id"], room["id"], room["id"], room["id"], room["id"], room["id"], room["id"]),
        ).fetchone()
        participant_count = int(counts["participant_count"])
        ready_count = int(counts["ready_count"])
        guesses_count = int(counts["guesses_count"])
        notes_count = int(counts["notes_count"])
        shared_notes_count = int(counts["shared_notes_count"])
        revealed_count = int(counts["revealed_count"])
        chat_count = int(counts["chat_count"])
        finale_at = room["finale_revealed_at"]

        payload: dict[str, Any] = {
            "code": room["code"],
            "name": room["name"],
            "status": room["status"],
            "round_number": int(room["round_number"] or 1),
            "participant_count": participant_count,
            "ready_count": ready_count,
            "guesses_count": guesses_count,
            "notes_count": notes_count,
            "shared_notes_count": shared_notes_count if finale_at else 0,
            "chat_count": chat_count,
            "target_count": max(int(room["target_count"]), participant_count),
            "revealed_count": revealed_count,
            "can_join": room["status"] == "lobby" and participant_count < MAX_PARTICIPANTS,
            "finale_revealed": finale_at is not None,
            "created_at": room["created_at"],
            "locked_at": room["locked_at"],
            "drawn_at": room["drawn_at"],
            "completed_at": room["completed_at"],
            "finale_revealed_at": finale_at,
            "authenticated": auth is not None,
            "me": auth,
            "participants": None,
            "exclusions": None,
            "activity": None,
        }

        if auth is not None:
            rows = conn.execute(
                """
                SELECT id, display_name, avatar_color, is_host, is_ready, joined_at, chit_style_json
                FROM participants
                WHERE room_id = ?
                ORDER BY joined_at ASC, rowid ASC
                """,
                (room["id"],),
            ).fetchall()
            payload["participants"] = [
                {
                    "id": r["id"],
                    "display_name": r["display_name"],
                    "avatar_color": r["avatar_color"],
                    "is_host": bool(r["is_host"]),
                    "is_ready": bool(r["is_ready"]),
                    "joined_at": r["joined_at"],
                    "chit_style": _parse_chit_style(r["chit_style_json"]),
                }
                for r in rows
            ]

            ex_rows = conn.execute(
                """
                SELECT e.participant_a, pa.display_name AS name_a,
                       e.participant_b, pb.display_name AS name_b
                FROM exclusions e
                JOIN participants pa ON pa.id = e.participant_a
                JOIN participants pb ON pb.id = e.participant_b
                WHERE e.room_id = ?
                ORDER BY pa.display_name ASC, pb.display_name ASC
                """,
                (room["id"],),
            ).fetchall()
            payload["exclusions"] = [
                {
                    "id_a": x["participant_a"],
                    "name_a": x["name_a"],
                    "id_b": x["participant_b"],
                    "name_b": x["name_b"],
                }
                for x in ex_rows
            ]

            ev_rows = conn.execute(
                """
                SELECT id, event_type, display_name, avatar_color, message, created_at
                FROM activity_events
                WHERE room_id = ?
                ORDER BY id DESC
                LIMIT 30
                """,
                (room["id"],),
            ).fetchall()
            payload["activity"] = [
                {
                    "id": e["id"],
                    "event_type": e["event_type"],
                    "display_name": e["display_name"],
                    "avatar_color": e["avatar_color"],
                    "message": e["message"],
                    "created_at": e["created_at"],
                }
                for e in ev_rows
            ]

        return payload

    def create_room(
        self,
        *,
        room_name: str,
        host_name: str,
        target_count: int,
        host_participates: bool,
        host_chit_style: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        room_id = str(uuid.uuid4())
        token = generate_session_token()
        tok_hash = hash_token(token)
        now = utc_now_iso()
        host_color = _pick_avatar_color(0)

        with self.transaction(immediate=True) as conn:
            code = ""
            for _ in range(25):
                candidate = generate_room_code()
                exists = conn.execute(
                    "SELECT 1 FROM rooms WHERE code = ?", (candidate,)
                ).fetchone()
                if not exists:
                    code = candidate
                    break
            if not code:
                raise RoomError(500, "Could not generate a unique room code. Please retry.")

            conn.execute(
                """
                INSERT INTO rooms (
                    id, code, name, host_name, host_token_hash, host_avatar_color,
                    target_count, status, total_participants, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'lobby', 0, ?)
                """,
                (
                    room_id,
                    code,
                    room_name,
                    host_name,
                    tok_hash,
                    host_color,
                    target_count,
                    now,
                ),
            )

            participant_id: Optional[str] = None
            recovery_pin: Optional[str] = None
            if host_participates:
                participant_id = str(uuid.uuid4())
                recovery_pin = generate_recovery_pin()
                conn.execute(
                    """
                    INSERT INTO participants (
                        id, room_id, display_name, display_name_norm,
                        avatar_color, chit_style_json, token_hash, recovery_pin_hash, is_host, joined_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                    """,
                    (
                        participant_id,
                        room_id,
                        host_name,
                        host_name.casefold(),
                        host_color,
                        _dump_chit_style(host_chit_style),
                        tok_hash,
                        hash_recovery_pin(room_id, recovery_pin),
                        now,
                    ),
                )
                conn.execute(
                    """
                    INSERT INTO activity_events (room_id, event_type, display_name, avatar_color, message, created_at)
                    VALUES (?, 'joined', ?, ?, ?, ?)
                    """,
                    (room_id, host_name, host_color, f"{host_name} started the room!", now),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO activity_events (room_id, event_type, display_name, avatar_color, message, created_at)
                    VALUES (?, 'room_created', ?, ?, ?, ?)
                    """,
                    (room_id, host_name, host_color, f"{host_name} opened the Surprise Circle!", now),
                )

            room = conn.execute("SELECT * FROM rooms WHERE id = ?", (room_id,)).fetchone()
            auth = self._resolve_auth(conn, room, token)
            return {
                "room": self._build_room_payload(conn, room, auth),
                "session": {
                    "token": token,
                    "role": "host",
                    "is_host": True,
                    "is_participant": host_participates,
                    "participant_id": participant_id,
                    "display_name": host_name,
                    "avatar_color": host_color,
                    "recovery_pin": recovery_pin,
                },
            }

    def join_room(
        self,
        *,
        code: str,
        display_name: str,
        chit_style: Optional[dict[str, Any]] = None,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        norm_name = display_name.casefold()
        token = generate_session_token()
        tok_hash = hash_token(token)
        participant_id = str(uuid.uuid4())
        now = utc_now_iso()

        with self.transaction(immediate=True) as conn:
            room = conn.execute(
                "SELECT * FROM rooms WHERE code = ?", (norm_code,)
            ).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found. Double-check the invite code.")

            if room["status"] != "lobby":
                raise RoomError(
                    409,
                    "This draw has already started — joining is closed.",
                )

            existing_count = int(
                conn.execute(
                    "SELECT COUNT(*) FROM participants WHERE room_id = ?", (room["id"],)
                ).fetchone()[0]
            )
            if existing_count >= MAX_PARTICIPANTS:
                raise RoomError(409, f"This room is full ({MAX_PARTICIPANTS} participants max).")

            dup = conn.execute(
                "SELECT 1 FROM participants WHERE room_id = ? AND display_name_norm = ?",
                (room["id"], norm_name),
            ).fetchone()
            if dup is not None:
                raise RoomError(
                    409,
                    f"Someone named \"{display_name}\" is already in this room. Try adding a last initial!",
                )

            color = _pick_avatar_color(existing_count)
            recovery_pin = generate_recovery_pin()
            conn.execute(
                """
                INSERT INTO participants (
                    id, room_id, display_name, display_name_norm,
                    avatar_color, chit_style_json, token_hash, recovery_pin_hash, is_host, joined_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                """,
                (
                    participant_id,
                    room["id"],
                    display_name,
                    norm_name,
                    color,
                    _dump_chit_style(chit_style),
                    tok_hash,
                    hash_recovery_pin(room["id"], recovery_pin),
                    now,
                ),
            )
            cur = conn.execute(
                """
                INSERT INTO activity_events (room_id, event_type, display_name, avatar_color, message, created_at)
                VALUES (?, 'joined', ?, ?, ?, ?)
                """,
                (room["id"], display_name, color, f"{display_name} joined the room!", now),
            )
            event_id = cur.lastrowid

            auth = self._resolve_auth(conn, room, token)
            room_payload = self._build_room_payload(conn, room, auth)
            response = {
                "room": room_payload,
                "session": {
                    "token": token,
                    "role": "participant",
                    "is_host": False,
                    "is_participant": True,
                    "participant_id": participant_id,
                    "display_name": display_name,
                    "avatar_color": color,
                    "recovery_pin": recovery_pin,
                },
            }
            ws_event = {
                "type": "participant_joined",
                "participant": {
                    "id": participant_id,
                    "display_name": display_name,
                    "avatar_color": color,
                    "is_host": False,
                    "is_ready": False,
                    "joined_at": now,
                    "chit_style": chit_style,
                },
                "event": {
                    "id": event_id,
                    "event_type": "joined",
                    "display_name": display_name,
                    "avatar_color": color,
                    "message": f"{display_name} joined the room!",
                    "created_at": now,
                },
                "participant_count": room_payload["participant_count"],
                "target_count": room_payload["target_count"],
            }
            return response, ws_event

    def get_room(self, code: str, token: Optional[str]) -> dict[str, Any]:
        norm_code = normalize_room_code(code)
        with self.transaction(immediate=False) as conn:
            room = conn.execute(
                "SELECT * FROM rooms WHERE code = ?", (norm_code,)
            ).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            return self._build_room_payload(conn, room, auth)

    def authenticate_ws(self, code: str, token: Optional[str]) -> Optional[dict[str, Any]]:
        norm_code = normalize_room_code(code)
        with self.transaction(immediate=False) as conn:
            room = conn.execute(
                "SELECT * FROM rooms WHERE code = ?", (norm_code,)
            ).fetchone()
            if room is None:
                return None
            return self._resolve_auth(conn, room, token)

    def update_room(
        self,
        *,
        code: str,
        token: Optional[str],
        room_name: Optional[str],
        target_count: Optional[int],
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        with self.transaction(immediate=True) as conn:
            room = conn.execute(
                "SELECT * FROM rooms WHERE code = ?", (norm_code,)
            ).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_host"]:
                raise RoomError(403, "Only the room host can update room settings.")
            if room["status"] != "lobby":
                raise RoomError(409, "Room settings are locked after the draw starts.")

            new_name = room_name if room_name is not None else room["name"]
            new_target = target_count if target_count is not None else room["target_count"]

            conn.execute(
                "UPDATE rooms SET name = ?, target_count = ? WHERE id = ?",
                (new_name, new_target, room["id"]),
            )
            updated = conn.execute("SELECT * FROM rooms WHERE id = ?", (room["id"],)).fetchone()
            payload = self._build_room_payload(conn, updated, auth)
            ws_event = {
                "type": "room_updated",
                "name": payload["name"],
                "target_count": payload["target_count"],
                "participant_count": payload["participant_count"],
            }
            return payload, ws_event

    def update_my_chit(
        self,
        *,
        code: str,
        token: Optional[str],
        chit_style: dict[str, Any],
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        with self.transaction(immediate=True) as conn:
            room = conn.execute(
                "SELECT * FROM rooms WHERE code = ?", (norm_code,)
            ).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_participant"] or not auth["participant_id"]:
                raise RoomError(403, "Only participating members can customize a chit.")
            if room["status"] != "lobby":
                raise RoomError(409, "Chits are locked inside the bowl once the draw has started.")
            conn.execute(
                "UPDATE participants SET chit_style_json = ? WHERE id = ? AND room_id = ?",
                (_dump_chit_style(chit_style), auth["participant_id"], room["id"]),
            )
            ws_event = {
                "type": "participant_chit_updated",
                "participant_id": auth["participant_id"],
                "chit_style": chit_style,
            }
            return {"ok": True, "chit_style": chit_style}, ws_event

    def set_ready(
        self,
        *,
        code: str,
        token: Optional[str],
        is_ready: bool,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        with self.transaction(immediate=True) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_participant"] or not auth["participant_id"]:
                raise RoomError(403, "Only participating members can toggle ready status.")
            if room["status"] != "lobby":
                raise RoomError(409, "Roster is already locked.")
            conn.execute(
                "UPDATE participants SET is_ready = ? WHERE id = ? AND room_id = ?",
                (1 if is_ready else 0, auth["participant_id"], room["id"]),
            )
            counts = conn.execute(
                """
                SELECT
                    COUNT(*) AS total,
                    SUM(CASE WHEN is_ready = 1 THEN 1 ELSE 0 END) AS ready
                FROM participants WHERE room_id = ?
                """,
                (room["id"],),
            ).fetchone()
            ready_count = int(counts["ready"] or 0)
            total = int(counts["total"] or 0)
            ws_event = {
                "type": "participant_ready_changed",
                "participant_id": auth["participant_id"],
                "is_ready": is_ready,
                "ready_count": ready_count,
                "total": total,
            }
            return {"ok": True, "is_ready": is_ready, "ready_count": ready_count, "total": total}, ws_event

    def _exclusions_payload(self, conn: sqlite3.Connection, room_id: str) -> list[dict[str, Any]]:
        ex_rows = conn.execute(
            """
            SELECT e.participant_a, pa.display_name AS name_a,
                   e.participant_b, pb.display_name AS name_b
            FROM exclusions e
            JOIN participants pa ON pa.id = e.participant_a
            JOIN participants pb ON pb.id = e.participant_b
            WHERE e.room_id = ?
            ORDER BY pa.display_name ASC, pb.display_name ASC
            """,
            (room_id,),
        ).fetchall()
        return [
            {
                "id_a": x["participant_a"],
                "name_a": x["name_a"],
                "id_b": x["participant_b"],
                "name_b": x["name_b"],
            }
            for x in ex_rows
        ]

    def add_exclusion(
        self,
        *,
        code: str,
        token: Optional[str],
        participant_a: str,
        participant_b: str,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        if participant_a == participant_b:
            raise RoomError(400, "Choose two different participants for an exclusion rule.")
        a, b = sorted((participant_a, participant_b))
        with self.transaction(immediate=True) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_host"]:
                raise RoomError(403, "Only the room host can manage exclusion rules.")
            if room["status"] != "lobby":
                raise RoomError(409, "Exclusion rules are locked after the draw starts.")
            found = conn.execute(
                "SELECT COUNT(*) FROM participants WHERE room_id = ? AND id IN (?, ?)",
                (room["id"], a, b),
            ).fetchone()[0]
            if found != 2:
                raise RoomError(404, "Both participants must belong to this room.")
            conn.execute(
                "INSERT OR IGNORE INTO exclusions (room_id, participant_a, participant_b) VALUES (?, ?, ?)",
                (room["id"], a, b),
            )
            exclusions = self._exclusions_payload(conn, room["id"])
            ws_event = {"type": "exclusions_updated", "exclusions": exclusions}
            return {"ok": True, "exclusions": exclusions}, ws_event

    def remove_exclusion(
        self,
        *,
        code: str,
        token: Optional[str],
        participant_a: str,
        participant_b: str,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        a, b = sorted((participant_a, participant_b))
        with self.transaction(immediate=True) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_host"]:
                raise RoomError(403, "Only the room host can manage exclusion rules.")
            if room["status"] != "lobby":
                raise RoomError(409, "Exclusion rules are locked after the draw starts.")
            conn.execute(
                "DELETE FROM exclusions WHERE room_id = ? AND participant_a = ? AND participant_b = ?",
                (room["id"], a, b),
            )
            exclusions = self._exclusions_payload(conn, room["id"])
            ws_event = {"type": "exclusions_updated", "exclusions": exclusions}
            return {"ok": True, "exclusions": exclusions}, ws_event

    def remove_participant(
        self,
        *,
        code: str,
        token: Optional[str],
        participant_id: str,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        now = utc_now_iso()
        with self.transaction(immediate=True) as conn:
            room = conn.execute(
                "SELECT * FROM rooms WHERE code = ?", (norm_code,)
            ).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_host"]:
                raise RoomError(403, "Only the room host can remove participants.")
            if room["status"] != "lobby":
                raise RoomError(409, "Roster is locked — participants cannot be removed after the draw.")

            target = conn.execute(
                "SELECT * FROM participants WHERE id = ? AND room_id = ?",
                (participant_id, room["id"]),
            ).fetchone()
            if target is None:
                raise RoomError(404, "Participant not found in this room.")
            if target["is_host"]:
                raise RoomError(400, "The host cannot be removed from the roster.")

            conn.execute("DELETE FROM participants WHERE id = ?", (participant_id,))
            cur = conn.execute(
                """
                INSERT INTO activity_events (room_id, event_type, display_name, avatar_color, message, created_at)
                VALUES (?, 'removed', ?, ?, ?, ?)
                """,
                (
                    room["id"],
                    target["display_name"],
                    target["avatar_color"],
                    f"{target['display_name']} left the room.",
                    now,
                ),
            )
            event_id = cur.lastrowid
            payload = self._build_room_payload(conn, room, auth)
            ws_event = {
                "type": "participant_removed",
                "participant_id": participant_id,
                "participant_count": payload["participant_count"],
                "target_count": payload["target_count"],
                "event": {
                    "id": event_id,
                    "event_type": "removed",
                    "display_name": target["display_name"],
                    "avatar_color": target["avatar_color"],
                    "message": f"{target['display_name']} left the room.",
                    "created_at": now,
                },
            }
            return payload, ws_event

    def start_draw(self, *, code: str, token: Optional[str]) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        now = utc_now_iso()
        with self.transaction(immediate=True) as conn:
            room = conn.execute(
                "SELECT * FROM rooms WHERE code = ?", (norm_code,)
            ).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_host"]:
                raise RoomError(403, "Only the room host can start the draw.")
            if room["status"] != "lobby":
                raise RoomError(409, "The Let's Surprise draw has already been run for this room.")

            p_rows = conn.execute(
                "SELECT id, display_name_norm FROM participants WHERE room_id = ? ORDER BY joined_at ASC, rowid ASC",
                (room["id"],),
            ).fetchall()
            participant_ids = [r["id"] for r in p_rows]
            name_by_id = {r["id"]: r["display_name_norm"] for r in p_rows}
            total = len(participant_ids)
            if total < MIN_PARTICIPANTS:
                raise RoomError(
                    400,
                    f"At least {MIN_PARTICIPANTS} participants are required before starting the draw.",
                )

            # Load optional exclusion pairs (bidirectional no-pair rules).
            ex_rows = conn.execute(
                "SELECT participant_a, participant_b FROM exclusions WHERE room_id = ?",
                (room["id"],),
            ).fetchall()
            forbidden_pairs = [(x["participant_a"], x["participant_b"]) for x in ex_rows]

            # Generate fair uniform derangement honoring exclusions and insert atomically.
            try:
                mapping = generate_derangement(participant_ids, forbidden_pairs=forbidden_pairs)
            except ValueError as exc:
                raise RoomError(400, str(exc)) from exc
            # Defense-in-depth: also assert no giver matches their recipient by normalized name.
            for giver, receiver in mapping.items():
                if giver == receiver or name_by_id[giver] == name_by_id[receiver]:
                    raise RoomError(500, "Draw validation failed: self-match prevented.")
            conn.executemany(
                """
                INSERT INTO assignments (room_id, giver_id, receiver_id, created_at, revealed_at)
                VALUES (?, ?, ?, ?, NULL)
                """,
                [(room["id"], giver, receiver, now) for giver, receiver in mapping.items()],
            )
            conn.execute(
                """
                UPDATE rooms
                SET status = 'drawn', locked_at = ?, drawn_at = ?, total_participants = ?
                WHERE id = ?
                """,
                (now, now, total, room["id"]),
            )
            cur = conn.execute(
                """
                INSERT INTO activity_events (room_id, event_type, display_name, avatar_color, message, created_at)
                VALUES (?, 'draw_started', NULL, NULL, ?, ?)
                """,
                (
                    room["id"],
                    f"Roster locked with {total} friends. Let's Surprise — the draw is complete!",
                    now,
                ),
            )
            event_id = cur.lastrowid

            updated_room = conn.execute("SELECT * FROM rooms WHERE id = ?", (room["id"],)).fetchone()
            payload = self._build_room_payload(conn, updated_room, auth)

            # NEVER include pairing/assignment details in the response or WebSocket broadcast.
            ws_event = {
                "type": "draw_countdown",
                "seconds": 3,
                "status": "drawn",
                "total_participants": total,
                "revealed_count": 0,
                "drawn_at": now,
                "event": {
                    "id": event_id,
                    "event_type": "draw_started",
                    "display_name": None,
                    "avatar_color": None,
                    "message": f"Roster locked with {total} friends. Let's Surprise — the draw is complete!",
                    "created_at": now,
                },
            }
            return payload, ws_event

    def _assignment_note_fields(
        self, conn: sqlite3.Connection, room: sqlite3.Row, participant_id: str, my_note: Optional[str], my_note_sent_at: Optional[str]
    ) -> dict[str, Any]:
        notes_count = int(
            conn.execute(
                "SELECT COUNT(*) FROM assignments WHERE room_id = ? AND secret_note IS NOT NULL",
                (room["id"],),
            ).fetchone()[0]
        )
        recv_row = conn.execute(
            """
            SELECT a.secret_note, a.note_sent_at, a.note_shared_at,
                   g.display_name AS g_name, g.chit_style_json AS g_style
            FROM assignments a
            JOIN participants g ON g.id = a.giver_id
            WHERE a.room_id = ? AND a.receiver_id = ?
            """,
            (room["id"], participant_id),
        ).fetchone()
        has_received = bool(recv_row and recv_row["secret_note"])
        finale_open = room["finale_revealed_at"] is not None
        if finale_open and has_received and recv_row is not None:
            g_style = _parse_chit_style(recv_row["g_style"]) or {}
            return {
                "notes_count": notes_count,
                "my_note": my_note,
                "my_note_sent_at": my_note_sent_at,
                "has_received_note": True,
                "received_note": recv_row["secret_note"],
                "received_note_sent_at": recv_row["note_sent_at"],
                "received_note_shared": recv_row["note_shared_at"] is not None,
                "received_note_from_name": recv_row["g_name"],
                "received_note_from_avatar_style": g_style.get("avatar_style"),
                "received_note_from_avatar_seed": g_style.get("avatar_seed"),
            }
        return {
            "notes_count": notes_count,
            "my_note": my_note,
            "my_note_sent_at": my_note_sent_at,
            # Strictly hide even the per-user existence of an incoming note before Grand Finale
            # so nobody can correlate notes_progress broadcasts with who picked their chit!
            "has_received_note": False,
            "received_note": None,
            "received_note_sent_at": None,
            "received_note_shared": False,
            "received_note_from_name": None,
            "received_note_from_avatar_style": None,
            "received_note_from_avatar_seed": None,
        }

    def get_my_assignment(self, *, code: str, token: Optional[str]) -> dict[str, Any]:
        norm_code = normalize_room_code(code)
        with self.transaction(immediate=False) as conn:
            room = conn.execute(
                "SELECT * FROM rooms WHERE code = ?", (norm_code,)
            ).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth:
                raise RoomError(401, "Valid room session token required.")

            counts = conn.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM participants WHERE room_id = ?) AS total,
                    (SELECT COUNT(*) FROM participants WHERE room_id = ? AND guess_giver_id IS NOT NULL) AS guesses,
                    (SELECT COUNT(*) FROM assignments WHERE room_id = ? AND revealed_at IS NOT NULL) AS revealed,
                    (SELECT COUNT(*) FROM assignments WHERE room_id = ? AND secret_note IS NOT NULL) AS notes_count
                """,
                (room["id"], room["id"], room["id"], room["id"]),
            ).fetchone()
            total = int(counts["total"])
            guesses_count = int(counts["guesses"])
            revealed = int(counts["revealed"])
            notes_count = int(counts["notes_count"])

            if not auth["is_participant"] or room["status"] == "lobby":
                return {
                    "status": room["status"],
                    "round_number": int(room["round_number"] or 1),
                    "has_assignment": False,
                    "has_revealed": False,
                    "revealed_at": None,
                    "recipient": None,
                    "revealed_count": revealed,
                    "guesses_count": guesses_count,
                    "notes_count": notes_count,
                    "my_guess_id": auth.get("my_guess_id"),
                    "total_participants": total,
                    "finale_revealed": room["finale_revealed_at"] is not None,
                }

            row = conn.execute(
                """
                SELECT a.revealed_at, a.secret_note, a.note_sent_at,
                       p.id, p.display_name, p.display_name_norm, p.avatar_color, p.chit_style_json
                FROM assignments a
                JOIN participants p ON p.id = a.receiver_id
                WHERE a.room_id = ? AND a.giver_id = ?
                """,
                (room["id"], auth["participant_id"]),
            ).fetchone()
            if row is None:
                raise RoomError(404, "No assignment found for your session.")
            if row["id"] == auth["participant_id"] or row["display_name_norm"] == auth["display_name"].casefold():
                raise RoomError(500, "Self-match detected and blocked.")

            has_revealed = row["revealed_at"] is not None
            note_fields = self._assignment_note_fields(
                conn, room, auth["participant_id"], row["secret_note"], row["note_sent_at"]
            )
            return {
                "status": room["status"],
                "round_number": int(room["round_number"] or 1),
                "has_assignment": True,
                "has_revealed": has_revealed,
                "revealed_at": row["revealed_at"],
                # Never leak the recipient payload before the player explicitly opens their chit!
                "recipient": {
                    "id": row["id"],
                    "display_name": row["display_name"],
                    "avatar_color": row["avatar_color"],
                    "chit_style": _parse_chit_style(row["chit_style_json"]),
                } if has_revealed else None,
                "revealed_count": revealed,
                "guesses_count": guesses_count,
                "my_guess_id": auth.get("my_guess_id"),
                "total_participants": total,
                "finale_revealed": room["finale_revealed_at"] is not None,
                **note_fields,
            }

    def reveal_my_assignment(
        self, *, code: str, token: Optional[str]
    ) -> tuple[dict[str, Any], Optional[list[dict[str, Any]]]]:
        norm_code = normalize_room_code(code)
        now = utc_now_iso()
        with self.transaction(immediate=True) as conn:
            room = conn.execute(
                "SELECT * FROM rooms WHERE code = ?", (norm_code,)
            ).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth:
                raise RoomError(401, "Valid room session token required.")
            if not auth["is_participant"]:
                raise RoomError(403, "You are organizing this room and do not have a chit to reveal.")
            if room["status"] == "lobby":
                raise RoomError(409, "The draw has not started yet.")

            row = conn.execute(
                """
                SELECT a.revealed_at, a.secret_note, a.note_sent_at,
                       p.id, p.display_name, p.display_name_norm, p.avatar_color, p.chit_style_json
                FROM assignments a
                JOIN participants p ON p.id = a.receiver_id
                WHERE a.room_id = ? AND a.giver_id = ?
                """,
                (room["id"], auth["participant_id"]),
            ).fetchone()
            if row is None:
                raise RoomError(404, "No assignment found for your session.")
            if row["id"] == auth["participant_id"] or row["display_name_norm"] == auth["display_name"].casefold():
                raise RoomError(500, "Self-match detected and blocked.")

            newly_revealed = False
            revealed_at = row["revealed_at"]
            if revealed_at is None:
                newly_revealed = True
                revealed_at = now
                conn.execute(
                    "UPDATE assignments SET revealed_at = ? WHERE room_id = ? AND giver_id = ?",
                    (revealed_at, room["id"], auth["participant_id"]),
                )

            counts = conn.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM participants WHERE room_id = ?) AS total,
                    (SELECT COUNT(*) FROM participants WHERE room_id = ? AND guess_giver_id IS NOT NULL) AS guesses,
                    (SELECT COUNT(*) FROM assignments WHERE room_id = ? AND revealed_at IS NOT NULL) AS revealed
                """,
                (room["id"], room["id"], room["id"]),
            ).fetchone()
            total = int(counts["total"])
            guesses_count = int(counts["guesses"])
            revealed = int(counts["revealed"])

            new_status = room["status"]
            just_completed = False
            if total > 0 and revealed == total and room["status"] == "drawn":
                new_status = "completed"
                just_completed = True
                conn.execute(
                    "UPDATE rooms SET status = 'completed', completed_at = ? WHERE id = ?",
                    (now, room["id"]),
                )

            note_fields = self._assignment_note_fields(
                conn, room, auth["participant_id"], row["secret_note"], row["note_sent_at"]
            )
            result = {
                "status": new_status,
                "round_number": int(room["round_number"] or 1),
                "has_assignment": True,
                "has_revealed": True,
                "revealed_at": revealed_at,
                "recipient": {
                    "id": row["id"],
                    "display_name": row["display_name"],
                    "avatar_color": row["avatar_color"],
                    "chit_style": _parse_chit_style(row["chit_style_json"]),
                },
                "revealed_count": revealed,
                "guesses_count": guesses_count,
                "my_guess_id": auth.get("my_guess_id"),
                "total_participants": total,
                "finale_revealed": room["finale_revealed_at"] is not None,
                **note_fields,
            }

            # Strictly aggregate events: NO names, NO participant IDs, NO hints!
            events: list[dict[str, Any]] = []
            if newly_revealed:
                events.append(
                    {
                        "type": "reveal_progress",
                        "status": new_status,
                        "revealed_count": revealed,
                        "total_participants": total,
                    }
                )
            if just_completed:
                events.append(
                    {
                        "type": "room_completed",
                        "status": "completed",
                        "revealed_count": revealed,
                        "total_participants": total,
                        "completed_at": now,
                    }
                )

            return result, events or None

    def _build_finale_payload(self, conn: sqlite3.Connection, room: sqlite3.Row) -> dict[str, Any]:
        rows = conn.execute(
            """
            SELECT
                a.secret_note, a.note_sent_at, a.note_shared_at,
                g.id AS g_id, g.display_name AS g_name, g.avatar_color AS g_color, g.chit_style_json AS g_style,
                r.id AS r_id, r.display_name AS r_name, r.avatar_color AS r_color, r.chit_style_json AS r_style
            FROM assignments a
            JOIN participants g ON g.id = a.giver_id
            JOIN participants r ON r.id = a.receiver_id
            WHERE a.room_id = ?
            """,
            (room["id"],),
        ).fetchall()

        def _ref(pid: str, name: str, color: str, raw_style: Optional[str]) -> dict[str, Any]:
            st = _parse_chit_style(raw_style) or {}
            return {
                "id": pid,
                "display_name": name,
                "avatar_color": color,
                "avatar_style": st.get("avatar_style"),
                "avatar_seed": st.get("avatar_seed"),
            }

        pair_by_giver = {
            row["g_id"]: {
                "giver": _ref(row["g_id"], row["g_name"], row["g_color"], row["g_style"]),
                "receiver": _ref(row["r_id"], row["r_name"], row["r_color"], row["r_style"]),
            }
            for row in rows
        }
        notes: list[dict[str, Any]] = []
        notes_count = 0
        shared_notes_count = 0
        for row in rows:
            has_note = bool(row["secret_note"])
            is_shared = bool(has_note and row["note_shared_at"])
            if has_note:
                notes_count += 1
            if is_shared:
                shared_notes_count += 1
            g_st = _parse_chit_style(row["g_style"]) or {}
            r_st = _parse_chit_style(row["r_style"]) or {}
            notes.append({
                "receiver_id": row["r_id"],
                "receiver_name": row["r_name"],
                "receiver_avatar_style": r_st.get("avatar_style"),
                "receiver_avatar_seed": r_st.get("avatar_seed"),
                "giver_id": row["g_id"],
                "giver_name": row["g_name"],
                "giver_avatar_style": g_st.get("avatar_style"),
                "giver_avatar_seed": g_st.get("avatar_seed"),
                "has_note": has_note,
                "shared": is_shared,
                "shared_at": row["note_shared_at"] if is_shared else None,
                # Strictly only expose message text on the shared wall after the recipient opts to show it!
                "message": row["secret_note"] if is_shared else None,
            })
        notes.sort(key=lambda x: (0 if x["shared"] else 1, x["shared_at"] or "", x["receiver_name"].casefold()))
        actual_giver_by_receiver = {row["r_id"]: (row["g_id"], row["g_name"]) for row in rows}
        ordered: list[dict[str, Any]] = []
        visited: set[str] = set()
        for start in list(pair_by_giver.keys()):
            cur = start
            while cur in pair_by_giver and cur not in visited:
                visited.add(cur)
                edge = pair_by_giver[cur]
                ordered.append(edge)
                cur = edge["receiver"]["id"]

        p_rows = conn.execute(
            "SELECT id, display_name, guess_giver_id FROM participants WHERE room_id = ? ORDER BY joined_at ASC, rowid ASC",
            (room["id"],),
        ).fetchall()
        name_by_id = {p["id"]: p["display_name"] for p in p_rows}
        guesses: list[dict[str, Any]] = []
        winners: list[str] = []
        for p in p_rows:
            actual_gid, actual_gname = actual_giver_by_receiver.get(p["id"], ("", ""))
            gid = p["guess_giver_id"]
            correct = bool(gid and gid == actual_gid)
            if correct:
                winners.append(p["display_name"])
            guesses.append({
                "participant_id": p["id"],
                "display_name": p["display_name"],
                "guessed_giver_id": gid,
                "guessed_giver_name": name_by_id.get(gid) if gid else None,
                "actual_giver_id": actual_gid,
                "actual_giver_name": actual_gname,
                "guessed_correctly": correct,
            })

        return {
            "code": room["code"],
            "round_number": int(room["round_number"] or 1),
            "revealed_at": room["finale_revealed_at"],
            "pairings": ordered,
            "guesses": guesses,
            "winners": winners,
            "notes": notes,
            "notes_count": notes_count,
            "shared_notes_count": shared_notes_count,
        }

    def submit_secret_note(
        self,
        *,
        code: str,
        token: Optional[str],
        message: str,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        now = utc_now_iso()
        with self.transaction(immediate=True) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_participant"] or not auth["participant_id"]:
                raise RoomError(403, "Only participating members can send a secret note.")
            if room["status"] == "lobby":
                raise RoomError(409, "Wait for the draw to start before sending a secret note.")
            if room["finale_revealed_at"]:
                raise RoomError(409, "Secret notes are locked — the Grand Finale is already revealed!")

            row = conn.execute(
                "SELECT revealed_at FROM assignments WHERE room_id = ? AND giver_id = ?",
                (room["id"], auth["participant_id"]),
            ).fetchone()
            if row is None:
                raise RoomError(404, "No assignment found for your session.")
            if row["revealed_at"] is None:
                raise RoomError(409, "Open your chit first before sending a secret note.")

            conn.execute(
                """
                UPDATE assignments
                SET secret_note = ?, note_sent_at = ?
                WHERE room_id = ? AND giver_id = ?
                """,
                (message, now, room["id"], auth["participant_id"]),
            )
            counts = conn.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM participants WHERE room_id = ?) AS total,
                    (SELECT COUNT(*) FROM assignments WHERE room_id = ? AND secret_note IS NOT NULL) AS notes_count
                """,
                (room["id"], room["id"]),
            ).fetchone()
            total = int(counts["total"] or 0)
            notes_count = int(counts["notes_count"] or 0)
            # Strictly aggregate count only — zero sender/recipient identity leaked!
            ws_event = {
                "type": "notes_progress",
                "notes_count": notes_count,
                "total_participants": total,
            }
            return {
                "ok": True,
                "my_note": message,
                "my_note_sent_at": now,
                "notes_count": notes_count,
                "total_participants": total,
            }, ws_event

    def set_received_note_shared(
        self,
        *,
        code: str,
        token: Optional[str],
        shared: bool,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        now = utc_now_iso()
        with self.transaction(immediate=True) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_participant"] or not auth["participant_id"]:
                raise RoomError(403, "Only participating members can share their received note.")
            if not room["finale_revealed_at"]:
                raise RoomError(403, "Notes unlock when the host reveals the Grand Finale.")

            row = conn.execute(
                "SELECT secret_note FROM assignments WHERE room_id = ? AND receiver_id = ?",
                (room["id"], auth["participant_id"]),
            ).fetchone()
            if row is None or not row["secret_note"]:
                raise RoomError(404, "No secret note has been left for you in this round.")

            shared_at = now if shared else None
            conn.execute(
                "UPDATE assignments SET note_shared_at = ? WHERE room_id = ? AND receiver_id = ?",
                (shared_at, room["id"], auth["participant_id"]),
            )
            payload = self._build_finale_payload(conn, room)
            ws_event = {
                "type": "finale_notes_updated",
                "receiver_id": auth["participant_id"],
                "receiver_name": auth["display_name"],
                "shared": shared,
                **payload,
            }
            return {
                "ok": True,
                "shared": shared,
                "shared_at": shared_at,
                "finale": payload,
            }, ws_event

    def submit_guess(
        self,
        *,
        code: str,
        token: Optional[str],
        guessed_participant_id: str,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        with self.transaction(immediate=True) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_participant"] or not auth["participant_id"]:
                raise RoomError(403, "Only participating members can submit a guess.")
            if room["status"] == "lobby":
                raise RoomError(409, "Wait for the draw to start before guessing.")
            if room["finale_revealed_at"]:
                raise RoomError(409, "Guesses are locked — the Grand Finale is already revealed!")
            if guessed_participant_id == auth["participant_id"]:
                raise RoomError(400, "You cannot guess yourself!")
            target = conn.execute(
                "SELECT id FROM participants WHERE room_id = ? AND id = ?",
                (room["id"], guessed_participant_id),
            ).fetchone()
            if target is None:
                raise RoomError(404, "Selected participant is not in this room.")
            conn.execute(
                "UPDATE participants SET guess_giver_id = ? WHERE id = ? AND room_id = ?",
                (guessed_participant_id, auth["participant_id"], room["id"]),
            )
            counts = conn.execute(
                """
                SELECT
                    COUNT(*) AS total,
                    SUM(CASE WHEN guess_giver_id IS NOT NULL THEN 1 ELSE 0 END) AS guesses
                FROM participants WHERE room_id = ?
                """,
                (room["id"],),
            ).fetchone()
            total = int(counts["total"] or 0)
            guesses_count = int(counts["guesses"] or 0)
            # Strictly aggregate count only — zero spoilers before finale!
            ws_event = {
                "type": "guesses_progress",
                "guesses_count": guesses_count,
                "total_participants": total,
            }
            return {
                "ok": True,
                "my_guess_id": guessed_participant_id,
                "guesses_count": guesses_count,
                "total_participants": total,
            }, ws_event

    def recover_session(
        self,
        *,
        code: str,
        display_name: str,
        recovery_pin: str,
    ) -> dict[str, Any]:
        norm_code = normalize_room_code(code)
        norm_name = display_name.casefold()
        with self.transaction(immediate=True) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            participant = conn.execute(
                "SELECT * FROM participants WHERE room_id = ? AND display_name_norm = ?",
                (room["id"], norm_name),
            ).fetchone()
            if participant is None or not participant["recovery_pin_hash"]:
                raise RoomError(401, "Invalid name or recovery PIN for this circle.")
            expected_hash = hash_recovery_pin(room["id"], recovery_pin)
            if not secrets.compare_digest(expected_hash, participant["recovery_pin_hash"]):
                raise RoomError(401, "Invalid name or recovery PIN for this circle.")

            new_token = generate_session_token()
            new_hash = hash_token(new_token)
            conn.execute(
                "UPDATE participants SET token_hash = ? WHERE id = ?",
                (new_hash, participant["id"]),
            )
            if participant["is_host"]:
                conn.execute(
                    "UPDATE rooms SET host_token_hash = ? WHERE id = ?",
                    (new_hash, room["id"]),
                )
            updated_room = conn.execute("SELECT * FROM rooms WHERE id = ?", (room["id"],)).fetchone()
            auth = self._resolve_auth(conn, updated_room, new_token)
            return {
                "room": self._build_room_payload(conn, updated_room, auth),
                "session": {
                    "token": new_token,
                    "role": "host" if participant["is_host"] else "participant",
                    "is_host": bool(participant["is_host"]),
                    "is_participant": True,
                    "participant_id": participant["id"],
                    "display_name": participant["display_name"],
                    "avatar_color": participant["avatar_color"],
                    "recovery_pin": recovery_pin.strip(),
                },
            }

    def start_rematch(self, *, code: str, token: Optional[str]) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        now = utc_now_iso()
        with self.transaction(immediate=True) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_host"]:
                raise RoomError(403, "Only the room host can start Round 2.")
            if room["status"] == "lobby":
                raise RoomError(409, "You're already in the lobby!")

            next_round = int(room["round_number"] or 1) + 1
            conn.execute("DELETE FROM assignments WHERE room_id = ?", (room["id"],))
            conn.execute(
                "UPDATE participants SET is_ready = 0, guess_giver_id = NULL WHERE room_id = ?",
                (room["id"],),
            )
            conn.execute(
                """
                UPDATE rooms
                SET status = 'lobby',
                    round_number = ?,
                    locked_at = NULL,
                    drawn_at = NULL,
                    completed_at = NULL,
                    finale_revealed_at = NULL
                WHERE id = ?
                """,
                (next_round, room["id"]),
            )
            msg = f"Round {next_round} is open! Same crew, fresh draw — tap Ready!"
            cur = conn.execute(
                """
                INSERT INTO activity_events (room_id, event_type, display_name, avatar_color, message, created_at)
                VALUES (?, 'rematch', ?, ?, ?, ?)
                """,
                (room["id"], auth["display_name"], auth["avatar_color"], msg, now),
            )
            event_id = cur.lastrowid
            updated = conn.execute("SELECT * FROM rooms WHERE id = ?", (room["id"],)).fetchone()
            fresh_auth = self._resolve_auth(conn, updated, token)
            payload = self._build_room_payload(conn, updated, fresh_auth)
            ws_event = {
                "type": "rematch_started",
                "round_number": next_round,
                "event": {
                    "id": event_id,
                    "event_type": "rematch",
                    "display_name": auth["display_name"],
                    "avatar_color": auth["avatar_color"],
                    "message": msg,
                    "created_at": now,
                },
            }
            return payload, ws_event

    def reveal_finale(self, *, code: str, token: Optional[str]) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        now = utc_now_iso()
        with self.transaction(immediate=True) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth or not auth["is_host"]:
                raise RoomError(403, "Only the room host can unlock the Grand Finale circle reveal.")
            if room["status"] == "lobby":
                raise RoomError(409, "The draw has not started yet.")
            counts = conn.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM participants WHERE room_id = ?) AS total,
                    (SELECT COUNT(*) FROM assignments WHERE room_id = ? AND revealed_at IS NOT NULL) AS revealed
                """,
                (room["id"], room["id"]),
            ).fetchone()
            total = int(counts["total"] or 0)
            revealed = int(counts["revealed"] or 0)
            if total == 0 or revealed < total:
                raise RoomError(
                    409,
                    f"Everyone must open their chit before ending the round ({revealed}/{total} opened).",
                )
            if not room["finale_revealed_at"]:
                conn.execute(
                    "UPDATE rooms SET finale_revealed_at = ? WHERE id = ?",
                    (now, room["id"]),
                )
            updated = conn.execute("SELECT * FROM rooms WHERE id = ?", (room["id"],)).fetchone()
            payload = self._build_finale_payload(conn, updated)
            ws_event = {"type": "finale_revealed", **payload}
            return payload, ws_event

    def get_finale(self, *, code: str, token: Optional[str]) -> dict[str, Any]:
        norm_code = normalize_room_code(code)
        with self.transaction(immediate=False) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth:
                raise RoomError(401, "Valid room session token required.")
            if not room["finale_revealed_at"]:
                raise RoomError(403, "The Grand Finale circle has not been revealed by the host yet.")
            return self._build_finale_payload(conn, room)

    def get_chat_messages(
        self,
        *,
        code: str,
        token: Optional[str],
        after_id: int = 0,
        limit: int = 80,
    ) -> dict[str, Any]:
        norm_code = normalize_room_code(code)
        safe_after = max(0, int(after_id or 0))
        safe_limit = max(1, min(120, int(limit or 80)))
        with self.transaction(immediate=False) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth:
                raise RoomError(401, "Valid room session token required.")
            if safe_after > 0:
                rows = conn.execute(
                    """
                    SELECT id, participant_id, display_name, avatar_color, avatar_style,
                           avatar_seed, is_host, message, created_at
                    FROM chat_messages
                    WHERE room_id = ? AND id > ?
                    ORDER BY id ASC
                    LIMIT ?
                    """,
                    (room["id"], safe_after, safe_limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT id, participant_id, display_name, avatar_color, avatar_style,
                           avatar_seed, is_host, message, created_at
                    FROM (
                        SELECT id, participant_id, display_name, avatar_color, avatar_style,
                               avatar_seed, is_host, message, created_at
                        FROM chat_messages
                        WHERE room_id = ?
                        ORDER BY id DESC
                        LIMIT ?
                    ) sub
                    ORDER BY id ASC
                    """,
                    (room["id"], safe_limit),
                ).fetchall()
            messages = [
                {
                    "id": int(r["id"]),
                    "participant_id": r["participant_id"],
                    "display_name": r["display_name"],
                    "avatar_color": r["avatar_color"],
                    "avatar_style": r["avatar_style"],
                    "avatar_seed": r["avatar_seed"],
                    "is_host": bool(r["is_host"]),
                    "message": r["message"],
                    "created_at": r["created_at"],
                }
                for r in rows
            ]
            total = int(
                conn.execute(
                    "SELECT COUNT(*) FROM chat_messages WHERE room_id = ?", (room["id"],)
                ).fetchone()[0]
            )
            return {"messages": messages, "chat_count": total}

    def post_chat_message(
        self,
        *,
        code: str,
        token: Optional[str],
        message: str,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        norm_code = normalize_room_code(code)
        now = utc_now_iso()
        with self.transaction(immediate=True) as conn:
            room = conn.execute("SELECT * FROM rooms WHERE code = ?", (norm_code,)).fetchone()
            if room is None:
                raise RoomError(404, f"Room {norm_code} not found.")
            auth = self._resolve_auth(conn, room, token)
            if not auth:
                raise RoomError(401, "Valid room session token required.")
            st = auth.get("chit_style") or {}
            avatar_style = st.get("avatar_style") or "3d-arjun"
            avatar_seed = st.get("avatar_seed") or ""
            cur = conn.execute(
                """
                INSERT INTO chat_messages (
                    room_id, participant_id, display_name, avatar_color,
                    avatar_style, avatar_seed, is_host, message, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    room["id"],
                    auth.get("participant_id"),
                    auth["display_name"],
                    auth["avatar_color"],
                    avatar_style,
                    avatar_seed,
                    1 if auth["is_host"] else 0,
                    message,
                    now,
                ),
            )
            msg_id = int(cur.lastrowid)
            chat_count = int(
                conn.execute(
                    "SELECT COUNT(*) FROM chat_messages WHERE room_id = ?", (room["id"],)
                ).fetchone()[0]
            )
            msg_payload = {
                "id": msg_id,
                "participant_id": auth.get("participant_id"),
                "display_name": auth["display_name"],
                "avatar_color": auth["avatar_color"],
                "avatar_style": avatar_style,
                "avatar_seed": avatar_seed,
                "is_host": bool(auth["is_host"]),
                "message": message,
                "created_at": now,
            }
            ws_event = {
                "type": "chat_message",
                "chat": msg_payload,
                "chat_count": chat_count,
            }
            return {"ok": True, "chat": msg_payload, "chat_count": chat_count}, ws_event
