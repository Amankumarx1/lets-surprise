# Let's Surprise

Private multiplayer Happy New Year 2027 chit-exchange platform for friends, families, classmates, and teams.

## Features

- **Let's Surprise 2027 Visual Experience**: Rich velvet-crimson & metallic gold New Year 2027 hero with twinkling gold stars, luminous orbit ring, 3D gold `2027` gift centerpiece, and quick **Create** / **Join** buttons.
- **Cinematic 3D Rooftop Circle**: Empty 3D New Year's Eve 2027 rooftop terrace (`rooftop-2027-bg.webp`) with live sky fireworks, golden lantern embers, snowflake-free mahogany bowl, **exact dynamic headcount**, **8 selectable 3D characters** (`Flip pose`), **1-tap character speech bubbles**, emoji reactions, **"I'm Ready!"** glow escalation, clickable seat popovers, and a live Midnight 2027 countdown pill.
- **Chit Customization Studio 2.0**: Every participant picks a 3D character and designs their own named chit with paper colors/gradients, ink & wax-seal colors, gold-foil shimmer toggle, 6 fonts, patterns, borders, tagline, tilt/size sliders, drag-and-drop emoji stickers (up to 6), custom reveal effects (`confetti`, `gold_rain`, `fireworks`, `hearts`, `neon`), **`Surprise me`**, fold/unfold preview, freehand touch/mouse **Doodle** pad, and spoiler-free **`Save PNG`** keepsake export.
- **Bowl Pick, Gold-Foil Scratch-Off, Guess Game & Finale 2.0**: Pull a folded chit from the bowl (with anonymous golden ripples for everyone else), scratch off metallic gold foil, lock in a secret **"Guess Who Picked You?"** guess, unlock the optional host-only **Grand Finale 2.0** SVG ring featuring **3D portrait nodes & sharpest-guesser crowns**, download a **Finale PNG** keepsake, or tap **`Play Round 2`** to re-draw with the exact same crew!
- **Private Rooms, Recovery PINs & Sharing**: Unique `NY27-XXXX` room codes, 4-digit hashed **Recovery PINs** for switching phones/tabs, QR SVG codes, downloadable **9:16 Story Invite PNG**, optional ambient New Year chime music (`♫ Music`), hidden native scrollbars, PWA `manifest.json`, and optional host **"Don't pair A & B"** exclusion rules.
- **Privacy & Zero Self-Matches**: Unique case-insensitive names, CSPRNG derangement (`secrets.SystemRandom()`) with backtracking fallback for exclusions, DB `CHECK (giver_id != receiver_id)` constraint, normalized-name validation guards, hashed room-scoped tokens & salted recovery PINs, rate-limited first-message WebSocket auth, and strictly numeric aggregate progress until the host unlocks the finale.

## Deploy Online (Vercel / Docker / Render)

- **Vercel:** Import this GitHub repo in the Vercel Dashboard. [vercel.json](vercel.json) and [api/index.py](api/index.py) deploy the FastAPI app automatically (using `/tmp/lets-surprise-data` for writes and automatic 3.5s HTTP polling fallback when serverless WebSockets close).
  > **Important:** Because Vercel Serverless uses an ephemeral `/tmp` filesystem and multiple stateless instances, SQLite rooms won't persist across cold starts or multi-instance scaling. For durable multiplayer rooms and native always-on WebSockets, use **Docker / Render** below or connect a persistent Postgres database via [supabase/schema.sql](supabase/schema.sql).
- **Docker / Render:** Ready-to-deploy [Dockerfile](Dockerfile) and [render.yaml](render.yaml) are included so you can publish a live HTTPS link with persistent WebSockets and rooms.

## Quick Start

```powershell
.\.venv\Scripts\python.exe run.py
```

Open **http://127.0.0.1:8000** in your browser. If port `8000` is already occupied by another process, `run.py` automatically picks the next free port (`8001`–`8020`) and prints the exact URL to open. To test multiplayer locally, open a second incognito window (or another device on your LAN) and visit the copied `/room/NY27-XXXX` invite URL.

## Running Tests

```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

## Configuration (Optional)

- `NEW_YEAR_CHIT_HOST` (default `127.0.0.1`; set `0.0.0.0` for LAN access)
- `NEW_YEAR_CHIT_PORT` (default `8000`)
- `NEW_YEAR_CHIT_DB_PATH` (default `data/new_year_chit.db`)
- `NEW_YEAR_CHIT_PUBLIC_URL` (optional public base URL used inside generated QR invite links)
