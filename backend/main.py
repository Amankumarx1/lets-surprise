"""Let's Surprise — FastAPI backend with realtime WebSockets & privacy-first draw API."""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import re
import time
import urllib.parse
import urllib.request
from collections import OrderedDict, defaultdict
from pathlib import Path
from typing import Optional

import qrcode
import qrcode.image.svg
from fastapi import FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from backend.config import DATA_DIR, DB_PATH, FRONTEND_DIR, PUBLIC_BASE_URL
from backend.database import Database, RoomError, normalize_room_code
from backend.models import (
    AssignmentResponse,
    ChatMessageRequest,
    CreateOrJoinResponse,
    CreateRoomRequest,
    ExclusionPairRequest,
    FinaleResponse,
    GuessRequest,
    JoinRoomRequest,
    ReadyRequest,
    RecoverSessionRequest,
    RoomPreviewResponse,
    SecretNoteRequest,
    ShareNoteRequest,
    UpdateMyChitRequest,
    UpdateRoomRequest,
)

ALLOWED_REACTIONS = {"🎉", "🔥", "🥂", "✨", "😂", "❤️", "🎆", "👏", "👋"}
ALLOWED_SPEECH = {
    "Hurry up! ⏰",
    "I'm ready! ✅",
    "Don't peek! 👀",
    "Happy 2027! 🥂",
    "Who got me? 🤔",
    "Love your chit! ✨",
}
_RECOVER_ATTEMPTS: dict[str, list[float]] = defaultdict(list)
_CHAT_ATTEMPTS: dict[str, list[float]] = defaultdict(list)
ALLOWED_AVATAR_STYLES = {
    "adventurer",
    "jonna-kids",
    "avataaars",
    "big-smile",
    "big-ears",
    "toon-head",
    "micah",
    "open-peeps",
    "miniavs",
    "pixel-art",
    "bottts",
}
_AVATAR_SEED_CLEAN_RE = re.compile(r"[^A-Za-z0-9 _-]+")
_UNSAFE_SVG_RE = re.compile(r"<script|foreignObject|(?:^|[\s\"'])on[a-zA-Z]+\s*=", re.IGNORECASE)
_AVATAR_MEM_CACHE: "OrderedDict[str, bytes]" = OrderedDict()
_AVATAR_CACHE_MAX = 400


def _sanitize_avatar_seed(raw: str) -> str:
    cleaned = _AVATAR_SEED_CLEAN_RE.sub("", str(raw or "")).strip()[:40]
    return cleaned or "guest"


def _fallback_avatar_svg(seed: str) -> bytes:
    initial = (seed[:1] or "?").upper()
    hue = int(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:4], 16) % 360
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none">'
        f'<circle cx="50" cy="40" r="21" fill="hsl({hue},70%,72%)" stroke="#180f28" stroke-width="3"/>'
        f'<path d="M18 90 C18 66, 82 66, 82 90" fill="hsl({(hue + 25) % 360},65%,58%)" stroke="#180f28" stroke-width="3"/>'
        f'<text x="50" y="48" text-anchor="middle" font-family="Inter,sans-serif" font-size="22" font-weight="800" fill="#1f1224">{initial}</text>'
        f"</svg>"
    )
    return svg.encode("utf-8")


