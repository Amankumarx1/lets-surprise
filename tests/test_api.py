from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.main import create_app


@pytest.fixture()
def client(tmp_path: Path):
    app = create_app(db_path=tmp_path / "test_ny27.db")
    with TestClient(app) as tc:
        yield tc


def test_full_multiplayer_lifecycle_and_privacy(client: TestClient):
    # 1. Host creates room (participating)
    res = client.post(
        "/api/rooms",
        json={
            "room_name": "Midnight 2027 Crew",
            "host_name": "Aman",
            "target_count": 6,
            "host_participates": True,
        },
    )
    assert res.status_code == 201
    created = res.json()
    code = created["room"]["code"]
    assert code.startswith("NY27-")
    host_token = created["session"]["token"]
    assert created["room"]["participant_count"] == 1
    assert created["room"]["status"] == "lobby"

    # Unauthenticated preview hides roster & activity
    preview = client.get(f"/api/rooms/{code}").json()
    assert preview["authenticated"] is False
    assert preview["participants"] is None
    assert preview["activity"] is None
    assert preview["can_join"] is True

    # Cannot start draw with only 1 participant
    bad_draw = client.post(f"/api/rooms/{code}/draw", headers={"X-Session-Token": host_token})
    assert bad_draw.status_code == 400

    # 2. Friends join
    sessions = {"Aman": host_token}
    names = ["Aarav", "Mia", "Kabir", "Zoya", "Priya"]
    for idx, name in enumerate(names):
        j = client.post(
            f"/api/rooms/{code}/join",
            json={"display_name": name},
        )
        assert j.status_code == 201, j.text
        data = j.json()
        sessions[name] = data["session"]["token"]
        assert data["room"]["participant_count"] == idx + 2

    # Duplicate name (case-insensitive) rejected
    dup = client.post(f"/api/rooms/{code}/join", json={"display_name": "mia"})
    assert dup.status_code == 409

    # Non-host cannot start draw or remove participants
    guest_draw = client.post(f"/api/rooms/{code}/draw", headers={"X-Session-Token": sessions["Mia"]})
    assert guest_draw.status_code == 403

    # Sensitive / internal fields are NOT leaked in room roster payload
    lobby = client.get(f"/api/rooms/{code}", headers={"X-Session-Token": host_token}).json()
    assert len(lobby["participants"]) == 6
    for p in lobby["participants"]:
        assert "token" not in p
        assert "token_hash" not in p
        assert "has_revealed" not in p

    # QR code SVG renders cleanly
    qr = client.get(f"/api/rooms/{code}/qr")
    assert qr.status_code == 200
    assert "image/svg+xml" in qr.headers["content-type"]
    assert "<svg" in qr.text

    # 3. Host starts draw — response contains NO mapping
    draw_res = client.post(f"/api/rooms/{code}/draw", headers={"X-Session-Token": host_token})
    assert draw_res.status_code == 200
    draw_body = draw_res.json()
    assert draw_body["status"] == "drawn"
    assert draw_body["can_join"] is False
    assert "assignments" not in draw_body

    # Joining after draw start is strictly blocked
    late = client.post(f"/api/rooms/{code}/join", json={"display_name": "Latecomer"})
    assert late.status_code == 409

    # Starting draw twice is rejected
    draw_again = client.post(f"/api/rooms/{code}/draw", headers={"X-Session-Token": host_token})
    assert draw_again.status_code == 409

    # 4. Private assignment endpoints enforce bijection, no self-match, and aggregate privacy
    all_names = ["Aman"] + names
    received_by_giver = {}
    for i, name in enumerate(all_names):
        tok = sessions[name]
        # Before reveal, status shows has_revealed=False
        pre = client.get(f"/api/rooms/{code}/me/assignment", headers={"X-Session-Token": tok}).json()
        assert pre["has_assignment"] is True
        assert pre["has_revealed"] is False
        assert pre["revealed_count"] == i

        # Reveal (and verify idempotency)
        rev = client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": tok}).json()
        assert rev["has_revealed"] is True
        recipient_name = rev["recipient"]["display_name"]
        assert recipient_name != name
        received_by_giver[name] = recipient_name
        assert rev["revealed_count"] == i + 1
        assert rev["total_participants"] == 6

        # Calling reveal again stays idempotent
        rev2 = client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": tok}).json()
        assert rev2["recipient"]["display_name"] == recipient_name
        assert rev2["revealed_count"] == i + 1

        # Reconnect-safe GET still returns the exact same recipient
        post = client.get(f"/api/rooms/{code}/me/assignment", headers={"X-Session-Token": tok}).json()
        assert post["recipient"]["display_name"] == recipient_name

        # Room summary reveals NO individual reveal flags
        snap = client.get(f"/api/rooms/{code}", headers={"X-Session-Token": host_token}).json()
        assert snap["revealed_count"] == i + 1
        for p in snap["participants"]:
            assert "has_revealed" not in p
            assert "revealed_at" not in p

    assert set(received_by_giver.keys()) == set(all_names)
    assert set(received_by_giver.values()) == set(all_names)

    # After everyone revealed, status transitions automatically to completed
    final_room = client.get(f"/api/rooms/{code}", headers={"X-Session-Token": host_token}).json()
    assert final_room["status"] == "completed"
    assert final_room["revealed_count"] == 6


