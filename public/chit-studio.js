/* Let's Surprise — Chit Studio 2.0 (Drag Stickers, Reveal Effects, Foil Shimmer, PNG Export) */
(() => {
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;
  const FONT_MAP = {
    serif: '"Fraunces", Georgia, serif',
    script: '"Lobster Two", Georgia, serif',
    sans: '"Inter", system-ui, sans-serif',
    handwriting: '"Caveat", "Brush Script MT", cursive',
    playful: '"Fredoka", "Inter", system-ui, sans-serif',
    mono: '"Space Mono", ui-monospace, monospace',
  };

  const DEFAULT_STYLE = {
    bg_color: "#FFF8EA",
    bg_color_2: null,
    text_color: "#2C1015",
    accent_color: "#D99622",
    seal_color: "#F5B63B",
    font_family: "serif",
    border_style: "double",
    pattern: "sparkles",
    sticker: "✨",
    sticker_pos: "top-right",
    stickers: [],
    reveal_effect: "confetti",
    foil_shimmer: true,
    avatar_style: "3d-arjun",
    avatar_seed: "",
    tagline: "",
    tilt: 0,
    name_scale: 1,
    doodle_data: null,
  };

  const PRESETS = [
    { name: "Champagne", bg_color: "#FFF8EA", bg_color_2: "#FBE5B0", text_color: "#2C1015", accent_color: "#D99622", seal_color: "#F5B63B", font_family: "serif", border_style: "double", pattern: "sparkles", sticker: "✨", reveal_effect: "gold_rain" },
    { name: "Ruby Royal", bg_color: "#8E0813", bg_color_2: "#54040B", text_color: "#FFF3DC", accent_color: "#FFD166", seal_color: "#FFD166", font_family: "script", border_style: "glow", pattern: "sparkles", sticker: "🎆", reveal_effect: "fireworks" },
    { name: "Neon Rose", bg_color: "#FFE5F1", bg_color_2: "#FFC2E2", text_color: "#5B1037", accent_color: "#E04B96", seal_color: "#E04B96", font_family: "handwriting", border_style: "dashed", pattern: "dots", sticker: "💫", reveal_effect: "hearts" },
    { name: "Electric Sky", bg_color: "#0C2344", bg_color_2: "#0F4C81", text_color: "#E0F7FF", accent_color: "#38BDF8", seal_color: "#38BDF8", font_family: "playful", border_style: "corners", pattern: "grid", sticker: "🪩", reveal_effect: "neon" },
    { name: "Royal Plum", bg_color: "#301654", bg_color_2: "#5B21B6", text_color: "#FEF3C7", accent_color: "#F5B73B", seal_color: "#FFD166", font_family: "serif", border_style: "corners", pattern: "dots", sticker: "👑", reveal_effect: "fireworks" },
    { name: "Mint Frost", bg_color: "#E4FBF1", bg_color_2: "#B9F3DC", text_color: "#0D3B2E", accent_color: "#10B981", seal_color: "#10B981", font_family: "playful", border_style: "dashed", pattern: "stripes", sticker: "🍀", reveal_effect: "confetti" },
    { name: "Sunset Pop", bg_color: "#FFE7D4", bg_color_2: "#FFBFD6", text_color: "#431407", accent_color: "#F97316", seal_color: "#F97316", font_family: "handwriting", border_style: "clean", pattern: "stripes", sticker: "🔥", reveal_effect: "gold_rain" },
    { name: "Mono Crisp", bg_color: "#FFFFFF", bg_color_2: null, text_color: "#111827", accent_color: "#111827", seal_color: "#F5B73B", font_family: "mono", border_style: "double", pattern: "grid", sticker: "🥂", reveal_effect: "confetti" },
  ];

  const AVATAR_STYLES = [
    { slug: "3d-arjun", label: "Arjun", img: "/assets/char-arjun.webp" },
    { slug: "3d-mia", label: "Mia", img: "/assets/char-mia.webp" },
    { slug: "3d-kabir", label: "Kabir", img: "/assets/char-kabir.webp" },
    { slug: "3d-zoya", label: "Zoya", img: "/assets/char-zoya.webp" },
    { slug: "3d-tara", label: "Tara", img: "/assets/char-tara.webp" },
    { slug: "3d-mia-teal", label: "Maya", img: "/assets/char-mia-teal.webp" },
    { slug: "3d-tara-emerald", label: "Riya", img: "/assets/char-tara-emerald.webp" },
    { slug: "3d-tara-plum", label: "Nisha", img: "/assets/char-tara-plum.webp" },
  ];
  const AVATAR_3D_MAP = new Map(AVATAR_STYLES.map((a) => [a.slug, a.img]));
  const AVATAR_STYLE_SET = new Set(AVATAR_STYLES.map((a) => a.slug));
  const cleanSeed = (val) => String(val || "").replace(/[^A-Za-z0-9 _-]+/g, "").trim().slice(0, 40);
  function avatarUrlFor(name, rawStyle) {
    const st = normalizeStyle(rawStyle);
    const local3d = AVATAR_3D_MAP.get(st.avatar_style);
    if (local3d) return local3d;
    // Fallback for legacy rooms saved with DiceBear slugs
    const seed = cleanSeed(st.avatar_seed) || cleanSeed(name) || "guest";
    return AVATAR_3D_MAP.get("3d-arjun") || `/api/avatar/${encodeURIComponent(st.avatar_style)}/${encodeURIComponent(seed)}.svg`;
  }

  const STICKERS = ["", "✨", "🎆", "🥂", "🎉", "🌟", "💫", "🪩", "👑", "🔥", "💜", "🍀", "🦋", "🌙", "🎶", "🎯"];
  const REVEAL_EFFECTS = [
    ["confetti", "🎉 Confetti"],
    ["gold_rain", "✨ Gold Rain"],
    ["fireworks", "🎆 Fireworks"],
    ["hearts", "💖 Hearts"],
    ["neon", "⚡ Neon Burst"],
  ];

  const safeHex = (val, fallback) => (typeof val === "string" && HEX_RE.test(val.trim()) ? val.trim().toUpperCase() : fallback);
  const safeDoodle = (val) => (typeof val === "string" && val.startsWith("data:image/png;base64,") ? val : null);

  function normalizeStickers(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 6).map((item) => ({
      emoji: typeof item?.emoji === "string" ? item.emoji.trim().slice(0, 12) : "✨",
      x: Math.max(5, Math.min(95, Number(item?.x) || 80)),
      y: Math.max(8, Math.min(92, Number(item?.y) || 22)),
      scale: Math.max(0.6, Math.min(1.8, Number(item?.scale) || 1)),
      rot: Math.max(-45, Math.min(45, Number(item?.rot) || 0)),
    })).filter((s) => Boolean(s.emoji));
  }

  function normalizeStyle(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    return {
      bg_color: safeHex(s.bg_color, DEFAULT_STYLE.bg_color),
      bg_color_2: s.bg_color_2 ? safeHex(s.bg_color_2, null) : null,
      text_color: safeHex(s.text_color, DEFAULT_STYLE.text_color),
      accent_color: safeHex(s.accent_color, DEFAULT_STYLE.accent_color),
      seal_color: safeHex(s.seal_color, DEFAULT_STYLE.seal_color),
      font_family: FONT_MAP[s.font_family] ? s.font_family : "serif",
      border_style: ["clean", "dashed", "double", "glow", "corners"].includes(s.border_style) ? s.border_style : "double",
      pattern: ["solid", "dots", "stripes", "sparkles", "grid"].includes(s.pattern) ? s.pattern : "sparkles",
      sticker: typeof s.sticker === "string" ? s.sticker.slice(0, 12) : "✨",
      sticker_pos: ["top-right", "beside", "corners", "top-center"].includes(s.sticker_pos) ? s.sticker_pos : "top-right",
      stickers: normalizeStickers(s.stickers),
      reveal_effect: ["confetti", "gold_rain", "fireworks", "hearts", "neon"].includes(s.reveal_effect) ? s.reveal_effect : "confetti",
      foil_shimmer: s.foil_shimmer === undefined ? true : Boolean(s.foil_shimmer),
      avatar_style: AVATAR_STYLE_SET.has(s.avatar_style) ? s.avatar_style : DEFAULT_STYLE.avatar_style,
      avatar_seed: cleanSeed(s.avatar_seed),
      tagline: typeof s.tagline === "string" ? s.tagline.trim().slice(0, 36) : "",
      tilt: Number.isFinite(Number(s.tilt)) ? Math.max(-8, Math.min(8, Number(s.tilt))) : 0,
      name_scale: Number.isFinite(Number(s.name_scale)) ? Math.max(0.8, Math.min(1.25, Number(s.name_scale))) : 1,
      doodle_data: safeDoodle(s.doodle_data),
    };
  }

  function applySurfaceStyles(el, st, { applyTilt = true } = {}) {
    el.style.backgroundColor = st.bg_color;
    el.style.backgroundImage = st.bg_color_2
      ? `linear-gradient(145deg, ${st.bg_color} 0%, ${st.bg_color_2} 100%)`
      : "none";
    el.style.color = st.text_color;
    el.style.setProperty("--chit-accent", st.accent_color);
    el.style.setProperty("--chit-text", st.text_color);
    el.style.setProperty("--chit-seal", st.seal_color);
    el.style.fontFamily = FONT_MAP[st.font_family] || FONT_MAP.serif;
    el.style.transform = applyTilt && st.tilt ? `rotate(${st.tilt}deg)` : "";
    el.dataset.border = st.border_style;
    el.dataset.pattern = st.pattern;
  }

  /* Subtle 3D tilt + holographic/gold-foil sheen on revealed custom chits */
  function attachTiltShimmer(card, baseTilt = 0) {
    if (!card || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    card.addEventListener("pointermove", (ev) => {
      const rect = card.getBoundingClientRect();
      const px = (ev.clientX - rect.left) / rect.width;
      const py = (ev.clientY - rect.top) / rect.height;
      const rx = (0.5 - py) * 10;
      const ry = (px - 0.5) * 12;
      card.style.setProperty("--shimmer-x", `${Math.round(px * 100)}%`);
      card.style.setProperty("--shimmer-y", `${Math.round(py * 100)}%`);
      card.style.transform = `perspective(900px) rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg) rotate(${baseTilt}deg)`;
    });
    card.addEventListener("pointerleave", () => {
      card.style.transform = baseTilt ? `rotate(${baseTilt}deg)` : "";
    });
  }

  /* Render spoiler-free downloadable PNG keepsake of a player's own chit */
  async function exportChitPng(name, rawStyle) {
    const st = normalizeStyle(rawStyle);
    const W = 800;
    const H = 460;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // Rounded background
    const rr = (x, y, w, h, r) => {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    };
    rr(0, 0, W, H, 32);
    ctx.save();
    ctx.clip();
    if (st.bg_color_2) {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, st.bg_color);
      grad.addColorStop(1, st.bg_color_2);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = st.bg_color;
    }
    ctx.fillRect(0, 0, W, H);

    // Subtle pattern
    if (st.pattern === "dots" || st.pattern === "sparkles") {
      ctx.fillStyle = st.accent_color;
      ctx.globalAlpha = 0.2;
      for (let x = 24; x < W; x += 38) {
        for (let y = 24; y < H; y += 38) {
          ctx.beginPath();
          ctx.arc(x, y, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    } else if (st.pattern === "stripes") {
      ctx.strokeStyle = st.accent_color;
      ctx.globalAlpha = 0.14;
      ctx.lineWidth = 4;
      for (let x = -H; x < W + H; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + H, H);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (st.pattern === "grid") {
      ctx.strokeStyle = st.accent_color;
      ctx.globalAlpha = 0.14;
      ctx.lineWidth = 2;
      for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // Border
    rr(6, 6, W - 12, H - 12, 28);
    ctx.strokeStyle = st.accent_color;
    ctx.lineWidth = st.border_style === "clean" ? 3 : 6;
    if (st.border_style === "dashed") ctx.setLineDash([16, 10]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (st.border_style === "double") {
      rr(20, 20, W - 40, H - 40, 20);
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Freehand doodle
    if (st.doodle_data) {
      await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, (W - 360) / 2, H - 175, 360, 124);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = st.doodle_data;
      });
    }

    // Eyebrow & Name
    ctx.fillStyle = st.text_color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.globalAlpha = 0.72;
    ctx.font = '800 18px "Inter", sans-serif';
    ctx.fillText("LET'S SURPRISE · 2027", W / 2, 74);
    ctx.globalAlpha = 1;
    const fontFamily = FONT_MAP[st.font_family] || FONT_MAP.serif;
    const fontPx = Math.round(78 * st.name_scale);
    ctx.font = `${st.font_family === "script" ? "italic " : ""}800 ${fontPx}px ${fontFamily}`;
    ctx.fillText((name || "Your Name").trim(), W / 2, st.doodle_data ? 178 : 210);

    if (st.tagline) {
      ctx.font = 'italic 600 26px "Inter", sans-serif';
      ctx.globalAlpha = 0.85;
      ctx.fillText(st.tagline, W / 2, st.doodle_data ? 245 : 284);
      ctx.globalAlpha = 1;
    }

    // Free draggable stickers (fallback to single sticker stamp)
    if (st.stickers.length > 0) {
      for (const s of st.stickers) {
        ctx.save();
        ctx.translate((s.x / 100) * W, (s.y / 100) * H);
        ctx.rotate((s.rot * Math.PI) / 180);
        ctx.font = `${Math.round(44 * s.scale)}px sans-serif`;
        ctx.fillText(s.emoji, 0, 0);
        ctx.restore();
      }
    } else if (st.sticker) {
      ctx.font = "44px sans-serif";
      ctx.fillText(st.sticker, W - 62, 64);
    }

    const link = document.createElement("a");
    link.download = `lets-surprise-2027-${(name || "chit").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  function renderChitCard(
    container,
    name,
    rawStyle,
    {
      eyebrow = "YOUR 2027 SURPRISE",
      footerText = "",
      folded = false,
      compact = false,
      applyTilt = true,
      enableShimmer = false,
      draggableStickers = false,
      onStickerMove = null,
      onStickerRemove = null,
    } = {}
  ) {
    const st = normalizeStyle(rawStyle);
    const displayName = (name || "Your Name").trim() || "Your Name";
    container.replaceChildren();

    const card = document.createElement("div");
    card.className = `custom-chit-card ${folded ? "is-folded" : ""} ${compact ? "is-compact" : ""} ${
      !compact && !folded && st.foil_shimmer ? "has-foil" : ""
    }`;
    applySurfaceStyles(card, st, { applyTilt: applyTilt && !compact });

    if (folded) {
      const flap = document.createElement("div");
      flap.className = "custom-chit-flap";
      card.appendChild(flap);
      const seal = document.createElement("div");
      seal.className = "custom-chit-seal";
      seal.style.background = `radial-gradient(circle at 35% 30%, #fff4cf 0%, ${st.seal_color} 68%, rgba(0,0,0,0.45) 140%)`;
      seal.textContent = st.sticker || "2027";
      card.appendChild(seal);
      const foldedLabel = document.createElement("div");
      foldedLabel.className = "custom-chit-folded-label";
      foldedLabel.textContent = compact ? displayName : "Folded Chit Preview";
      card.appendChild(foldedLabel);
      if (!compact) {
        const sub = document.createElement("div");
        sub.className = "custom-chit-folded-sub";
        sub.textContent = "This is how your chit looks sealed inside the bowl!";
        card.appendChild(sub);
      }
      container.appendChild(card);
      return card;
    }

    if (st.pattern !== "solid") {
      const pat = document.createElement("div");
      pat.className = "custom-chit-pattern";
      card.appendChild(pat);
    }

    if (!compact && st.foil_shimmer) {
      const sheen = document.createElement("div");
      sheen.className = "custom-chit-foil";
      card.appendChild(sheen);
    }

    if (st.border_style === "corners") {
      ["tl", "tr", "bl", "br"].forEach((pos) => {
        const c = document.createElement("span");
        c.className = `chit-corner corner-${pos}`;
        c.textContent = "✦";
        card.appendChild(c);
      });
    }

    // Standard positioned single sticker (when no free stickers placed)
    if (st.sticker && st.stickers.length === 0) {
      if (st.sticker_pos === "top-right") {
        const s = document.createElement("span");
        s.className = "chit-sticker pos-top-right";
        s.textContent = st.sticker;
        card.appendChild(s);
      } else if (st.sticker_pos === "corners") {
        ["tl", "tr", "bl", "br"].forEach((pos) => {
          const s = document.createElement("span");
          s.className = `chit-sticker pos-corner-${pos}`;
          s.textContent = st.sticker;
          card.appendChild(s);
        });
      }
    }

    // Free draggable stickers (Chit Studio 2.0)
    if (!compact && st.stickers.length > 0) {
      st.stickers.forEach((item, idx) => {
        const node = document.createElement("span");
        node.className = `chit-free-sticker ${draggableStickers ? "is-draggable" : ""}`;
        node.style.left = `${item.x}%`;
        node.style.top = `${item.y}%`;
        node.style.transform = `translate(-50%, -50%) scale(${item.scale}) rotate(${item.rot}deg)`;
        node.textContent = item.emoji;

        if (draggableStickers) {
          node.title = "Drag to move · Double-click to remove";
          let dragging = false;
          node.addEventListener("pointerdown", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            dragging = true;
            node.setPointerCapture(ev.pointerId);
          });
          node.addEventListener("pointermove", (ev) => {
            if (!dragging) return;
            const rect = card.getBoundingClientRect();
            const nx = Math.max(6, Math.min(94, ((ev.clientX - rect.left) / rect.width) * 100));
            const ny = Math.max(10, Math.min(90, ((ev.clientY - rect.top) / rect.height) * 100));
            node.style.left = `${nx}%`;
            node.style.top = `${ny}%`;
            if (onStickerMove) onStickerMove(idx, Math.round(nx * 10) / 10, Math.round(ny * 10) / 10);
          });
          node.addEventListener("pointerup", () => { dragging = false; });
          node.addEventListener("pointercancel", () => { dragging = false; });
          node.addEventListener("dblclick", (ev) => {
            ev.stopPropagation();
            if (onStickerRemove) onStickerRemove(idx);
          });
        }
        card.appendChild(node);
      });
    }

    const inner = document.createElement("div");
    inner.className = "custom-chit-inner";

    if (eyebrow && !compact) {
      const eb = document.createElement("div");
      eb.className = "custom-chit-eyebrow";
      eb.textContent = eyebrow;
      inner.appendChild(eb);
    }

    if (st.sticker && st.stickers.length === 0 && st.sticker_pos === "top-center" && !compact) {
      const topS = document.createElement("div");
      topS.className = "chit-sticker-top-center";
      topS.textContent = st.sticker;
      inner.appendChild(topS);
    }

    const nameRow = document.createElement("div");
    nameRow.className = "custom-chit-name";
    nameRow.style.fontSize = `calc(${compact ? "14px" : "clamp(28px, 5vw, 44px)"} * ${st.name_scale})`;
    nameRow.style.fontFamily = FONT_MAP[st.font_family] || FONT_MAP.serif;
    if (st.font_family === "script") nameRow.style.fontStyle = "italic";
    if (st.sticker && st.stickers.length === 0 && st.sticker_pos === "beside" && !compact) {
      const left = document.createElement("span");
      left.className = "chit-inline-sticker";
      left.textContent = st.sticker;
      const mid = document.createElement("span");
      mid.textContent = displayName;
      const right = document.createElement("span");
      right.className = "chit-inline-sticker";
      right.textContent = st.sticker;
      nameRow.append(left, mid, right);
    } else {
      nameRow.textContent = displayName;
    }
    inner.appendChild(nameRow);

    if (st.tagline && !compact) {
      const tag = document.createElement("div");
      tag.className = "custom-chit-tagline";
      tag.textContent = st.tagline;
      inner.appendChild(tag);
    }

    if (st.doodle_data && !compact) {
      const doodleImg = document.createElement("img");
      doodleImg.className = "custom-chit-doodle";
      doodleImg.alt = "";
      doodleImg.src = st.doodle_data;
      inner.appendChild(doodleImg);
    }

    if (footerText && !compact) {
      const ft = document.createElement("div");
      ft.className = "custom-chit-footer";
      ft.textContent = footerText;
      inner.appendChild(ft);
    }

    card.appendChild(inner);
    container.appendChild(card);

    if (enableShimmer && !compact && !folded && st.foil_shimmer) {
      attachTiltShimmer(card, applyTilt ? st.tilt : 0);
    }
    return card;
  }

  /* ---------------- Interactive Chit Studio Widget ---------------- */
  class ChitStudio {
    constructor(mountEl, { getName = () => "Your Name", initialStyle = null } = {}) {
      this.mountEl = mountEl;
      this.getName = getName;
      this.style = normalizeStyle(initialStyle);
      this.folded = false;
      this.activeTab = "avatar";
      this.penColor = this.style.accent_color;
      this.penSize = 4;
      this.strokeHistory = [];
      this.drawing = false;
      this.render();
    }

    setStyle(rawStyle) {
      this.style = normalizeStyle(rawStyle);
      this.penColor = this.style.accent_color;
      this.folded = false;
      this.render();
    }

    getStyle() {
      return { ...this.style, stickers: this.style.stickers.map((s) => ({ ...s })) };
    }

    refreshPreview() {
      const avUrl = avatarUrlFor(this.getName(), this.style);
      if (this.avatarPreviewImg) {
        this.avatarPreviewImg.src = avUrl;
      }
      if (this.avatarBigImg) {
        this.avatarBigImg.src = avUrl;
      }
      if (!this.previewBox) return;
      renderChitCard(this.previewBox, this.getName(), this.style, {
        eyebrow: "MY 2027 CHIT",
        footerText: "Drawn randomly — never picked by yourself!",
        folded: this.folded,
        draggableStickers: !this.folded,
        onStickerMove: (idx, x, y) => {
          if (this.style.stickers[idx]) {
            this.style.stickers[idx].x = x;
            this.style.stickers[idx].y = y;
          }
        },
        onStickerRemove: (idx) => {
          this.style.stickers.splice(idx, 1);
          this.render();
        },
      });
    }

    randomize() {
      const p = PRESETS[Math.floor(Math.random() * PRESETS.length)];
      const fonts = Object.keys(FONT_MAP);
      const borders = ["clean", "dashed", "double", "glow", "corners"];
      const patterns = ["solid", "dots", "stripes", "sparkles", "grid"];
      const positions = ["top-right", "beside", "corners", "top-center"];
      const nonEmptyStickers = STICKERS.filter(Boolean);
      this.style = {
        ...this.style,
        ...p,
        font_family: fonts[Math.floor(Math.random() * fonts.length)],
        border_style: borders[Math.floor(Math.random() * borders.length)],
        pattern: patterns[Math.floor(Math.random() * patterns.length)],
        sticker: nonEmptyStickers[Math.floor(Math.random() * nonEmptyStickers.length)],
        sticker_pos: positions[Math.floor(Math.random() * positions.length)],
        tilt: Math.round((Math.random() * 8 - 4) * 2) / 2,
        name_scale: 1,
        foil_shimmer: true,
        avatar_style: AVATAR_STYLES[Math.floor(Math.random() * AVATAR_STYLES.length)].slug,
        avatar_seed: Math.random() > 0.5 ? "flip" : "",
      };
      this.folded = false;
      this.render();
    }

    render() {
      this.mountEl.replaceChildren();
      const root = document.createElement("div");
      root.className = "chit-studio";

      const top = document.createElement("div");
      top.className = "studio-top";
      const title = document.createElement("span");
      title.className = "studio-title";
      title.textContent = "Customize your named chit";
      const actions = document.createElement("div");
      actions.className = "studio-top-actions";

      const savePngBtn = document.createElement("button");
      savePngBtn.type = "button";
      savePngBtn.className = "studio-chip-btn";
      savePngBtn.textContent = "Save PNG";
      savePngBtn.addEventListener("click", () => exportChitPng(this.getName(), this.style));

      const foldBtn = document.createElement("button");
      foldBtn.type = "button";
      foldBtn.className = "studio-chip-btn";
      foldBtn.textContent = this.folded ? "Unfold" : "Fold preview";
      foldBtn.addEventListener("click", () => {
        this.folded = !this.folded;
        foldBtn.textContent = this.folded ? "Unfold" : "Fold preview";
        this.refreshPreview();
      });

      const diceBtn = document.createElement("button");
      diceBtn.type = "button";
      diceBtn.className = "studio-chip-btn accent";
      diceBtn.textContent = "Surprise me 🎲";
      diceBtn.addEventListener("click", () => this.randomize());

      actions.append(savePngBtn, foldBtn, diceBtn);
      top.append(title, actions);
      root.appendChild(top);

      const previewRow = document.createElement("div");
      previewRow.className = "studio-preview-row";

      const avMini = document.createElement("button");
      avMini.type = "button";
      avMini.className = "studio-avatar-badge";
      avMini.title = "Tap to customize your rooftop character";
      this.avatarPreviewImg = document.createElement("img");
      this.avatarPreviewImg.alt = "Your selected character avatar";
      this.avatarPreviewImg.src = avatarUrlFor(this.getName(), this.style);
      const avCaption = document.createElement("span");
      avCaption.textContent = "Your Avatar";
      avMini.append(this.avatarPreviewImg, avCaption);
      avMini.addEventListener("click", () => {
        this.activeTab = "avatar";
        this.render();
      });

      this.previewBox = document.createElement("div");
      this.avatarBigImg = null;
      this.previewBox.className = "studio-preview-stage";
      previewRow.append(avMini, this.previewBox);
      root.appendChild(previewRow);
      this.refreshPreview();

      const tabs = document.createElement("div");
      tabs.className = "studio-tabs studio-tabs-5";
      tabs.setAttribute("role", "tablist");
      [
        ["avatar", "🧑 Avatar"],
        ["style", "🎨 Style"],
        ["text", "✍️ Text"],
        ["decor", "✨ Decor"],
        ["doodle", "🖌 Doodle"],
      ].forEach(([key, label]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `studio-tab ${this.activeTab === key ? "active" : ""}`;
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", this.activeTab === key ? "true" : "false");
        b.textContent = label;
        b.addEventListener("click", () => {
          this.activeTab = key;
          this.render();
        });
        tabs.appendChild(b);
      });
      root.appendChild(tabs);

      const body = document.createElement("div");
      body.className = "studio-tab-body";
      if (this.activeTab === "avatar") this._buildAvatarTab(body);
      else if (this.activeTab === "style") this._buildStyleTab(body);
      else if (this.activeTab === "text") this._buildTextTab(body);
      else if (this.activeTab === "decor") this._buildDecorTab(body);
      else this._buildDoodleTab(body);
      root.appendChild(body);
      this.mountEl.appendChild(root);
    }

    _buildAvatarTab(body) {
      const topRow = document.createElement("div");
      topRow.className = "studio-avatar-toolbar";

      const bigWrap = document.createElement("div");
      bigWrap.className = "studio-avatar-big";
      const bigImg = document.createElement("img");
      bigImg.alt = "Selected character preview";
      bigImg.src = avatarUrlFor(this.getName(), this.style);
      this.avatarBigImg = bigImg;
      bigWrap.appendChild(bigImg);

      const controls = document.createElement("div");
      controls.className = "studio-avatar-controls";
      const seedHint = document.createElement("div");
      seedHint.className = "studio-label";
      seedHint.textContent = "Pick your 3D rooftop character";
      const btnRow = document.createElement("div");
      btnRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center";

      const syncFlip = () => {
        const flip = this.style.avatar_seed === "flip";
        bigImg.style.transform = flip ? "scaleX(-1)" : "";
        if (this.avatarPreviewImg) this.avatarPreviewImg.style.transform = flip ? "scaleX(-1)" : "";
      };
      syncFlip();

      const shuffleBtn = document.createElement("button");
      shuffleBtn.type = "button";
      shuffleBtn.className = "studio-chip-btn accent";
      shuffleBtn.textContent = "Random Character 🎲";
      shuffleBtn.addEventListener("click", () => {
        const pick = AVATAR_STYLES[Math.floor(Math.random() * AVATAR_STYLES.length)];
        this.style.avatar_style = pick.slug;
        bigImg.src = pick.img;
        this.refreshPreview();
        body.querySelectorAll(".studio-avatar-card").forEach((el) => {
          el.classList.toggle("active", el.dataset.styleSlug === pick.slug);
        });
      });

      const flipBtn = document.createElement("button");
      flipBtn.type = "button";
      flipBtn.className = "studio-chip-btn";
      flipBtn.textContent = "Flip pose ↔";
      flipBtn.addEventListener("click", () => {
        this.style.avatar_seed = this.style.avatar_seed === "flip" ? "" : "flip";
        syncFlip();
      });

      btnRow.append(shuffleBtn, flipBtn);
      controls.append(seedHint, btnRow);
      topRow.append(bigWrap, controls);
      body.appendChild(topRow);

      body.appendChild(this._label("Choose your character (8 3D looks)"));
      const grid = document.createElement("div");
      grid.className = "studio-avatar-grid studio-avatar-grid-3d";
      AVATAR_STYLES.forEach((item) => {
        const card = document.createElement("button");
        card.type = "button";
        card.dataset.styleSlug = item.slug;
        card.className = `studio-avatar-card studio-avatar-card-3d ${this.style.avatar_style === item.slug ? "active" : ""}`;
        const thumb = document.createElement("img");
        thumb.alt = item.label;
        thumb.src = item.img;
        const lbl = document.createElement("span");
        lbl.textContent = item.label;
        card.append(thumb, lbl);
        card.addEventListener("click", () => {
          this.style.avatar_style = item.slug;
          bigImg.src = item.img;
          this.refreshPreview();
          grid.querySelectorAll(".studio-avatar-card").forEach((el) => el.classList.remove("active"));
          card.classList.add("active");
        });
        grid.appendChild(card);
      });
      body.appendChild(grid);

      const credit = document.createElement("div");
      credit.className = "studio-avatar-credit";
      credit.textContent = "Your chosen 3D character sits around the glowing 2027 rooftop bowl holding your custom chit!";
      body.appendChild(credit);
    }

    _label(text) {
      const l = document.createElement("div");
      l.className = "studio-label";
      l.textContent = text;
      return l;
    }

    _colorControl(labelText, value, onChange) {
      const wrap = document.createElement("label");
      wrap.className = "studio-color-item";
      const sp = document.createElement("span");
      sp.textContent = labelText;
      const inp = document.createElement("input");
      inp.type = "color";
      inp.value = safeHex(value, "#FFFFFF");
      inp.addEventListener("input", () => onChange(inp.value.toUpperCase()));
      wrap.append(inp, sp);
      return wrap;
    }

    _buildStyleTab(body) {
      body.appendChild(this._label("Quick themes"));
      const presetRow = document.createElement("div");
      presetRow.className = "studio-preset-grid";
      PRESETS.forEach((p) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "studio-preset";
        b.style.background = p.bg_color_2 ? `linear-gradient(135deg, ${p.bg_color}, ${p.bg_color_2})` : p.bg_color;
        b.style.color = p.text_color;
        b.style.borderColor = p.accent_color;
        b.textContent = p.name;
        b.addEventListener("click", () => {
          this.style = { ...this.style, ...p };
          this.folded = false;
          this.render();
        });
        presetRow.appendChild(b);
      });
      body.appendChild(presetRow);

      body.appendChild(this._label("Custom colors & foil shimmer"));
      const colorRow = document.createElement("div");
      colorRow.className = "studio-colors-row";
      colorRow.appendChild(this._colorControl("Paper", this.style.bg_color, (v) => { this.style.bg_color = v; this.refreshPreview(); }));
      colorRow.appendChild(this._colorControl("Ink", this.style.text_color, (v) => { this.style.text_color = v; this.refreshPreview(); }));
      colorRow.appendChild(this._colorControl("Wax Seal", this.style.seal_color, (v) => { this.style.seal_color = v; this.refreshPreview(); }));

      const gradToggle = document.createElement("label");
      gradToggle.className = "studio-color-item";
      const gradCheck = document.createElement("input");
      gradCheck.type = "checkbox";
      gradCheck.checked = Boolean(this.style.bg_color_2);
      const gradText = document.createElement("span");
      gradText.textContent = "Gradient";
      gradToggle.append(gradCheck, gradText);
      colorRow.appendChild(gradToggle);

      const gradColorWrap = this._colorControl("Color 2", this.style.bg_color_2 || "#FFD166", (v) => { this.style.bg_color_2 = v; this.refreshPreview(); });
      gradColorWrap.classList.toggle("hidden", !this.style.bg_color_2);
      colorRow.appendChild(gradColorWrap);
      gradCheck.addEventListener("change", () => {
        if (gradCheck.checked) {
          this.style.bg_color_2 = this.style.bg_color_2 || "#FBE5B0";
          gradColorWrap.classList.remove("hidden");
        } else {
          this.style.bg_color_2 = null;
          gradColorWrap.classList.add("hidden");
        }
        this.refreshPreview();
      });

      const foilToggle = document.createElement("label");
      foilToggle.className = "studio-color-item";
      const foilCheck = document.createElement("input");
      foilCheck.type = "checkbox";
      foilCheck.checked = this.style.foil_shimmer;
      const foilText = document.createElement("span");
      foilText.textContent = "Gold shimmer";
      foilCheck.addEventListener("change", () => { this.style.foil_shimmer = foilCheck.checked; this.refreshPreview(); });
      foilToggle.append(foilCheck, foilText);
      colorRow.appendChild(foilToggle);
      body.appendChild(colorRow);

      body.appendChild(this._label("Paper pattern"));
      const patRow = document.createElement("div");
      patRow.className = "studio-pill-row";
      [["solid", "Solid"], ["sparkles", "Sparkles"], ["dots", "Dots"], ["stripes", "Stripes"], ["grid", "Grid"]].forEach(([key, label]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `studio-opt-pill ${this.style.pattern === key ? "active" : ""}`;
        b.textContent = label;
        b.addEventListener("click", () => {
          this.style.pattern = key;
          patRow.querySelectorAll(".studio-opt-pill").forEach((el) => el.classList.remove("active"));
          b.classList.add("active");
          this.refreshPreview();
        });
        patRow.appendChild(b);
      });
      body.appendChild(patRow);
    }

    _buildTextTab(body) {
      body.appendChild(this._label("Font style"));
      const fontRow = document.createElement("div");
      fontRow.className = "studio-font-grid";
      [["serif", "Editorial"], ["script", "Cursive"], ["handwriting", "Handwritten"], ["playful", "Playful"], ["sans", "Modern"], ["mono", "Typewriter"]].forEach(([key, label]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `studio-font-btn ${this.style.font_family === key ? "active" : ""}`;
        b.style.fontFamily = FONT_MAP[key];
        if (key === "script") b.style.fontStyle = "italic";
        b.textContent = label;
        b.addEventListener("click", () => {
          this.style.font_family = key;
          fontRow.querySelectorAll(".studio-font-btn").forEach((el) => el.classList.remove("active"));
          b.classList.add("active");
          this.refreshPreview();
        });
        fontRow.appendChild(b);
      });
      body.appendChild(fontRow);

      const tagWrap = document.createElement("div");
      tagWrap.style.marginTop = "12px";
      tagWrap.appendChild(this._label("Short tagline on your chit (optional)"));
      const tagInput = document.createElement("input");
      tagInput.type = "text";
      tagInput.maxLength = 36;
      tagInput.className = "studio-text-input";
      tagInput.placeholder = "e.g. Cheers to 2027!";
      tagInput.value = this.style.tagline;
      tagInput.addEventListener("input", () => {
        this.style.tagline = tagInput.value.slice(0, 36);
        this.refreshPreview();
      });
      tagWrap.appendChild(tagInput);
      body.appendChild(tagWrap);

      const sliders = document.createElement("div");
      sliders.className = "studio-sliders-row";
      const scaleWrap = document.createElement("label");
      scaleWrap.className = "studio-slider-item";
      const scaleLbl = document.createElement("span");
      scaleLbl.textContent = `Name size (${Math.round(this.style.name_scale * 100)}%)`;
      const scaleInp = document.createElement("input");
      scaleInp.type = "range"; scaleInp.min = "0.8"; scaleInp.max = "1.25"; scaleInp.step = "0.05";
      scaleInp.value = String(this.style.name_scale);
      scaleInp.addEventListener("input", () => {
        this.style.name_scale = Number(scaleInp.value);
        scaleLbl.textContent = `Name size (${Math.round(this.style.name_scale * 100)}%)`;
        this.refreshPreview();
      });
      scaleWrap.append(scaleLbl, scaleInp);

      const tiltWrap = document.createElement("label");
      tiltWrap.className = "studio-slider-item";
      const tiltLbl = document.createElement("span");
      tiltLbl.textContent = `Card tilt (${this.style.tilt}°)`;
      const tiltInp = document.createElement("input");
      tiltInp.type = "range"; tiltInp.min = "-8"; tiltInp.max = "8"; tiltInp.step = "1";
      tiltInp.value = String(this.style.tilt);
      tiltInp.addEventListener("input", () => {
        this.style.tilt = Number(tiltInp.value);
        tiltLbl.textContent = `Card tilt (${this.style.tilt}°)`;
        this.refreshPreview();
      });
      tiltWrap.append(tiltLbl, tiltInp);
      sliders.append(scaleWrap, tiltWrap);
      body.appendChild(sliders);
    }

    _buildDecorTab(body) {
      body.appendChild(this._label("Frame / border"));
      const bRow = document.createElement("div");
      bRow.className = "studio-pill-row";
      [["clean", "Clean"], ["dashed", "Dashed"], ["double", "Double"], ["glow", "Glow"], ["corners", "Corner Stars"]].forEach(([key, label]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `studio-opt-pill ${this.style.border_style === key ? "active" : ""}`;
        b.textContent = label;
        b.addEventListener("click", () => {
          this.style.border_style = key;
          bRow.querySelectorAll(".studio-opt-pill").forEach((el) => el.classList.remove("active"));
          b.classList.add("active");
          this.refreshPreview();
        });
        bRow.appendChild(b);
      });
      body.appendChild(bRow);

      const accentWrap = document.createElement("div");
      accentWrap.style.margin = "10px 0";
      accentWrap.appendChild(this._colorControl("Frame & accent color", this.style.accent_color, (v) => { this.style.accent_color = v; this.refreshPreview(); }));
      body.appendChild(accentWrap);

      body.appendChild(this._label("Reveal effect when your match opens this chit"));
      const effRow = document.createElement("div");
      effRow.className = "studio-pill-row";
      effRow.style.marginBottom = "12px";
      REVEAL_EFFECTS.forEach(([key, label]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `studio-opt-pill ${this.style.reveal_effect === key ? "active" : ""}`;
        b.textContent = label;
        b.addEventListener("click", () => {
          this.style.reveal_effect = key;
          effRow.querySelectorAll(".studio-opt-pill").forEach((el) => el.classList.remove("active"));
          b.classList.add("active");
          window.NewYearSurpriseTestFX?.(key);
        });
        effRow.appendChild(b);
      });
      body.appendChild(effRow);

      body.appendChild(this._label(`Drag-and-drop stickers (${this.style.stickers.length}/6 placed — drag on card, dbl-click removes)`));
      const sRow = document.createElement("div");
      sRow.className = "studio-sticker-row";
      STICKERS.filter(Boolean).forEach((em) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "studio-sticker-btn";
        b.textContent = em;
        b.title = `Add ${em} to card`;
        b.addEventListener("click", () => {
          if (this.style.stickers.length >= 6) return;
          this.style.stickers.push({
            emoji: em,
            x: 18 + Math.round(Math.random() * 64),
            y: 18 + Math.round(Math.random() * 62),
            scale: 1,
            rot: Math.round(Math.random() * 24 - 12),
          });
          this.folded = false;
          this.render();
        });
        sRow.appendChild(b);
      });
      if (this.style.stickers.length > 0) {
        const clr = document.createElement("button");
        clr.type = "button";
        clr.className = "studio-chip-btn";
        clr.textContent = "Clear";
        clr.addEventListener("click", () => {
          this.style.stickers = [];
          this.render();
        });
        sRow.appendChild(clr);
      }
      body.appendChild(sRow);
    }

    _buildDoodleTab(body) {
      body.appendChild(this._label("Sketch a tiny doodle, heart, star, or signature on your chit"));
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 110;
      canvas.className = "studio-doodle-canvas";
      canvas.style.background = this.style.bg_color;
      const ctx = canvas.getContext("2d");
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      if (this.style.doodle_data) {
        const img = new Image();
        img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        img.src = this.style.doodle_data;
      }

      const exportDoodle = () => {
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let hasInk = false;
        for (let i = 3; i < pixels.length; i += 4) {
          if (pixels[i] > 10) { hasInk = true; break; }
        }
        if (!hasInk) this.style.doodle_data = null;
        else {
          const dataUrl = canvas.toDataURL("image/png");
          this.style.doodle_data = dataUrl.length <= 60000 ? dataUrl : this.style.doodle_data;
        }
        this.folded = false;
        this.refreshPreview();
      };

      const pointFromEvent = (ev) => {
        const rect = canvas.getBoundingClientRect();
        return {
          x: ((ev.clientX - rect.left) / rect.width) * canvas.width,
          y: ((ev.clientY - rect.top) / rect.height) * canvas.height,
        };
      };

      let lastPt = null;
      canvas.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        canvas.setPointerCapture(ev.pointerId);
        this.strokeHistory.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
        if (this.strokeHistory.length > 15) this.strokeHistory.shift();
        this.drawing = true;
        lastPt = pointFromEvent(ev);
        ctx.strokeStyle = this.penColor;
        ctx.lineWidth = this.penSize;
        ctx.beginPath();
        ctx.arc(lastPt.x, lastPt.y, this.penSize / 2, 0, Math.PI * 2);
        ctx.fillStyle = this.penColor;
        ctx.fill();
      });
      canvas.addEventListener("pointermove", (ev) => {
        if (!this.drawing || !lastPt) return;
        const pt = pointFromEvent(ev);
        ctx.strokeStyle = this.penColor;
        ctx.lineWidth = this.penSize;
        ctx.beginPath();
        ctx.moveTo(lastPt.x, lastPt.y);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
        lastPt = pt;
      });
      const endStroke = () => {
        if (!this.drawing) return;
        this.drawing = false;
        lastPt = null;
        exportDoodle();
      };
      canvas.addEventListener("pointerup", endStroke);
      canvas.addEventListener("pointercancel", endStroke);
      canvas.addEventListener("pointerleave", endStroke);
      body.appendChild(canvas);

      const tools = document.createElement("div");
      tools.className = "studio-doodle-tools";
      const penColors = [...new Set([this.style.text_color, this.style.accent_color, "#FF5DA2", "#38BDF8", "#FFD166", "#10B981"].map((c) => safeHex(c, "#2C1015")))];
      const colorDots = document.createElement("div");
      colorDots.className = "studio-pen-dots";
      penColors.forEach((hex) => {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = `studio-pen-dot ${this.penColor === hex ? "active" : ""}`;
        dot.style.background = hex;
        dot.addEventListener("click", () => {
          this.penColor = hex;
          colorDots.querySelectorAll(".studio-pen-dot").forEach((el) => el.classList.remove("active"));
          dot.classList.add("active");
        });
        colorDots.appendChild(dot);
      });

      const sizeBtns = document.createElement("div");
      sizeBtns.className = "studio-pill-row";
      [[2, "Fine"], [4, "Med"], [8, "Bold"]].forEach(([sz, lbl]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `studio-opt-pill ${this.penSize === sz ? "active" : ""}`;
        b.textContent = lbl;
        b.addEventListener("click", () => {
          this.penSize = sz;
          sizeBtns.querySelectorAll(".studio-opt-pill").forEach((el) => el.classList.remove("active"));
          b.classList.add("active");
        });
        sizeBtns.appendChild(b);
      });

      const utilBtns = document.createElement("div");
      utilBtns.className = "studio-pill-row";
      const undoBtn = document.createElement("button");
      undoBtn.type = "button"; undoBtn.className = "studio-chip-btn"; undoBtn.textContent = "Undo";
      undoBtn.addEventListener("click", () => {
        if (!this.strokeHistory.length) return;
        ctx.putImageData(this.strokeHistory.pop(), 0, 0);
        exportDoodle();
      });
      const clearBtn = document.createElement("button");
      clearBtn.type = "button"; clearBtn.className = "studio-chip-btn"; clearBtn.textContent = "Clear";
      clearBtn.addEventListener("click", () => {
        this.strokeHistory.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        this.style.doodle_data = null;
        this.refreshPreview();
      });
      utilBtns.append(undoBtn, clearBtn);
      tools.append(colorDots, sizeBtns, utilBtns);
      body.appendChild(tools);
    }
  }

  window.NewYearChitStudio = {
    ChitStudio,
    renderChitCard,
    normalizeStyle,
    attachTiltShimmer,
    exportChitPng,
    avatarUrlFor,
    AVATAR_STYLES,
    DEFAULT_STYLE,
    PRESETS,
  };
})();