def _fetch_dicebear_svg(style: str, seed: str, cache_dir: Path) -> bytes:
    key = f"{style}:{seed}"
    cached = _AVATAR_MEM_CACHE.get(key)
    if cached is not None:
        _AVATAR_MEM_CACHE.move_to_end(key)
        return cached

    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:24]
    cache_file = cache_dir / f"{style}_{digest}.svg"
    if cache_file.exists():
        data = cache_file.read_bytes()
        if data.lstrip().startswith(b"<svg") and not _UNSAFE_SVG_RE.search(data.decode("utf-8", "ignore")):
            _AVATAR_MEM_CACHE[key] = data
            return data

    url = f"https://api.dicebear.com/11.x/{style}/svg?seed={urllib.parse.quote(seed)}&backgroundColor="
    req = urllib.request.Request(url, headers={"User-Agent": "LetsSurprise/2.0"})
    try:
        with urllib.request.urlopen(req, timeout=4.5) as resp:
            raw = resp.read(200_000)
        decoded = raw.decode("utf-8", "ignore")
        if not decoded.lstrip().startswith("<svg") or _UNSAFE_SVG_RE.search(decoded):
            return _fallback_avatar_svg(seed)
        cache_dir.mkdir(parents=True, exist_ok=True)
        cache_file.write_bytes(raw)
        _AVATAR_MEM_CACHE[key] = raw
        if len(_AVATAR_MEM_CACHE) > _AVATAR_CACHE_MAX:
            _AVATAR_MEM_CACHE.popitem(last=False)
        return raw
    except Exception:
        return _fallback_avatar_svg(seed)


class RoomHub:
    """In-memory room-scoped WebSocket broadcast hub."""

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def register(self, room_code: str, ws: WebSocket) -> None:
        async with self._lock:
            self._connections[room_code].add(ws)

    async def unregister(self, room_code: str, ws: WebSocket) -> None:
        async with self._lock:
            conns = self._connections.get(room_code)
            if conns:
                conns.discard(ws)
                if not conns:
                    del self._connections[room_code]

    async def broadcast(self, room_code: str, payload: dict) -> None:
        async with self._lock:
            targets = list(self._connections.get(room_code, ()))
        if not targets:
            return
        message = json.dumps(payload)
        dead: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_text(message)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                conns = self._connections.get(room_code)
                if conns:
                    for ws in dead:
                        conns.discard(ws)
                    if not conns:
                        del self._connections[room_code]


def _extract_token(
    authorization: Optional[str] = None, x_session_token: Optional[str] = None
) -> Optional[str]:
    if x_session_token and x_session_token.strip():
        return x_session_token.strip()
    if authorization and authorization.lower().startswith("bearer "):
        tok = authorization[7:].strip()
        if tok:
            return tok
    return None