def test_organizer_only_host_has_no_assignment(client: TestClient):
    res = client.post(
        "/api/rooms",
        json={
            "room_name": "Office Exchange",
            "host_name": "HR Organizer",
            "target_count": 4,
            "host_participates": False,
        },
    )
    assert res.status_code == 201
    code = res.json()["room"]["code"]
    host_token = res.json()["session"]["token"]
    assert res.json()["room"]["participant_count"] == 0

    t1 = client.post(f"/api/rooms/{code}/join", json={"display_name": "Alice"}).json()["session"]["token"]
    t2 = client.post(f"/api/rooms/{code}/join", json={"display_name": "Bob"}).json()["session"]["token"]

    assert client.post(f"/api/rooms/{code}/draw", headers={"X-Session-Token": host_token}).status_code == 200

    # Organizer cannot reveal a chit
    org_a = client.get(f"/api/rooms/{code}/me/assignment", headers={"X-Session-Token": host_token}).json()
    assert org_a["has_assignment"] is False
    assert client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": host_token}).status_code == 403

    # Alice <-> Bob
    assert client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": t1}).json()["recipient"]["display_name"] == "Bob"
    assert client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": t2}).json()["recipient"]["display_name"] == "Alice"


def test_websocket_realtime_join_and_aggregate_only_reveal(client: TestClient):
    created = client.post(
        "/api/rooms",
        json={"room_name": "WS Party", "host_name": "Host", "target_count": 4},
    ).json()
    code = created["room"]["code"]
    host_tok = created["session"]["token"]

    with client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json({"type": "auth", "token": host_tok})
        assert ws.receive_json()["type"] == "connected"

        j = client.post(f"/api/rooms/{code}/join", json={"display_name": "Zara"}).json()
        zara_tok = j["session"]["token"]
        msg = ws.receive_json()
        assert msg["type"] == "participant_joined"
        assert msg["participant"]["display_name"] == "Zara"
        assert msg["participant_count"] == 2
        assert "token" not in msg["participant"]

        # Trigger draw
        client.post(f"/api/rooms/{code}/draw", headers={"X-Session-Token": host_tok})
        draw_msg = ws.receive_json()
        assert draw_msg["type"] == "draw_countdown"
        assert "assignments" not in draw_msg

        # Zara reveals — broadcast MUST NOT contain any name or participant_id!
        client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": zara_tok})
        rev_msg = ws.receive_json()
        assert rev_msg["type"] == "reveal_progress"
        assert rev_msg["revealed_count"] == 1
        assert rev_msg["total_participants"] == 2
        assert "display_name" not in rev_msg
        assert "participant_id" not in rev_msg
        assert "recipient" not in rev_msg
        assert "Zara" not in str(rev_msg)
        assert "Host" not in str(rev_msg)


def test_websocket_rejects_invalid_token(client: TestClient):
    created = client.post(
        "/api/rooms",
        json={"room_name": "Locked Room", "host_name": "Host"},
    ).json()
    code = created["room"]["code"]
    with client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json({"type": "auth", "token": "bad-token-123"})
        with pytest.raises(Exception):
            ws.receive_json()


