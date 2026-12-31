/* Let's Surprise — Cinematic 3D Rooftop Circle Scene (Exact Dynamic Headcount!) */
(() => {
  const MAX_RENDERED_SEATS = 16;

  // Cohesive 3D Pixar character cast (transparent alpha WebPs)
  const CHARACTER_FILES = {
    "3d-arjun": { src: "/assets/char-arjun.webp", naturalFace: "front" },
    "3d-mia": { src: "/assets/char-mia.webp", naturalFace: "right" },
    "3d-kabir": { src: "/assets/char-kabir.webp", naturalFace: "left" },
    "3d-zoya": { src: "/assets/char-zoya.webp", naturalFace: "left" },
    "3d-tara": { src: "/assets/char-tara.webp", naturalFace: "right" },
    "3d-mia-teal": { src: "/assets/char-mia-teal.webp", naturalFace: "right" },
    "3d-tara-emerald": { src: "/assets/char-tara-emerald.webp", naturalFace: "right" },
    "3d-tara-plum": { src: "/assets/char-tara-plum.webp", naturalFace: "right" },
  };
  const FALLBACK_CAST = Object.keys(CHARACTER_FILES);

  const BOWL_CENTER_X = 50.0;
  const BOWL_BOTTOM_Y = 85.8; // Bottom of the wooden bowl rests cleanly inside the golden rug center

  function safeHex(val, fallback) {
    return /^#[0-9a-fA-F]{6}$/.test(String(val || "")) ? String(val) : fallback;
  }

  function hashStr(str) {
    let h = 2166136261;
    const s = String(str || "");
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function safeChitStyle(raw) {
    const norm = window.NewYearChitStudio?.normalizeStyle;
    if (norm) return norm(raw);
    return {
      bg_color: safeHex(raw?.bg_color, "#FFF8EA"),
      bg_color_2: raw?.bg_color_2 ? safeHex(raw.bg_color_2, "") : "",
      accent_color: safeHex(raw?.accent_color, "#FFD166"),
      seal_color: safeHex(raw?.seal_color, "#E11D48"),
      avatar_style: "3d-arjun",
      avatar_seed: "",
    };
  }

  function resolveCharacter(p, idx) {
    const st = safeChitStyle(p.chit_style);
    const chosen = CHARACTER_FILES[st.avatar_style];
    if (chosen) return { ...chosen, flipped: st.avatar_seed === "flip" };
    // Map legacy styles or unset avatars gracefully onto distinct 3D cast members
    const slug = FALLBACK_CAST[(idx + (hashStr(p.id || p.display_name) % FALLBACK_CAST.length)) % FALLBACK_CAST.length];
    return { ...CHARACTER_FILES[slug], flipped: false };
  }

  /* ---------------- Dynamic Rug Perspective Seating (footY% bottom-anchored!) ---------------- */
  function computeSeats(count) {
    if (count <= 0) return [];
    const presets = {
      1: [{ x: 50.0, footY: 76.5, hPct: 38, z: 3, look: "front" }],
      2: [
        { x: 36.0, footY: 80.5, hPct: 35, z: 3, look: "right", labelAbove: true },
        { x: 64.0, footY: 80.5, hPct: 35, z: 3, look: "left", labelAbove: true },
      ],
      3: [
        { x: 50.0, footY: 77.5, hPct: 34, z: 2, look: "front", labelAbove: true },
        { x: 30.0, footY: 84.5, hPct: 36, z: 3, look: "right", labelAbove: true },
        { x: 70.0, footY: 84.5, hPct: 36, z: 3, look: "left", labelAbove: true },
      ],
      4: [
        { x: 39.0, footY: 77.5, hPct: 33, z: 2, look: "right", labelAbove: true },
        { x: 61.0, footY: 77.5, hPct: 33, z: 2, look: "left", labelAbove: true },
        { x: 25.0, footY: 86.5, hPct: 35, z: 4, look: "right", labelAbove: true },
        { x: 75.0, footY: 86.5, hPct: 35, z: 4, look: "left", labelAbove: true },
      ],
      5: [
        { x: 50.0, footY: 76.0, hPct: 32, z: 2, look: "front", labelAbove: true },
        { x: 34.0, footY: 78.5, hPct: 33, z: 2, look: "right", labelAbove: true },
        { x: 66.0, footY: 78.5, hPct: 33, z: 2, look: "left", labelAbove: true },
        { x: 24.5, footY: 91.5, hPct: 36, z: 5, look: "right", labelAbove: true },
        { x: 75.5, footY: 91.5, hPct: 36, z: 5, look: "left", labelAbove: true },
      ],
      6: [
        { x: 39.5, footY: 76.0, hPct: 31, z: 2, look: "right", labelAbove: true },
        { x: 60.5, footY: 76.0, hPct: 31, z: 2, look: "left", labelAbove: true },
        { x: 26.0, footY: 82.0, hPct: 33, z: 3, look: "right", labelAbove: true },
        { x: 74.0, footY: 82.0, hPct: 33, z: 3, look: "left", labelAbove: true },
        { x: 33.5, footY: 95.0, hPct: 35, z: 6, look: "right", labelAbove: true },
        { x: 66.5, footY: 95.0, hPct: 35, z: 6, look: "left", labelAbove: true },
      ],
      7: [
        { x: 50.0, footY: 75.2, hPct: 30, z: 2, look: "front", labelAbove: true },
        { x: 35.5, footY: 77.5, hPct: 31, z: 2, look: "right", labelAbove: true },
        { x: 64.5, footY: 77.5, hPct: 31, z: 2, look: "left", labelAbove: true },
        { x: 23.0, footY: 84.5, hPct: 33, z: 3, look: "right", labelAbove: true },
        { x: 77.0, footY: 84.5, hPct: 33, z: 3, look: "left", labelAbove: true },
        { x: 34.5, footY: 96.0, hPct: 34, z: 6, look: "right", labelAbove: true },
        { x: 65.5, footY: 96.0, hPct: 34, z: 6, look: "left", labelAbove: true },
      ],
      8: [
        { x: 50.0, footY: 74.0, hPct: 29, z: 2, look: "front" },
        { x: 35.5, footY: 76.8, hPct: 30, z: 2, look: "right" },
        { x: 64.5, footY: 76.8, hPct: 30, z: 2, look: "left" },
        { x: 22.0, footY: 84.5, hPct: 32, z: 3, look: "right" },
        { x: 78.0, footY: 84.5, hPct: 32, z: 3, look: "left" },
        { x: 29.5, footY: 96.0, hPct: 32, z: 6, look: "right" },
        { x: 70.5, footY: 96.0, hPct: 32, z: 6, look: "left" },
        { x: 50.0, footY: 99.0, hPct: 26, z: 7, look: "front", labelBelow: true },
      ],
    };
    if (presets[count]) return presets[count];

    const n = Math.min(count, MAX_RENDERED_SEATS);
    const hPct = Math.max(22, 30 - (n - 8) * 0.9);
    const seats = [];
    for (let i = 0; i < n; i += 1) {
      const ang = -Math.PI / 2 + (Math.PI * 2 * i) / n;
      const x = 50 + 28.5 * Math.cos(ang);
      const footY = 85.2 + 11.2 * Math.sin(ang);
      const look = x < 46 ? "right" : x > 54 ? "left" : "front";
      const z = footY <= 83.0 ? 2 : 6;
      seats.push({ x, footY, hPct, z, look, labelAbove: true });
    }
    return seats;
  }

  /* ---------------- Build Cinematic Rooftop Stage ---------------- */
  function createRooftopScene(stageEl) {
    const bgImg = document.createElement("img");
    bgImg.src = "/assets/rooftop-2027-bg.webp";
    bgImg.alt = "New Year 2027 rooftop terrace with glowing purple and gold rug";
    bgImg.className = "rt-bg-img";
    bgImg.draggable = false;

    const skyFwCanvas = document.createElement("canvas");
    skyFwCanvas.className = "rt-sky-fireworks";
    skyFwCanvas.setAttribute("aria-hidden", "true");
    const skyFireworks = window.NewYearFX?.RooftopFireworksEngine
      ? new window.NewYearFX.RooftopFireworksEngine(skyFwCanvas)
      : null;

    const motesLayer = document.createElement("div");
    motesLayer.className = "rt-motes-layer";
    motesLayer.setAttribute("aria-hidden", "true");
    // Pure CSS twinkling golden lantern embers drifting over the night terrace
    for (let i = 0; i < 18; i += 1) {
      const mote = document.createElement("span");
      mote.className = "rt-mote";
      mote.style.left = `${8 + ((i * 53) % 84)}%`;
      mote.style.top = `${10 + ((i * 37) % 68)}%`;
      mote.style.animationDelay = `${((i * 0.45) % 4.5).toFixed(2)}s`;
      mote.style.animationDuration = `${(3.2 + (i % 4) * 0.85).toFixed(2)}s`;
      motesLayer.appendChild(mote);
    }

    const bowlFloorGlow = document.createElement("div");
    bowlFloorGlow.className = "rt-bowl-glow";
    bowlFloorGlow.setAttribute("aria-hidden", "true");

    const backLayer = document.createElement("div");
    backLayer.className = "rt-people-layer rt-people-back";

    const bowlWrap = document.createElement("div");
    bowlWrap.className = "rt-bowl-wrap";
    bowlWrap.style.left = `${BOWL_CENTER_X}%`;
    bowlWrap.style.top = `${BOWL_BOTTOM_Y}%`;
    bowlWrap.setAttribute("aria-hidden", "true");

    const bowlShadow = document.createElement("div");
    bowlShadow.className = "rt-bowl-shadow";

    const bowlBackImg = document.createElement("img");
    bowlBackImg.src = "/assets/ny27-bowl-back.webp";
    bowlBackImg.alt = "";
    bowlBackImg.className = "rt-bowl-img rt-bowl-back";
    bowlBackImg.draggable = false;

    const bowlChits = document.createElement("div");
    bowlChits.className = "rt-bowl-chits";

    const bowlFrontImg = document.createElement("img");
    bowlFrontImg.src = "/assets/ny27-bowl-front.webp";
    bowlFrontImg.alt = "";
    bowlFrontImg.className = "rt-bowl-img rt-bowl-front";
    bowlFrontImg.draggable = false;

    const bowlInnerAura = document.createElement("div");
    bowlInnerAura.className = "rt-bowl-inner-aura";

    bowlWrap.append(bowlShadow, bowlBackImg, bowlChits, bowlInnerAura, bowlFrontImg);

    const frontLayer = document.createElement("div");
    frontLayer.className = "rt-people-layer rt-people-front";

    const emptyMsg = document.createElement("div");
    emptyMsg.className = "rt-empty-msg hidden";
    emptyMsg.textContent = "Your circle gathers here — share your invite link!";

    const speechLayer = document.createElement("div");
    speechLayer.className = "rt-speech-layer";
    speechLayer.setAttribute("aria-hidden", "true");

    const latestPositions = new Map();

    stageEl.prepend(bgImg, skyFwCanvas, motesLayer, bowlFloorGlow, backLayer, bowlWrap, frontLayer, speechLayer, emptyMsg);

    function renderBowlChits(list) {
      bowlChits.replaceChildren();
      const shown = list.slice(0, MAX_RENDERED_SEATS);
      const count = shown.length;
      shown.forEach((p, i) => {
        const st = safeChitStyle(p.chit_style);
        const chip = document.createElement("i");
        chip.className = "rt-folded-chit";
        const spread = count <= 1 ? 0 : Math.min(60, (count - 1) * 14);
        const xPct = 50 + (count <= 1 ? 0 : -spread / 2 + (spread * i) / Math.max(count - 1, 1));
        const yPct = 36 - (i % 3) * 6;
        const rot = (hashStr(p.id || p.display_name) % 34) - 17;
        chip.style.left = `${xPct.toFixed(1)}%`;
        chip.style.top = `${yPct.toFixed(1)}%`;
        chip.style.transform = `translate(-50%, -50%) rotate(${rot}deg)`;
        chip.style.background = st.bg_color_2
          ? `linear-gradient(145deg, ${st.bg_color}, ${st.bg_color_2})`
          : st.bg_color;
        chip.style.borderColor = st.accent_color || "#FFD166";
        bowlChits.appendChild(chip);
      });
    }

    function createPersonNode(p, idx, seat, isMe, onSelect) {
      const charInfo = resolveCharacter(p, idx);
      // Naturally mirror character if needed so everyone faces warmly inward toward the bowl
      let shouldFlip = charInfo.flipped;
      if (charInfo.naturalFace !== "front" && seat.look !== "front" && charInfo.naturalFace !== seat.look) {
        shouldFlip = !shouldFlip;
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `rt-person ${p.is_ready ? "is-ready" : ""} ${isMe ? "is-me" : ""}`;
      btn.style.left = `${seat.x.toFixed(2)}%`;
      btn.style.top = `${seat.footY.toFixed(2)}%`;
      btn.style.height = `${seat.hPct}%`;
      btn.style.zIndex = String(seat.z);
      btn.setAttribute("aria-label", `${p.display_name}${p.is_host ? " (Host)" : ""}${p.is_ready ? " — Ready" : ""} — tap to preview`);

      const shadow = document.createElement("span");
      shadow.className = "rt-person-shadow";
      shadow.setAttribute("aria-hidden", "true");

      const inner = document.createElement("span");
      inner.className = "rt-person-bob";
      inner.style.animationDelay = `${((idx * 0.45) % 2.5).toFixed(2)}s`;

      const img = document.createElement("img");
      img.src = charInfo.src;
      img.alt = "";
      img.className = "rt-person-img";
      img.draggable = false;
      if (shouldFlip) img.style.transform = "scaleX(-1)";

      inner.appendChild(img);

      if (p.is_host) {
        const crown = document.createElement("span");
        crown.className = "rt-host-crown";
        crown.textContent = "👑";
        crown.setAttribute("aria-hidden", "true");
        inner.appendChild(crown);
      }

      btn.append(shadow, inner);
      btn.addEventListener("click", () => onSelect?.(p));
      return btn;
    }

    function render(participants, me, onSelectParticipant) {
      const list = Array.isArray(participants) ? participants : [];
      const shown = list.slice(0, MAX_RENDERED_SEATS);
      const seats = computeSeats(shown.length);

      backLayer.replaceChildren();
      frontLayer.replaceChildren();
      renderBowlChits(list);
      emptyMsg.classList.toggle("hidden", list.length > 0);

      const paired = shown.map((p, idx) => ({ p, idx, seat: seats[idx] }));
      paired.sort((a, b) => a.seat.footY - b.seat.footY);

      paired.forEach(({ p, idx, seat }) => {
        const isMe = Boolean(me?.participant_id && p.id === me.participant_id);
        const node = createPersonNode(p, idx, seat, isMe, onSelectParticipant);
        if (seat.footY <= 84.8) backLayer.appendChild(node);
        else frontLayer.appendChild(node);
      });

      // Dynamic bowl warmth escalates as more friends mark Ready!
      const readyCount = list.filter((p) => p.is_ready).length;
      const ratio = list.length > 0 ? readyCount / list.length : 0;
      bowlFloorGlow.style.opacity = String((0.68 + ratio * 0.32).toFixed(2));
      bowlFloorGlow.style.transform = `translate(-50%, -50%) scale(${(0.95 + ratio * 0.22).toFixed(2)})`;

      latestPositions.clear();

      // Return exact screen coordinates for clickable name pills neatly above (or below center-front)
      return paired.map(({ p, seat }) => {
        latestPositions.set(p.id, { x: seat.x, topY: Math.max(12, seat.footY - seat.hPct - 4) });
        if (seat.labelBelow) {
          return { participant: p, xPct: seat.x, yPct: 95.2 };
        }
        const topHeadY = seat.footY - seat.hPct - (p.is_host ? 6.5 : 3.0);
        return {
          participant: p,
          xPct: seat.x,
          yPct: Math.max(12, Math.min(93, topHeadY)),
        };
      });
    }

    function showSpeechBubble(participantId, text) {
      const pos = latestPositions.get(participantId) || { x: 50, topY: 38 };
      const bubble = document.createElement("div");
      bubble.className = "rt-speech-bubble";
      bubble.style.left = `${Math.max(14, Math.min(86, pos.x)).toFixed(1)}%`;
      bubble.style.top = `${Math.max(12, pos.topY - 7).toFixed(1)}%`;
      bubble.textContent = text;
      speechLayer.appendChild(bubble);
      setTimeout(() => bubble.remove(), 4200);
    }

    function launchFireworks(count = 2) {
      skyFireworks?.launch(count);
    }

    return { render, showSpeechBubble, launchFireworks };
  }

  window.NewYearRooftopScene = { createRooftopScene, MAX_RENDERED_SEATS };
})();