def create_app(db_path=DB_PATH) -> FastAPI:
    app = FastAPI(title="Let's Surprise API", version="2.0.0")
    db = Database(db_path=db_path)
    hub = RoomHub()
    app.state.db = db
    app.state.hub = hub

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        if request.url.path.startswith("/api/") and not request.url.path.startswith("/api/avatar/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(RoomError)
    async def room_error_handler(_request: Request, exc: RoomError):
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})

    avatar_cache_dir = DATA_DIR / "avatar_cache"

    @app.get("/api/health")
    async def health() -> dict:
        return {"ok": True, "service": "lets-surprise"}

    @app.get("/api/avatar/{style}/{seed}.svg")
    async def get_avatar_svg(style: str, seed: str):
        clean_style = style.strip().lower()
        if clean_style not in ALLOWED_AVATAR_STYLES:
            raise HTTPException(status_code=400, detail="Unsupported avatar style.")
        clean_seed = _sanitize_avatar_seed(urllib.parse.unquote(seed))
        svg_bytes = await asyncio.to_thread(_fetch_dicebear_svg, clean_style, clean_seed, avatar_cache_dir)
        return Response(
            content=svg_bytes,
            media_type="image/svg+xml",
            headers={"Cache-Control": "public, max-age=86400"},
        )

    @app.post("/api/rooms", response_model=CreateOrJoinResponse, status_code=201)
    async def create_room(body: CreateRoomRequest):
        return db.create_room(
            room_name=body.room_name,
            host_name=body.host_name,
            target_count=body.target_count,
            host_participates=body.host_participates,
            host_chit_style=body.host_chit_style.model_dump() if body.host_chit_style else None,
        )

    @app.get("/api/rooms/{code}", response_model=RoomPreviewResponse)
    async def get_room(
        code: str,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        token = _extract_token(authorization, x_session_token)
        return db.get_room(code, token)

    @app.post("/api/rooms/{code}/join", response_model=CreateOrJoinResponse, status_code=201)
    async def join_room(code: str, body: JoinRoomRequest):
        norm_code = normalize_room_code(code)
        result, ws_event = db.join_room(
            code=norm_code,
            display_name=body.display_name,
            chit_style=body.chit_style.model_dump() if body.chit_style else None,
        )
        await hub.broadcast(norm_code, ws_event)
        return result

    @app.patch("/api/rooms/{code}", response_model=RoomPreviewResponse)
    async def update_room(
        code: str,
        body: UpdateRoomRequest,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        fields_set = body.model_fields_set
        payload, ws_event = db.update_room(
            code=norm_code,
            token=token,
            room_name=body.room_name if "room_name" in fields_set else None,
            target_count=body.target_count if "target_count" in fields_set else None,
        )
        await hub.broadcast(norm_code, ws_event)
        return payload

    @app.patch("/api/rooms/{code}/me/chit")
    async def update_my_chit(
        code: str,
        body: UpdateMyChitRequest,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        result, ws_event = db.update_my_chit(
            code=norm_code,
            token=token,
            chit_style=body.chit_style.model_dump(),
        )
        await hub.broadcast(norm_code, ws_event)
        return result

    @app.post("/api/rooms/{code}/me/ready")
    async def set_ready(
        code: str,
        body: ReadyRequest,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        result, ws_event = db.set_ready(code=norm_code, token=token, is_ready=body.is_ready)
        await hub.broadcast(norm_code, ws_event)
        return result

    @app.post("/api/rooms/{code}/exclusions")
    async def add_exclusion(
        code: str,
        body: ExclusionPairRequest,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        result, ws_event = db.add_exclusion(
            code=norm_code,
            token=token,
            participant_a=body.participant_a,
            participant_b=body.participant_b,
        )
        await hub.broadcast(norm_code, ws_event)
        return result

    @app.delete("/api/rooms/{code}/exclusions")
    async def remove_exclusion(
        code: str,
        body: ExclusionPairRequest,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        result, ws_event = db.remove_exclusion(
            code=norm_code,
            token=token,
            participant_a=body.participant_a,
            participant_b=body.participant_b,
        )
        await hub.broadcast(norm_code, ws_event)
        return result

    @app.delete("/api/rooms/{code}/participants/{participant_id}", response_model=RoomPreviewResponse)
    async def remove_participant(
        code: str,
        participant_id: str,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        payload, ws_event = db.remove_participant(
            code=norm_code,
            token=token,
            participant_id=participant_id,
        )
        await hub.broadcast(norm_code, ws_event)
        return payload

    @app.post("/api/rooms/{code}/draw", response_model=RoomPreviewResponse)
    async def start_draw(
        code: str,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        payload, ws_event = db.start_draw(code=norm_code, token=token)
        await hub.broadcast(norm_code, ws_event)
        return payload

    @app.get("/api/rooms/{code}/me/assignment", response_model=AssignmentResponse)
    async def get_my_assignment(
        code: str,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        token = _extract_token(authorization, x_session_token)
        return db.get_my_assignment(code=code, token=token)

    @app.post("/api/rooms/{code}/me/reveal", response_model=AssignmentResponse)
    async def reveal_my_assignment(
        code: str,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        result, ws_events = db.reveal_my_assignment(code=norm_code, token=token)
        if ws_events:
            for ev in ws_events:
                await hub.broadcast(norm_code, ev)
        return result

    @app.post("/api/rooms/{code}/me/guess")
    async def submit_guess(
        code: str,
        body: GuessRequest,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        result, ws_event = db.submit_guess(
            code=norm_code,
            token=token,
            guessed_participant_id=body.guessed_participant_id,
        )
        await hub.broadcast(norm_code, ws_event)
        return result

    @app.post("/api/rooms/{code}/me/note")
    async def submit_secret_note(
        code: str,
        body: SecretNoteRequest,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        result, ws_event = db.submit_secret_note(
            code=norm_code,
            token=token,
            message=body.message,
        )
        await hub.broadcast(norm_code, ws_event)
        return result

    @app.post("/api/rooms/{code}/me/note/share")
    async def share_received_note(
        code: str,
        body: ShareNoteRequest,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        result, ws_event = db.set_received_note_shared(
            code=norm_code,
            token=token,
            shared=body.shared,
        )
        await hub.broadcast(norm_code, ws_event)
        return result

    @app.post("/api/rooms/{code}/recover", response_model=CreateOrJoinResponse)
    async def recover_session(code: str, body: RecoverSessionRequest):
        norm_code = normalize_room_code(code)
        rl_key = f"{norm_code}:{body.display_name.casefold()}"
        now = time.monotonic()
        attempts = [t for t in _RECOVER_ATTEMPTS[rl_key] if now - t < 60.0]
        if len(attempts) >= 8:
            _RECOVER_ATTEMPTS[rl_key] = attempts
            raise HTTPException(status_code=429, detail="Too many recovery attempts. Wait a minute and try again.")
        attempts.append(now)
        _RECOVER_ATTEMPTS[rl_key] = attempts
        result = db.recover_session(
            code=norm_code,
            display_name=body.display_name,
            recovery_pin=body.recovery_pin,
        )
        _RECOVER_ATTEMPTS.pop(rl_key, None)
        return result

    @app.post("/api/rooms/{code}/rematch", response_model=RoomPreviewResponse)
    async def start_rematch(
        code: str,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        result, ws_event = db.start_rematch(code=norm_code, token=token)
        await hub.broadcast(norm_code, ws_event)
        return result

    @app.post("/api/rooms/{code}/finale", response_model=FinaleResponse)
    async def reveal_finale(
        code: str,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        payload, ws_event = db.reveal_finale(code=norm_code, token=token)
        await hub.broadcast(norm_code, ws_event)
        return payload

    @app.get("/api/rooms/{code}/chat")
    async def list_chat_messages(
        code: str,
        after_id: int = 0,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        token = _extract_token(authorization, x_session_token)
        return db.get_chat_messages(code=code, token=token, after_id=after_id)

    @app.post("/api/rooms/{code}/chat", status_code=201)
    async def send_chat_message(
        code: str,
        body: ChatMessageRequest,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        norm_code = normalize_room_code(code)
        token = _extract_token(authorization, x_session_token)
        rl_key = f"{norm_code}:{hashlib.sha256((token or '').encode('utf-8')).hexdigest()[:12]}"
        now = time.monotonic()
        recent = [t for t in _CHAT_ATTEMPTS[rl_key] if now - t < 10.0]
        if len(recent) >= 10:
            _CHAT_ATTEMPTS[rl_key] = recent
            raise HTTPException(status_code=429, detail="Slow down a bit! Too many chat messages at once.")
        result, ws_event = db.post_chat_message(
            code=norm_code,
            token=token,
            message=body.message,
        )
        recent.append(now)
        _CHAT_ATTEMPTS[rl_key] = recent
        await hub.broadcast(norm_code, ws_event)
        return result

    @app.get("/api/rooms/{code}/finale", response_model=FinaleResponse)
    async def get_finale(
        code: str,
        authorization: Optional[str] = Header(default=None),
        x_session_token: Optional[str] = Header(default=None),
    ):
        token = _extract_token(authorization, x_session_token)
        return db.get_finale(code=code, token=token)

    @app.get("/api/rooms/{code}/qr")
    async def get_room_qr(code: str, request: Request):
        norm_code = normalize_room_code(code)
        db.get_room(norm_code, None)
        origin = PUBLIC_BASE_URL or str(request.base_url).rstrip("/")
        invite_url = f"{origin}/room/{norm_code}"
        img = qrcode.make(
            invite_url,
            image_factory=qrcode.image.svg.SvgPathImage,
            box_size=8,
            border=2,
        )
        buf = io.BytesIO()
        img.save(buf)
        return Response(content=buf.getvalue(), media_type="image/svg+xml")

    @app.websocket("/ws/rooms/{code}")
    async def room_ws(ws: WebSocket, code: str):
        norm_code = normalize_room_code(code)
        await ws.accept()
        try:
            raw_auth = await asyncio.wait_for(ws.receive_text(), timeout=5.0)
            msg = json.loads(raw_auth)
            token = msg.get("token") if isinstance(msg, dict) else None
        except Exception:
            await ws.close(code=4401)
            return

        auth = db.authenticate_ws(norm_code, token)
        if not auth:
            await ws.close(code=4401)
            return

        await hub.register(norm_code, ws)
        recent_events: list[float] = []
        try:
            await ws.send_text(json.dumps({"type": "connected", "code": norm_code}))
            while True:
                data = await ws.receive_text()
                if data == "ping":
                    await ws.send_text("pong")
                    continue
                if len(data) > 256:
                    continue
                now = time.monotonic()
                recent_events = [t for t in recent_events if now - t < 1.0]
                if len(recent_events) >= 5:
                    continue
                try:
                    incoming = json.loads(data)
                except Exception:
                    continue
                if not isinstance(incoming, dict):
                    continue
                ev_type = incoming.get("type")
                if ev_type == "reaction":
                    emoji = incoming.get("emoji")
                    if isinstance(emoji, str) and emoji in ALLOWED_REACTIONS:
                        recent_events.append(now)
                        await hub.broadcast(
                            norm_code,
                            {
                                "type": "reaction",
                                "emoji": emoji,
                                "sender_name": auth["display_name"],
                            },
                        )
                elif ev_type == "firework":
                    recent_events.append(now)
                    await hub.broadcast(
                        norm_code,
                        {
                            "type": "firework",
                            "sender_name": auth["display_name"],
                        },
                    )
                elif ev_type == "say":
                    text = incoming.get("text")
                    if isinstance(text, str) and text in ALLOWED_SPEECH:
                        recent_events.append(now)
                        await hub.broadcast(
                            norm_code,
                            {
                                "type": "speech",
                                "participant_id": auth.get("participant_id"),
                                "sender_name": auth["display_name"],
                                "text": text,
                            },
                        )
        except WebSocketDisconnect:
            pass
        finally:
            await hub.unregister(norm_code, ws)

    if FRONTEND_DIR.exists():
        assets_dir = FRONTEND_DIR / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/styles.css")
        async def serve_css():
            return FileResponse(FRONTEND_DIR / "styles.css", media_type="text/css")

        @app.get("/app.js")
        async def serve_js():
            return FileResponse(FRONTEND_DIR / "app.js", media_type="application/javascript")

        @app.get("/effects.js")
        async def serve_effects():
            return FileResponse(FRONTEND_DIR / "effects.js", media_type="application/javascript")

        @app.get("/chit-studio.js")
        async def serve_chit_studio():
            return FileResponse(FRONTEND_DIR / "chit-studio.js", media_type="application/javascript")

        @app.get("/scene.js")
        async def serve_scene():
            return FileResponse(FRONTEND_DIR / "scene.js", media_type="application/javascript")

        @app.get("/landing.js")
        async def serve_landing():
            return FileResponse(FRONTEND_DIR / "landing.js", media_type="application/javascript")

        @app.get("/manifest.json")
        async def serve_manifest():
            return FileResponse(FRONTEND_DIR / "manifest.json", media_type="application/manifest+json")

        @app.get("/")
        @app.get("/room/{code}")
        @app.get("/create")
        @app.get("/join")
        async def serve_index(code: Optional[str] = None):
            return FileResponse(FRONTEND_DIR / "index.html", media_type="text/html")

    return app


app = create_app()