def test_never_picks_own_named_chit_across_many_draws(client: TestClient):
    import sqlite3

    # Verify DB CHECK constraint physically forbids self-match assignments
    created = client.post(
        "/api/rooms",
        json={"room_name": "Constraint Room", "host_name": "Aman", "target_count": 2},
    ).json()
    code = created["room"]["code"]
    host_id = created["session"]["participant_id"]
    db = client.app.state.db
    with db.transaction(immediate=True) as conn:
        room_id = conn.execute("SELECT id FROM rooms WHERE code = ?", (code,)).fetchone()["id"]
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO assignments (room_id, giver_id, receiver_id, created_at) VALUES (?, ?, ?, '2026-12-31T00:00:00Z')",
                (room_id, host_id, host_id),
            )

    # Run 60 full rooms of varying sizes (2..8) and verify nobody ever gets their own name
    for size in range(2, 9):
        for trial in range(10):
            res = client.post(
                "/api/rooms",
                json={"room_name": f"Room {size}-{trial}", "host_name": "Player0", "target_count": size},
            ).json()
            rcode = res["room"]["code"]
            host_tok = res["session"]["token"]
            toks = {"Player0": host_tok}
            for i in range(1, size):
                pname = f"Player{i}"
                j = client.post(f"/api/rooms/{rcode}/join", json={"display_name": pname}).json()
                toks[pname] = j["session"]["token"]
            assert client.post(f"/api/rooms/{rcode}/draw", headers={"X-Session-Token": host_tok}).status_code == 200
            receivers = set()
            for pname, tok in toks.items():
                rev = client.post(f"/api/rooms/{rcode}/me/reveal", headers={"X-Session-Token": tok}).json()
                rec_name = rev["recipient"]["display_name"]
                assert rec_name.casefold() != pname.casefold()
                receivers.add(rec_name)
            assert receivers == set(toks.keys())


def test_custom_chit_style_lifecycle_and_validation(client: TestClient):
    import base64

    # Reject invalid hex color or non-PNG doodle
    bad_hex = client.post(
        "/api/rooms",
        json={
            "room_name": "Style Room",
            "host_name": "Aman",
            "host_chit_style": {"bg_color": "javascript:alert(1)"},
        },
    )
    assert bad_hex.status_code == 422

    bad_doodle = client.post(
        "/api/rooms",
        json={
            "room_name": "Style Room",
            "host_name": "Aman",
            "host_chit_style": {"doodle_data": "data:image/svg+xml;base64," + base64.b64encode(b"<svg/>").decode()},
        },
    )
    assert bad_doodle.status_code == 422

    # Valid tiny 1x1 PNG doodle
    tiny_png = (
        "data:image/png;base64,"
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    )
    host_style = {
        "bg_color": "#131747",
        "bg_color_2": "#2B185A",
        "text_color": "#FFF2C2",
        "accent_color": "#FFD166",
        "seal_color": "#FF5DA2",
        "font_family": "script",
        "border_style": "glow",
        "pattern": "sparkles",
        "sticker": "🎆",
        "sticker_pos": "corners",
        "tagline": "Cheers to 2027!",
        "tilt": -3,
        "name_scale": 1.15,
        "doodle_data": tiny_png,
    }
    created = client.post(
        "/api/rooms",
        json={
            "room_name": "Chit Studio Party",
            "host_name": "Aman",
            "target_count": 2,
            "host_chit_style": host_style,
        },
    )
    assert created.status_code == 201, created.text
    code = created.json()["room"]["code"]
    host_tok = created.json()["session"]["token"]
    assert created.json()["room"]["me"]["chit_style"]["tagline"] == "Cheers to 2027!"

    mia_style = {
        "bg_color": "#FFE5F1",
        "bg_color_2": "#FFC2E2",
        "text_color": "#5B1037",
        "accent_color": "#E04B96",
        "seal_color": "#E04B96",
        "font_family": "handwriting",
        "border_style": "dashed",
        "pattern": "dots",
        "sticker": "💫",
        "sticker_pos": "beside",
        "tagline": "Best year yet!",
        "tilt": 4,
        "name_scale": 1.1,
        "doodle_data": None,
    }
    joined = client.post(f"/api/rooms/{code}/join", json={"display_name": "Mia", "chit_style": mia_style})
    assert joined.status_code == 201, joined.text
    mia_tok = joined.json()["session"]["token"]

    # Update Mia's chit in lobby
    updated_style = {**mia_style, "tagline": "Updated 2027 vibe!"}
    upd = client.patch(
        f"/api/rooms/{code}/me/chit",
        headers={"X-Session-Token": mia_tok},
        json={"chit_style": updated_style},
    )
    assert upd.status_code == 200
    assert upd.json()["chit_style"]["tagline"] == "Updated 2027 vibe!"

    # Start draw — chit customization is now locked (409)
    assert client.post(f"/api/rooms/{code}/draw", headers={"X-Session-Token": host_tok}).status_code == 200
    locked_upd = client.patch(
        f"/api/rooms/{code}/me/chit",
        headers={"X-Session-Token": mia_tok},
        json={"chit_style": mia_style},
    )
    assert locked_upd.status_code == 409

    # Each player receives their match's exact custom chit style!
    aman_rev = client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": host_tok}).json()
    assert aman_rev["recipient"]["display_name"] == "Mia"
    assert aman_rev["recipient"]["chit_style"]["tagline"] == "Updated 2027 vibe!"
    assert aman_rev["recipient"]["chit_style"]["font_family"] == "handwriting"

    mia_rev = client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": mia_tok}).json()
    assert mia_rev["recipient"]["display_name"] == "Aman"
    assert mia_rev["recipient"]["chit_style"]["doodle_data"] == tiny_png
    assert mia_rev["recipient"]["chit_style"]["border_style"] == "glow"


