/* Let's Surprise — Stars, Fireworks, Custom Reveal Effects & Web Audio Engine */
(() => {
  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------- Night Sky Sparkles & Fireworks Canvas ---------------- */
  class SparkleEngine {
    constructor(canvas, { fireworks = true } = {}) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext("2d") : null;
      this.fireworksEnabled = fireworks;
      this.stars = [];
      this.sparks = [];
      this.running = false;
      this.rafId = null;
      this.fireworkTimer = null;
      this.width = 0;
      this.height = 0;
      this.palette = ["#FFD166", "#FFF3C4", "#FFE08A", "#FF9F43", "#FFF8EA"];
      this.resizeHandler = () => this.resize();
    }

    start() {
      if (!this.canvas || !this.ctx || prefersReducedMotion()) return;
      if (this.running) return;
      this.running = true;
      this.resize();
      this.seedStars();
      window.addEventListener("resize", this.resizeHandler, { passive: true });
      if (this.fireworksEnabled) {
        this.spawnFirework();
        this.fireworkTimer = setInterval(() => {
          if (!document.hidden && this.running) this.spawnFirework();
        }, 2600);
      }
      const loop = () => {
        if (!this.running) return;
        this.tick();
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    }

    stop() {
      this.running = false;
      if (this.rafId) cancelAnimationFrame(this.rafId);
      if (this.fireworkTimer) clearInterval(this.fireworkTimer);
      this.rafId = null;
      this.fireworkTimer = null;
      this.sparks = [];
      window.removeEventListener("resize", this.resizeHandler);
      if (this.ctx) this.ctx.clearRect(0, 0, this.width, this.height);
    }

    resize() {
      if (!this.canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = this.canvas.parentElement?.getBoundingClientRect() || {
        width: window.innerWidth,
        height: window.innerHeight,
      };
      this.width = Math.max(rect.width, 1);
      this.height = Math.max(rect.height, 1);
      this.canvas.width = Math.round(this.width * dpr);
      this.canvas.height = Math.round(this.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    seedStars() {
      const count = Math.min(68, Math.max(24, Math.round((this.width * this.height) / 18000)));
      this.stars = Array.from({ length: count }, () => ({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        r: 0.9 + Math.random() * 2.1,
        phase: Math.random() * Math.PI * 2,
        twinkle: 0.018 + Math.random() * 0.028,
        driftY: -(0.08 + Math.random() * 0.2),
        color: Math.random() > 0.35 ? "255, 214, 112" : "255, 248, 232",
      }));
    }

    spawnFirework() {
      const cx = this.width * (0.12 + Math.random() * 0.76);
      const cy = this.height * (0.12 + Math.random() * 0.34);
      const color = this.palette[Math.floor(Math.random() * this.palette.length)];
      for (let i = 0; i < 24; i++) {
        const angle = (Math.PI * 2 * i) / 24 + (Math.random() - 0.5) * 0.14;
        const speed = 1.4 + Math.random() * 2.3;
        this.sparks.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color,
          life: 1,
          decay: 0.014 + Math.random() * 0.01,
          r: 1.5 + Math.random() * 1.4,
        });
      }
    }

    tick() {
      if (document.hidden) return;
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.width, this.height);

      for (const s of this.stars) {
        s.phase += s.twinkle;
        s.y += s.driftY;
        if (s.y < -6) {
          s.y = this.height + 6;
          s.x = Math.random() * this.width;
        }
        const alpha = 0.25 + 0.55 * ((Math.sin(s.phase) + 1) / 2);
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${s.color}, ${alpha})`;
        ctx.fill();
      }

      const nextSparks = [];
      for (const sp of this.sparks) {
        sp.vx *= 0.975;
        sp.vy = sp.vy * 0.975 + 0.032;
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.life -= sp.decay;
        if (sp.life <= 0) continue;
        nextSparks.push(sp);
        ctx.save();
        ctx.globalAlpha = Math.max(0, sp.life);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
        ctx.fillStyle = sp.color;
        ctx.fill();
        ctx.restore();
      }
      this.sparks = nextSparks;
    }
  }

  /* ---------------- Confetti & Custom Reveal Effects Canvas ---------------- */
  class ConfettiEngine {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext("2d") : null;
      this.particles = [];
      this.rafId = null;
      this.colors = ["#FFD166", "#FFF8EA", "#F5B63B", "#FFE08A", "#FF5DA2", "#FFFFFF"];
    }

    resize() {
      if (!this.canvas || !this.ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.round(this.width * dpr);
      this.canvas.height = Math.round(this.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    burst({
      x = 0.5,
      y = 0.35,
      count = 65,
      spread = 110,
      power = 13,
      colors = null,
      glyph = null,
      gravity = 0.24,
      full360 = false,
    } = {}) {
      if (!this.ctx || prefersReducedMotion()) return;
      this.resize();
      const palette = colors || this.colors;
      const originX = x <= 1 ? x * this.width : x;
      const originY = y <= 1 ? y * this.height : y;
      const spreadRad = (spread * Math.PI) / 180;

      for (let i = 0; i < count; i++) {
        const angle = full360
          ? (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.16
          : -Math.PI / 2 + (Math.random() - 0.5) * spreadRad;
        const speed = power * (0.45 + Math.random() * 0.85);
        this.particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - (full360 ? 0 : Math.random() * 2),
          w: 6 + Math.random() * 6,
          h: 4 + Math.random() * 8,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.26,
          color: palette[i % palette.length],
          shape: glyph ? "glyph" : i % 5 === 0 ? "circle" : "rect",
          glyph,
          life: 1,
          decay: 0.008 + Math.random() * 0.008,
          gravity: gravity + Math.random() * 0.06,
          drag: full360 ? 0.968 : 0.985,
        });
      }

      if (!this.rafId) this.loop();
    }

    playRevealEffect(effect = "confetti") {
      if (prefersReducedMotion()) return;
      switch (effect) {
        case "gold_rain": {
          const gold = ["#FFE8A3", "#FFD166", "#F5B63B", "#FFF8EA", "#E69D1C"];
          for (let i = 0; i < 4; i++) {
            setTimeout(() => {
              this.burst({
                x: 0.15 + i * 0.23,
                y: 0.04,
                count: 28,
                spread: 75,
                power: 6,
                colors: gold,
                gravity: 0.28,
              });
            }, i * 110);
          }
          break;
        }
        case "fireworks": {
          const pal = ["#FFD166", "#FF5DA2", "#38BDF8", "#FFF8EA", "#A78BFA"];
          this.burst({ x: 0.28, y: 0.28, count: 42, power: 11, colors: pal, full360: true, gravity: 0.14 });
          setTimeout(() => this.burst({ x: 0.72, y: 0.25, count: 42, power: 11, colors: pal, full360: true, gravity: 0.14 }), 200);
          setTimeout(() => this.burst({ x: 0.5, y: 0.2, count: 52, power: 12, colors: pal, full360: true, gravity: 0.14 }), 420);
          break;
        }
        case "hearts": {
          this.burst({ x: 0.5, y: 0.45, count: 26, spread: 130, power: 12, glyph: "💖", gravity: 0.18 });
          setTimeout(() => this.burst({ x: 0.5, y: 0.42, count: 16, spread: 110, power: 10, glyph: "✨", gravity: 0.15 }), 180);
          break;
        }
        case "neon": {
          const neon = ["#38BDF8", "#FF5DA2", "#A855F7", "#22D3EE", "#FACC15"];
          this.burst({ x: 0.3, y: 0.42, count: 48, spread: 90, power: 15, colors: neon });
          this.burst({ x: 0.7, y: 0.42, count: 48, spread: 90, power: 15, colors: neon });
          break;
        }
        default:
          this.burst({ x: 0.5, y: 0.44, count: 76, spread: 115, power: 14 });
      }
    }

    celebrate() {
      if (prefersReducedMotion()) return;
      this.burst({ x: 0.2, y: 0.45, count: 55, spread: 80, power: 15 });
      this.burst({ x: 0.8, y: 0.45, count: 55, spread: 80, power: 15 });
      setTimeout(() => this.burst({ x: 0.5, y: 0.3, count: 80, spread: 130, power: 14 }), 220);
    }

    loop() {
      if (!this.ctx) return;
      this.ctx.clearRect(0, 0, this.width, this.height);
      const next = [];
      for (const p of this.particles) {
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        p.life -= p.decay;
        if (p.life <= 0 || p.y > this.height + 40) continue;
        next.push(p);

        this.ctx.save();
        this.ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        this.ctx.translate(p.x, p.y);
        if (p.shape === "glyph") {
          this.ctx.font = "22px sans-serif";
          this.ctx.textAlign = "center";
          this.ctx.textBaseline = "middle";
          this.ctx.fillText(p.glyph, 0, 0);
        } else {
          this.ctx.rotate(p.rot);
          this.ctx.fillStyle = p.color;
          if (p.shape === "circle") {
            this.ctx.beginPath();
            this.ctx.arc(0, 0, p.w * 0.42, 0, Math.PI * 2);
            this.ctx.fill();
          } else {
            this.ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.cos(p.rot * 2));
          }
        }
        this.ctx.restore();
      }
      this.particles = next;
      if (this.particles.length > 0) {
        this.rafId = requestAnimationFrame(() => this.loop());
      } else {
        this.ctx.clearRect(0, 0, this.width, this.height);
        this.rafId = null;
      }
    }
  }

  /* ---------------- Ambient Rooftop Sky Fireworks Canvas ---------------- */
  class RooftopFireworksEngine {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext("2d") : null;
      this.shells = [];
      this.sparks = [];
      this.rafId = null;
      this.ambientTimer = null;
      this.width = 0;
      this.height = 0;
      if (this.canvas) {
        this.resize();
        window.addEventListener("resize", () => this.resize());
        this.startAmbient();
      }
    }

    resize() {
      if (!this.canvas) return;
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = rect.width;
      this.height = rect.height;
      this.canvas.width = Math.round(rect.width * dpr);
      this.canvas.height = Math.round(rect.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    startAmbient() {
      if (this.ambientTimer || prefersReducedMotion()) return;
      const fire = () => {
        if (!document.hidden && this.width > 100) this.launch(1);
        this.ambientTimer = setTimeout(fire, 2600 + Math.random() * 2400);
      };
      this.ambientTimer = setTimeout(fire, 1200);
    }

    launch(count = 1) {
      if (!this.ctx || prefersReducedMotion()) return;
      if (this.width < 50) this.resize();
      const palettes = [
        ["#FFD166", "#FFF5CC", "#F59E0B"],
        ["#F472B6", "#FDE047", "#E879F9"],
        ["#38BDF8", "#A5F3FC", "#FFFFFF"],
        ["#C084FC", "#FDE68A", "#67E8F9"],
      ];
      for (let i = 0; i < count; i += 1) {
        const pal = palettes[Math.floor(Math.random() * palettes.length)];
        const tx = this.width * (0.14 + Math.random() * 0.72);
        const ty = this.height * (0.14 + Math.random() * 0.28);
        this.shells.push({
          x: tx + (Math.random() - 0.5) * 40,
          y: this.height * 0.62,
          vx: (Math.random() - 0.5) * 0.6,
          vy: -((this.height * 0.62 - ty) / 26),
          ty,
          color: pal[0],
          pal,
        });
      }
      if (!this.rafId) this.loop();
    }

    explode(sh) {
      const n = 26;
      for (let i = 0; i < n; i += 1) {
        const ang = (Math.PI * 2 * i) / n + Math.random() * 0.14;
        const spd = 1.4 + Math.random() * 2.2;
        this.sparks.push({
          x: sh.x,
          y: sh.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          color: sh.pal[i % sh.pal.length],
          life: 1,
          decay: 0.018 + Math.random() * 0.014,
          r: 1.5 + Math.random() * 1.4,
        });
      }
    }

    loop() {
      if (!this.ctx) return;
      this.ctx.clearRect(0, 0, this.width, this.height);
      const nextShells = [];
      for (const sh of this.shells) {
        sh.x += sh.vx;
        sh.y += sh.vy;
        sh.vy *= 0.96;
        this.ctx.fillStyle = sh.color;
        this.ctx.beginPath();
        this.ctx.arc(sh.x, sh.y, 2.2, 0, Math.PI * 2);
        this.ctx.fill();
        if (sh.y <= sh.ty || sh.vy > -0.7) this.explode(sh);
        else nextShells.push(sh);
      }
      this.shells = nextShells;

      const nextSparks = [];
      for (const sp of this.sparks) {
        sp.vx *= 0.96;
        sp.vy = sp.vy * 0.96 + 0.032;
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.life -= sp.decay;
        if (sp.life <= 0) continue;
        nextSparks.push(sp);
        this.ctx.globalAlpha = Math.max(0, sp.life);
        this.ctx.fillStyle = sp.color;
        this.ctx.beginPath();
        this.ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
        this.ctx.fill();
      }
      this.ctx.globalAlpha = 1;
      this.sparks = nextSparks;

      if (this.shells.length > 0 || this.sparks.length > 0) {
        this.rafId = requestAnimationFrame(() => this.loop());
      } else {
        this.ctx.clearRect(0, 0, this.width, this.height);
        this.rafId = null;
      }
    }
  }

  /* ---------------- Web Audio Party Sound Engine + Bundled Mixkit Reaction SFX ---------------- */
  const REACTION_SFX_MAP = {
    "🎉": { url: "/assets/sfx/confetti.mp3", vol: 0.58 },
    confetti: { url: "/assets/sfx/confetti.mp3", vol: 0.58 },
    "🔥": { url: "/assets/sfx/fire.mp3", vol: 0.55 },
    fire: { url: "/assets/sfx/fire.mp3", vol: 0.55 },
    "🥂": { url: "/assets/sfx/cheers.mp3", vol: 0.62 },
    cheers: { url: "/assets/sfx/cheers.mp3", vol: 0.62 },
    "✨": { url: "/assets/sfx/sparkle.mp3", vol: 0.56 },
    sparkle: { url: "/assets/sfx/sparkle.mp3", vol: 0.56 },
    "😂": { url: "/assets/sfx/laugh.mp3", vol: 0.58 },
    laugh: { url: "/assets/sfx/laugh.mp3", vol: 0.58 },
    "🎆": { url: "/assets/sfx/firework.mp3", vol: 0.62 },
    firework: { url: "/assets/sfx/firework.mp3", vol: 0.62 },
    "💬": { url: "/assets/sfx/chat.mp3", vol: 0.48 },
    chat: { url: "/assets/sfx/chat.mp3", vol: 0.48 },
    "I'm ready! ✅": { url: "/assets/sfx/speech-ready.mp3", vol: 0.56 },
    "Hurry up! ⏰": { url: "/assets/sfx/speech-hurry.mp3", vol: 0.52 },
    "Don't peek! 👀": { url: "/assets/sfx/speech-peek.mp3", vol: 0.56 },
    "Happy 2027! 🥂": { url: "/assets/sfx/speech-happy2027.mp3", vol: 0.56 },
    "Love your chit! ✨": { url: "/assets/sfx/speech-lovechit.mp3", vol: 0.56 },
  };

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.sfxCache = new Map();
      const saved = localStorage.getItem("new_year_chit_sound");
      this.enabled = saved === null ? true : saved === "on";
      this.ambienceOn = false;
      this.ambienceTimer = null;
      this.ambienceStep = 0;
    }

    _playSfxFile(key, fallbackFn) {
      if (!this.enabled) return;
      const spec = REACTION_SFX_MAP[key];
      if (!spec || typeof Audio === "undefined") {
        if (fallbackFn) fallbackFn();
        return;
      }
      try {
        let base = this.sfxCache.get(spec.url);
        if (!base) {
          base = new Audio(spec.url);
          base.preload = "auto";
          this.sfxCache.set(spec.url, base);
        }
        const player = base.cloneNode(true);
        player.volume = spec.vol;
        const p = player.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => {
            if (fallbackFn) fallbackFn();
          });
        }
      } catch {
        if (fallbackFn) fallbackFn();
      }
    }

    playReaction(emojiOrKey) {
      this._playSfxFile(emojiOrKey, () => this.playPop());
    }

    playChatPop() {
      this._playSfxFile("chat", () => this.playPop());
    }

    playSpeech(text) {
      this._playSfxFile(text, () => this._playSpeechFallback(text));
    }

    _playSpeechFallback(text) {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      switch (text) {
        case "I'm ready! ✅":
          this._bell(ctx, 587.33, now, 0.16, 0.06);
          this._bell(ctx, 880.0, now + 0.08, 0.28, 0.07);
          break;
        case "Hurry up! ⏰":
          [0, 0.09, 0.18].forEach((d) => this._bell(ctx, 1174.66, now + d, 0.07, 0.055));
          break;
        case "Don't peek! 👀": {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(520, now);
          osc.frequency.exponentialRampToValueAtTime(240, now + 0.14);
          osc.frequency.exponentialRampToValueAtTime(420, now + 0.26);
          gain.gain.setValueAtTime(0.06, now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.3);
          break;
        }
        case "Happy 2027! 🥂":
          this.playCelebration();
          break;
        case "Love your chit! ✨":
          [659.25, 830.61, 987.77, 1318.5].forEach((n, i) => this._bell(ctx, n, now + i * 0.055, 0.38, 0.05));
          break;
        default:
          this.playPop();
      }
    }

    preloadReactions() {
      if (typeof Audio === "undefined") return;
      const seen = new Set();
      Object.values(REACTION_SFX_MAP).forEach((spec) => {
        if (seen.has(spec.url) || this.sfxCache.has(spec.url)) return;
        seen.add(spec.url);
        try {
          const a = new Audio(spec.url);
          a.preload = "auto";
          this.sfxCache.set(spec.url, a);
        } catch { /* ignore */ }
      });
    }

    isAmbienceEnabled() { return this.ambienceOn; }

    toggleAmbience() {
      this.ambienceOn = !this.ambienceOn;
      if (this.ambienceOn) {
        this.setEnabled(true);
        this._startAmbienceLoop();
      } else {
        clearTimeout(this.ambienceTimer);
        this.ambienceTimer = null;
      }
      return this.ambienceOn;
    }

    _startAmbienceLoop() {
      clearTimeout(this.ambienceTimer);
      if (!this.ambienceOn) return;
      const notes = [523.25, 659.25, 783.99, 987.77, 1046.5, 783.99, 659.25, 587.33];
      const tick = () => {
        if (!this.ambienceOn || !this.enabled) {
          this.ambienceTimer = null;
          return;
        }
        const ctx = this.unlock();
        if (ctx && !document.hidden) {
          const freq = notes[this.ambienceStep % notes.length];
          this.ambienceStep += 1;
          this._bell(ctx, freq, ctx.currentTime, 2.2, 0.022);
          if (this.ambienceStep % 4 === 1) {
            this._bell(ctx, freq * 0.5, ctx.currentTime, 2.8, 0.018);
          }
        }
        this.ambienceTimer = setTimeout(tick, 1350);
      };
      tick();
    }

    isEnabled() { return this.enabled; }

    setEnabled(val) {
      this.enabled = Boolean(val);
      localStorage.setItem("new_year_chit_sound", this.enabled ? "on" : "off");
      if (this.enabled) this.unlock();
    }

    toggle() {
      this.setEnabled(!this.enabled);
      return this.enabled;
    }

    unlock() {
      if (!this.enabled) return null;
      this.preloadReactions();
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return this.ctx;
    }

    playPartyHorn() {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      const hornGain = ctx.createGain();
      hornGain.gain.setValueAtTime(0.0001, now);
      hornGain.gain.exponentialRampToValueAtTime(0.075, now + 0.025);
      hornGain.gain.exponentialRampToValueAtTime(0.045, now + 0.16);
      hornGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1450, now);
      filter.frequency.exponentialRampToValueAtTime(2200, now + 0.14);
      filter.frequency.exponentialRampToValueAtTime(900, now + 0.34);
      filter.connect(hornGain);
      hornGain.connect(ctx.destination);
      for (const freq of [392, 587.33]) {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq * 0.96, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.04, now + 0.09);
        osc.frequency.exponentialRampToValueAtTime(freq, now + 0.3);
        osc.connect(filter);
        osc.start(now);
        osc.stop(now + 0.36);
      }
      this._bell(ctx, 1046.5, now + 0.12, 0.28, 0.045);
      this._bell(ctx, 1318.5, now + 0.2, 0.32, 0.04);
    }

    playChitDrop() {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.09);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    playPop() {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.07);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    }

    playTick(num) {
      const ctx = this.unlock();
      if (!ctx) return;
      const pitchMap = { 3: 440, 2: 523.25, 1: 659.25 };
      this._bell(ctx, pitchMap[num] || 523.25, ctx.currentTime, 0.22, 0.075);
    }

    playDrawFanfare() {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((n, i) =>
        this._bell(ctx, n, now + i * 0.085, 0.45, 0.06)
      );
    }

    playPaperUnwrap() {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      const bufferSize = Math.floor(ctx.sampleRate * 0.16);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(2400, now);
      bp.Q.setValueAtTime(1.1, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.055, now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(ctx.destination);
      noise.start(now);
      this._bell(ctx, 659.25, now + 0.09, 0.6, 0.055);
      this._bell(ctx, 880.0, now + 0.15, 0.65, 0.05);
      this._bell(ctx, 1318.5, now + 0.22, 0.85, 0.04);
    }

    playCelebration() {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((n, i) =>
        this._bell(ctx, n, now + i * 0.075, 0.85, 0.055)
      );
    }

    _bell(ctx, freq, startTime, duration, peak = 0.06) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, startTime);
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.exponentialRampToValueAtTime(peak, startTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    }
  }

  window.NewYearFX = { SparkleEngine, ConfettiEngine, RooftopFireworksEngine, SoundEngine };
})();
