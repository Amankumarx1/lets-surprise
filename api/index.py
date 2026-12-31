"""Vercel Serverless Python entrypoint exposing the FastAPI application."""

from __future__ import annotations

import urllib.parse

from backend.main import app as _fastapi_app

_FALLBACK_HEADERS = (
    b"x-vercel-original-url",
    b"x-original-url",
    b"x-forwarded-uri",
    b"x-matched-path",
)


def _is_safe_api_path(path: str) -> bool:
    if not path.startswith(("/api/", "/ws/")):
        return False
    if path in ("/api/index.py", "/api/index"):
        return False
    if "\\" in path or "\x00" in path or "\r" in path or "\n" in path:
        return False
    if ".." in path.split("/"):
        return False
    return True


def _split_query(raw_qs: bytes) -> tuple[str | None, bytes]:
    if not raw_qs:
        return None, b""
    vpath: str | None = None
    kept: list[bytes] = []
    for part in raw_qs.split(b"&"):
        if not part:
            continue
        if part.startswith(b"__vpath="):
            raw_val = part[len(b"__vpath=") :].decode("latin-1")
            vpath = urllib.parse.unquote(raw_val)
        else:
            kept.append(part)
    return vpath, b"&".join(kept)


class _VercelPathNormalizer:
    """Restore original /api/* and /ws/* ASGI paths across Vercel Python rewrites."""

    def __init__(self, asgi_app):
        self.asgi_app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope.get("type") in ("http", "websocket"):
            path = scope.get("path") or ""
            raw_qs = scope.get("query_string") or b""
            vpath, cleaned_qs = _split_query(raw_qs)

            normalized: str | None = None
            if vpath is not None:
                candidate = "/" + vpath.lstrip("/")
                if _is_safe_api_path(candidate):
                    normalized = candidate
            elif path in ("/api/index.py", "/api/index"):
                headers = dict(scope.get("headers") or ())
                for hdr in _FALLBACK_HEADERS:
                    val = headers.get(hdr)
                    if not val:
                        continue
                    candidate = urllib.parse.unquote(val.decode("latin-1").split("?", 1)[0])
                    if _is_safe_api_path(candidate):
                        normalized = candidate
                        break
            elif path == "/health" or path == "/rooms" or path.startswith(("/rooms/", "/avatar/")):
                normalized = "/api" + path

            root_path = scope.get("root_path") or ""
            if normalized is not None or vpath is not None or (root_path and path.startswith(("/api/", "/ws/"))):
                scope = dict(scope)
                if normalized is not None:
                    scope["path"] = normalized
                    scope["raw_path"] = urllib.parse.quote(normalized, safe="/").encode("ascii")
                scope["root_path"] = ""
                scope["query_string"] = cleaned_qs

        await self.asgi_app(scope, receive, send)


app = _VercelPathNormalizer(_fastapi_app)

__all__ = ["app"]