def test_exclusions_ready_reactions_and_grand_finale(client: TestClient):
    # Create 4-person room
    created = client.post(
        "/api/rooms",
        json={"room_name": "V2 Party", "host_name": "Aman", "target_count": 4},
    ).json()
    code = created["room"]["code"]
    host_tok = created["session"]["token"]
    aman_id = created["session"]["participant_id"]

    mia_res = client.post(f"/api/rooms/{code}/join", json={"display_name": "Mia"}).json()
    mia_tok, mia_id = mia_res["session"]["token"], mia_res["session"]["participant_id"]

    kabir_res = client.post(f"/api/rooms/{code}/join", json={"display_name": "Kabir"}).json()
    kabir_tok, kabir_id = kabir_res["session"]["token"], kabir_res["session"]["participant_id"]

    zoya_res = client.post(f"/api/rooms/{code}/join", json={"display_name": "Zoya"}).json()
    zoya_tok = zoya_res["session"]["token"]

    # Ready check toggles
    r = client.post(
        f"/api/rooms/{code}/me/ready",
        headers={"X-Session-Token": mia_tok},
        json={"is_ready": True},
    )
    assert r.status_code == 200
    assert r.json()["ready_count"] == 1
    assert client.get(f"/api/rooms/{code}", headers={"X-Session-Token": host_tok}).json()["ready_count"] == 1

    # Add exclusion rule: Aman <-> Mia never paired (bidirectional!)
    ex = client.post(
        f"/api/rooms/{code}/exclusions",
        headers={"X-Session-Token": host_tok},
        json={"participant_a": aman_id, "participant_b": mia_id},
    )
    assert ex.status_code == 200
    assert len(ex.json()["exclusions"]) == 1

    # Non-host cannot add/delete exclusions
    assert client.post(
        f"/api/rooms/{code}/exclusions",
        headers={"X-Session-Token": mia_tok},
        json={"participant_a": mia_id, "participant_b": kabir_id},
    ).status_code == 403

    # Finale cannot be read or triggered in lobby
    assert client.post(f"/api/rooms/{code}/finale", headers={"X-Session-Token": host_tok}).status_code == 409

    # Test impossible exclusion check via draw helper directly
    from backend.draw import generate_derangement
    with pytest.raises(ValueError):
        generate_derangement(["a", "b"], forbidden_pairs=[("a", "b")])

    # Start draw — verify exclusion honored & finale still locked until host unlocks
    assert client.post(f"/api/rooms/{code}/draw", headers={"X-Session-Token": host_tok}).status_code == 200
    aman_rec = client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": host_tok}).json()["recipient"]["display_name"]
    mia_rec = client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": mia_tok}).json()["recipient"]["display_name"]
    assert aman_rec not in ("Aman", "Mia")
    assert mia_rec not in ("Mia", "Aman")

    # Grand Finale strictly 403 before host explicitly unlocks it, AND 409 while chits remain unopened!
    assert client.get(f"/api/rooms/{code}/finale", headers={"X-Session-Token": host_tok}).status_code == 403
    assert client.post(f"/api/rooms/{code}/finale", headers={"X-Session-Token": mia_tok}).status_code == 403
    assert client.post(f"/api/rooms/{code}/finale", headers={"X-Session-Token": host_tok}).status_code == 409

    # Remaining participants open their chits before the host can end the round
    client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": kabir_tok})
    client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": zoya_tok})

    # Host unlocks Grand Finale
    fin = client.post(f"/api/rooms/{code}/finale", headers={"X-Session-Token": host_tok})
    assert fin.status_code == 200
    pairings = fin.json()["pairings"]
    assert len(pairings) == 4
    assert {p["giver"]["display_name"] for p in pairings} == {"Aman", "Mia", "Kabir", "Zoya"}
    assert {p["receiver"]["display_name"] for p in pairings} == {"Aman", "Mia", "Kabir", "Zoya"}
    # Now participants can fetch it too
    assert client.get(f"/api/rooms/{code}/finale", headers={"X-Session-Token": zoya_tok}).status_code == 200

    # Verify live reaction & firework WebSocket broadcast
    with client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json({"type": "auth", "token": host_tok})
        assert ws.receive_json()["type"] == "connected"
        ws.send_json({"type": "reaction", "emoji": "🥂"})
        rm = ws.receive_json()
        assert rm["type"] == "reaction" and rm["emoji"] == "🥂" and rm["sender_name"] == "Aman"
        ws.send_json({"type": "firework"})
        fm = ws.receive_json()
        assert fm["type"] == "firework" and fm["sender_name"] == "Aman"

    # Verify PWA manifest serves cleanly
    mf = client.get("/manifest.json")
    assert mf.status_code == 200
    assert mf.json()["short_name"] == "Let's Surprise"


def test_run_py_port_fallback_avoids_winerror_10048():
    import socket
    from run import _choose_port

    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    sock.listen(1)
    busy_port = sock.getsockname()[1]
    try:
        chosen = _choose_port("127.0.0.1", busy_port)
        assert chosen > busy_port
    finally:
        sock.close()


def test_avatar_styles_and_proxy_validation(client: TestClient):
    # Invalid style rejected strictly
    assert client.get("/api/avatar/not-a-style/Aman.svg").status_code == 400
    assert client.post(
        "/api/rooms",
        json={
            "room_name": "Bad Avatar",
            "host_name": "Aman",
            "host_chit_style": {"avatar_style": "evil-style"},
        },
    ).status_code == 422

    # Valid avatar style & seed persist cleanly
    created = client.post(
        "/api/rooms",
        json={
            "room_name": "Avatar Party",
            "host_name": "Aman",
            "host_chit_style": {"avatar_style": "jonna-kids", "avatar_seed": "aman-2027!@#"},
        },
    )
    assert created.status_code == 201, created.text
    st = created.json()["room"]["me"]["chit_style"]
    assert st["avatar_style"] == "jonna-kids"
    assert st["avatar_seed"] == "aman-2027"

    # SVG proxy returns valid SVG (either cached DiceBear or safe fallback)
    res = client.get("/api/avatar/jonna-kids/aman-2027.svg")
    assert res.status_code == 200
    assert "image/svg+xml" in res.headers["content-type"]
    assert res.text.lstrip().startswith("<svg")
    assert "<script" not in res.text.lower()

    # Safety regex must allow DiceBear data-component="..." yet block real event handlers
    from backend.main import _UNSAFE_SVG_RE
    assert not _UNSAFE_SVG_RE.search('<svg data-component="head"><path d="M0 0"/></svg>')
    assert _UNSAFE_SVG_RE.search('<svg onload="alert(1)"></svg>')
    assert _UNSAFE_SVG_RE.search('<svg><script>alert(1)</script></svg>')


def test_v3_recovery_pin_guess_game_speech_and_rematch(client: TestClient):
    created = client.post(
        "/api/rooms",
        json={
            "room_name": "V3 Party",
            "host_name": "Aman",
            "target_count": 3,
            "host_chit_style": {"avatar_style": "3d-arjun"},
        },
    ).json()
    code = created["room"]["code"]
    host_tok = created["session"]["token"]
    aman_pin = created["session"]["recovery_pin"]
    assert aman_pin and len(aman_pin) == 4 and aman_pin.isdigit()

    mia = client.post(
        f"/api/rooms/{code}/join",
        json={"display_name": "Mia", "chit_style": {"avatar_style": "3d-mia"}},
    ).json()
    mia_tok, mia_id, mia_pin = mia["session"]["token"], mia["session"]["participant_id"], mia["session"]["recovery_pin"]
    kabir = client.post(
        f"/api/rooms/{code}/join",
        json={"display_name": "Kabir", "chit_style": {"avatar_style": "3d-kabir"}},
    ).json()
    kabir_tok, kabir_id = kabir["session"]["token"], kabir["session"]["participant_id"]

    # Wrong recovery PIN rejected cleanly
    assert client.post(
        f"/api/rooms/{code}/recover",
        json={"display_name": "Mia", "recovery_pin": "0000" if mia_pin != "0000" else "9999"},
    ).status_code == 401

    # Valid recovery PIN issues a fresh working token
    rec = client.post(
        f"/api/rooms/{code}/recover",
        json={"display_name": "Mia", "recovery_pin": mia_pin},
    )
    assert rec.status_code == 200
    mia_tok = rec.json()["session"]["token"]

    # Verify WS speech bubble allowlist broadcast
    with client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json({"type": "auth", "token": host_tok})
        assert ws.receive_json()["type"] == "connected"
        ws.send_json({"type": "say", "text": "Happy 2027! 🥂"})
        sp = ws.receive_json()
        assert sp["type"] == "speech" and sp["sender_name"] == "Aman" and sp["text"] == "Happy 2027! 🥂"

    # Start draw, reveal all 3, and lock in guesses
    assert client.post(f"/api/rooms/{code}/draw", headers={"X-Session-Token": host_tok}).status_code == 200
    client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": host_tok})
    client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": mia_tok})
    client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": kabir_tok})

    # Cannot guess self
    aman_id = created["session"]["participant_id"]
    assert client.post(
        f"/api/rooms/{code}/me/guess",
        headers={"X-Session-Token": host_tok},
        json={"guessed_participant_id": aman_id},
    ).status_code == 400

    # Valid guesses increment aggregate count only
    g1 = client.post(
        f"/api/rooms/{code}/me/guess",
        headers={"X-Session-Token": host_tok},
        json={"guessed_participant_id": mia_id},
    ).json()
    assert g1["guesses_count"] == 1
    client.post(
        f"/api/rooms/{code}/me/guess",
        headers={"X-Session-Token": mia_tok},
        json={"guessed_participant_id": kabir_id},
    )

    # Grand Finale includes avatar_style + guesses + winners
    fin = client.post(f"/api/rooms/{code}/finale", headers={"X-Session-Token": host_tok}).json()
    assert len(fin["pairings"]) == 3
    assert fin["pairings"][0]["giver"]["avatar_style"] in {"3d-arjun", "3d-mia", "3d-kabir"}
    assert len(fin["guesses"]) == 3
    # Guesses are locked after Grand Finale
    assert client.post(
        f"/api/rooms/{code}/me/guess",
        headers={"X-Session-Token": kabir_tok},
        json={"guessed_participant_id": aman_id},
    ).status_code == 409

    # Non-host cannot trigger Round 2 rematch
    assert client.post(f"/api/rooms/{code}/rematch", headers={"X-Session-Token": mia_tok}).status_code == 403

    # Host triggers Round 2 rematch — same crew returns to lobby!
    rm = client.post(f"/api/rooms/{code}/rematch", headers={"X-Session-Token": host_tok})
    assert rm.status_code == 200
    body = rm.json()
    assert body["status"] == "lobby"
    assert body["round_number"] == 2
    assert body["participant_count"] == 3
    assert body["guesses_count"] == 0
    assert body["finale_revealed"] is False


def test_secret_notes_privacy_and_finale_wall(client: TestClient) -> None:
    created = client.post(
        "/api/rooms",
        json={"room_name": "Notes Crew", "host_name": "Aman", "target_count": 3, "host_participates": True},
    ).json()
    code = created["room"]["code"]
    toks = {"Aman": created["session"]["token"]}
    for name in ("Mia", "Kabir"):
        j = client.post(f"/api/rooms/{code}/join", json={"display_name": name}).json()
        toks[name] = j["session"]["token"]

    # Draw
    assert client.post(f"/api/rooms/{code}/draw", headers={"X-Session-Token": toks["Aman"]}).status_code == 200

    # Before revealing own chit, GET /me/assignment must NOT leak recipient details!
    pre_assign = client.get(f"/api/rooms/{code}/me/assignment", headers={"X-Session-Token": toks["Aman"]}).json()
    assert pre_assign["has_revealed"] is False
    assert pre_assign["recipient"] is None

    # Cannot send a secret note before opening own chit
    assert client.post(
        f"/api/rooms/{code}/me/note",
        headers={"X-Session-Token": toks["Aman"]},
        json={"message": "Too early!"},
    ).status_code == 409

    # Reveal all 3 chits & map who got whom
    assigned_to: dict[str, str] = {}
    for name, tok in toks.items():
        rev = client.post(f"/api/rooms/{code}/me/reveal", headers={"X-Session-Token": tok}).json()
        assigned_to[name] = rev["recipient"]["display_name"]

    # Validation: blank and >280 chars rejected
    assert client.post(
        f"/api/rooms/{code}/me/note",
        headers={"X-Session-Token": toks["Aman"]},
        json={"message": "   \n  "},
    ).status_code == 422
    assert client.post(
        f"/api/rooms/{code}/me/note",
        headers={"X-Session-Token": toks["Aman"]},
        json={"message": "x" * 281},
    ).status_code == 422

    # Aman writes a note and then updates it; Mia writes a note too
    r1 = client.post(
        f"/api/rooms/{code}/me/note",
        headers={"X-Session-Token": toks["Aman"]},
        json={"message": "First draft"},
    )
    assert r1.status_code == 200 and r1.json()["notes_count"] == 1
    r2 = client.post(
        f"/api/rooms/{code}/me/note",
        headers={"X-Session-Token": toks["Aman"]},
        json={"message": "Happy 2027! Big laughs ahead."},
    )
    assert r2.status_code == 200 and r2.json()["notes_count"] == 1
    assert client.post(
        f"/api/rooms/{code}/me/note",
        headers={"X-Session-Token": toks["Mia"]},
        json={"message": "You always bring the best energy!"},
    ).status_code == 200

    # Privacy BEFORE Grand Finale: Aman's recipient sees NO text, NO sender, AND NO per-user has_received_note flag!
    aman_rec = assigned_to["Aman"]
    rec_assign = client.get(
        f"/api/rooms/{code}/me/assignment",
        headers={"X-Session-Token": toks[aman_rec]},
    ).json()
    assert rec_assign["notes_count"] == 2
    assert rec_assign["has_received_note"] is False
    assert rec_assign["received_note"] is None
    assert rec_assign["received_note_from_name"] is None
    assert rec_assign["received_note_shared"] is False

    # Cannot share before Grand Finale
    assert client.post(
        f"/api/rooms/{code}/me/note/share",
        headers={"X-Session-Token": toks[aman_rec]},
        json={"shared": True},
    ).status_code == 403

    # Unlock Grand Finale
    fin = client.post(f"/api/rooms/{code}/finale", headers={"X-Session-Token": toks["Aman"]}).json()
    assert fin["notes_count"] == 2
    assert fin["shared_notes_count"] == 0
    # Unshared notes must NOT expose message text on the shared wall yet!
    assert all(n["message"] is None for n in fin["notes"])

    # Sending/editing notes is locked after Grand Finale
    assert client.post(
        f"/api/rooms/{code}/me/note",
        headers={"X-Session-Token": toks["Kabir"]},
        json={"message": "Late note"},
    ).status_code == 409

    # Recipient privately sees their received note + sender after Grand Finale
    rec_after = client.get(
        f"/api/rooms/{code}/me/assignment",
        headers={"X-Session-Token": toks[aman_rec]},
    ).json()
    assert rec_after["received_note"] == "Happy 2027! Big laughs ahead."
    assert rec_after["received_note_from_name"] == "Aman"
    assert rec_after["received_note_shared"] is False

    # Recipient taps "Show my message to everyone"
    sh = client.post(
        f"/api/rooms/{code}/me/note/share",
        headers={"X-Session-Token": toks[aman_rec]},
        json={"shared": True},
    )
    assert sh.status_code == 200
    fin_after = sh.json()["finale"]
    assert fin_after["shared_notes_count"] == 1
    shown = [n for n in fin_after["notes"] if n["shared"]]
    assert len(shown) == 1
    assert shown[0]["receiver_name"] == aman_rec
    assert shown[0]["giver_name"] == "Aman"
    assert shown[0]["message"] == "Happy 2027! Big laughs ahead."
    hidden = [n for n in fin_after["notes"] if not n["shared"]]
    assert all(n["message"] is None for n in hidden)

    # Unsharing hides it again
    unsh = client.post(
        f"/api/rooms/{code}/me/note/share",
        headers={"X-Session-Token": toks[aman_rec]},
        json={"shared": False},
    ).json()
    assert unsh["shared"] is False
    assert unsh["finale"]["shared_notes_count"] == 0
    assert all(n["message"] is None for n in unsh["finale"]["notes"])

    # Round 2 rematch wipes all notes cleanly
    rm = client.post(f"/api/rooms/{code}/rematch", headers={"X-Session-Token": toks["Aman"]}).json()
    assert rm["notes_count"] == 0
    assert rm["shared_notes_count"] == 0


def test_room_chat_and_sfx_assets(client: TestClient) -> None:
    created = client.post(
        "/api/rooms",
        json={"room_name": "Chat Rooftop", "host_name": "Aman", "target_count": 3, "host_participates": True},
    ).json()
    code = created["room"]["code"]
    host_tok = created["session"]["token"]
    mia = client.post(f"/api/rooms/{code}/join", json={"display_name": "Mia"}).json()
    mia_tok = mia["session"]["token"]

    # Unauthorized chat reads/writes rejected
    assert client.get(f"/api/rooms/{code}/chat").status_code == 401
    assert client.post(f"/api/rooms/{code}/chat", json={"message": "hi"}).status_code == 401

    # Blank & oversized rejected
    assert client.post(f"/api/rooms/{code}/chat", headers={"X-Session-Token": host_tok}, json={"message": "   "}).status_code == 422
    assert client.post(f"/api/rooms/{code}/chat", headers={"X-Session-Token": host_tok}, json={"message": "a" * 241}).status_code == 422

    # Post messages & verify incremental after_id fetch
    m1 = client.post(
        f"/api/rooms/{code}/chat",
        headers={"X-Session-Token": host_tok},
        json={"message": "Happy early 2027 everyone!"},
    )
    assert m1.status_code == 201 and m1.json()["chat_count"] == 1
    m1_id = m1.json()["chat"]["id"]

    m2 = client.post(
        f"/api/rooms/{code}/chat",
        headers={"X-Session-Token": mia_tok},
        json={"message": "Just joined with my custom chit!"},
    )
    assert m2.status_code == 201 and m2.json()["chat_count"] == 2

    all_msgs = client.get(f"/api/rooms/{code}/chat", headers={"X-Session-Token": host_tok}).json()
    assert len(all_msgs["messages"]) == 2
    assert all_msgs["messages"][0]["display_name"] == "Aman"
    assert all_msgs["messages"][1]["display_name"] == "Mia"

    inc = client.get(f"/api/rooms/{code}/chat?after_id={m1_id}", headers={"X-Session-Token": host_tok}).json()
    assert len(inc["messages"]) == 1 and inc["messages"][0]["display_name"] == "Mia"

    room_view = client.get(f"/api/rooms/{code}", headers={"X-Session-Token": host_tok}).json()
    assert room_view["chat_count"] == 2

    # Every bundled reaction/chat/speech MP3 asset is served cleanly
    for fname in (
        "confetti.mp3",
        "fire.mp3",
        "cheers.mp3",
        "sparkle.mp3",
        "laugh.mp3",
        "firework.mp3",
        "chat.mp3",
        "speech-ready.mp3",
        "speech-hurry.mp3",
        "speech-peek.mp3",
        "speech-happy2027.mp3",
        "speech-lovechit.mp3",
    ):
        resp = client.get(f"/assets/sfx/{fname}")
        assert resp.status_code == 200 and len(resp.content) > 5000, fname
