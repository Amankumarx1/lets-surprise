/* Let's Surprise — Interactive Landing Page (Gift Pop, Parallax, Rooftop Demo, Scratch Demo, Cast, Zero-Self-Match & Scroll UX) */
(() => {
  const prefersReduced = () =>
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const FORTUNES = [
    "✨ 2027 forecast: Spontaneous trips & unforgettable laughs!",
    "🥂 Someone in your circle is about to surprise you big time!",
    "🎆 Plot twist: The best memory of 2027 starts with a folded chit!",
    "🌟 Good vibes only — zero self-matches, 100% mystery!",
    "🎁 Tip: Draw a silly doodle on your chit before dropping it in!",
    "💫 Midnight luck unlocked — your guess accuracy just leveled up!",
  ];

  const DEMO_FRIENDS = [
    { id: "d1", display_name: "Aman", avatar_color: "#F5B73B", is_host: true, is_ready: true, chit_style: { avatar_style: "3d-arjun", bg_color: "#FFF8EA", accent_color: "#D99622", seal_color: "#F5B63B" } },
    { id: "d2", display_name: "Mia", avatar_color: "#E04B96", is_host: false, is_ready: true, chit_style: { avatar_style: "3d-mia", bg_color: "#FFE5F1", accent_color: "#E04B96", seal_color: "#E04B96" } },
    { id: "d3", display_name: "Kabir", avatar_color: "#2AA9E0", is_host: false, is_ready: true, chit_style: { avatar_style: "3d-kabir", bg_color: "#E0F2FE", accent_color: "#0284C7", seal_color: "#0284C7" } },
    { id: "d4", display_name: "Zoya", avatar_color: "#8B5CF6", is_host: false, is_ready: false, chit_style: { avatar_style: "3d-zoya", bg_color: "#EDE9FE", accent_color: "#7C3AED", seal_color: "#7C3AED" } },
    { id: "d5", display_name: "Tara", avatar_color: "#10B981", is_host: false, is_ready: true, chit_style: { avatar_style: "3d-tara", bg_color: "#DCFCE7", accent_color: "#10B981", seal_color: "#10B981" } },
    { id: "d6", display_name: "Maya", avatar_color: "#F97316", is_host: false, is_ready: false, chit_style: { avatar_style: "3d-mia-teal", bg_color: "#FFEDD5", accent_color: "#F97316", seal_color: "#F97316" } },
    { id: "d7", display_name: "Riya", avatar_color: "#3B82F6", is_host: false, is_ready: true, chit_style: { avatar_style: "3d-tara-emerald", bg_color: "#DBEAFE", accent_color: "#3B82F6", seal_color: "#3B82F6" } },
    { id: "d8", display_name: "Nisha", avatar_color: "#EC4899", is_host: false, is_ready: true, chit_style: { avatar_style: "3d-tara-plum", bg_color: "#FAE8FF", accent_color: "#C026D3", seal_color: "#C026D3" } },
  ];

  const CAST_ITEMS = [
    { slug: "3d-arjun", name: "Arjun", img: "/assets/char-arjun.webp", vibe: "Classic Host" },
    { slug: "3d-mia", name: "Mia", img: "/assets/char-mia.webp", vibe: "Cozy Spark" },
    { slug: "3d-kabir", name: "Kabir", img: "/assets/char-kabir.webp", vibe: "Party Starter" },
    { slug: "3d-zoya", name: "Zoya", img: "/assets/char-zoya.webp", vibe: "Warm Wish" },
    { slug: "3d-tara", name: "Tara", img: "/assets/char-tara.webp", vibe: "Mystery Pro" },
    { slug: "3d-mia-teal", name: "Maya", img: "/assets/char-mia-teal.webp", vibe: "Midnight Teal" },
    { slug: "3d-tara-emerald", name: "Riya", img: "/assets/char-tara-emerald.webp", vibe: "Lucky Mint" },
    { slug: "3d-tara-plum", name: "Nisha", img: "/assets/char-tara-plum.webp", vibe: "Royal Plum" },
  ];

  const $ = (id) => document.getElementById(id);

  /* ---------------- 1. Hero Live Countdown Strip ---------------- */
  function initHeroCountdown() {
    const strip = $("hero-midnight-countdown");
    if (!strip) return;
    const target = new Date("2027-01-01T00:00:00").getTime();
    const tick = () => {
      const diff = target - Date.now();
      if (diff <= 0) {
        strip.innerHTML = `<span class="hc-celebrate">🎆 Happy New Year 2027! Time to open your surprises!</span>`;
        return;
      }
      const d = Math.floor(diff / 86400000);
      const h = Math.floor((diff % 86400000) / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      const parts = d > 0
        ? [[d, "DAYS"], [h, "HRS"], [m, "MIN"], [s, "SEC"]]
        : [[h, "HRS"], [m, "MIN"], [s, "SEC"]];
      strip.innerHTML =
        `<span class="hc-label">⏳ Countdown to 2027</span>` +
        parts.map(([v, l]) => `<span class="hc-unit"><b>${String(v).padStart(2, "0")}</b><small>${l}</small></span>`).join("");
    };
    tick();
    setInterval(tick, 1000);
  }

  /* ---------------- 2. Clickable 2027 Gift Box + Fortunes ---------------- */
  function initClickableGift() {
    const btn = $("hero-gift-btn");
    const fortune = $("hero-fortune-pill");
    if (!btn) return;
    let fortuneIdx = 0;
    let hideTimer = null;
    btn.addEventListener("click", () => {
      btn.classList.remove("is-popping");
      void btn.offsetWidth;
      btn.classList.add("is-popping");
      window.NewYearSurpriseTestFX?.("fireworks");
      if (fortune) {
        fortune.textContent = FORTUNES[fortuneIdx % FORTUNES.length];
        fortuneIdx += 1;
        fortune.classList.remove("hidden");
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => fortune.classList.add("hidden"), 4500);
      }
    });
  }

  /* ---------------- 3. Hero Mouse Parallax & Sparkle Trail ---------------- */
  function initHeroParallax() {
    if (prefersReduced()) return;
    const hero = document.querySelector(".landing-hero");
    const gift = $("hero-gift-btn");
    const stars = Array.from(document.querySelectorAll(".hero-star"));
    const trailLayer = $("hero-trail-layer");
    if (!hero || !gift) return;
    let lastSpark = 0;

    hero.addEventListener("pointermove", (ev) => {
      const r = hero.getBoundingClientRect();
      const nx = (ev.clientX - r.left) / r.width - 0.5;
      const ny = (ev.clientY - r.top) / r.height - 0.5;
      gift.style.transform = `perspective(900px) rotateY(${(nx * 10).toFixed(2)}deg) rotateX(${(-ny * 8).toFixed(2)}deg) translate3d(${(nx * 14).toFixed(1)}px, ${(ny * 10).toFixed(1)}px, 0)`;
      stars.forEach((st, i) => {
        const factor = (i % 2 === 0 ? 1 : -1) * (10 + i * 4);
        st.style.transform = `translate(${(nx * factor).toFixed(1)}px, ${(ny * factor).toFixed(1)}px)`;
      });
      const now = performance.now();
      if (trailLayer && now - lastSpark > 55) {
        lastSpark = now;
        const dot = document.createElement("span");
        dot.className = "hero-trail-spark";
        dot.style.left = `${ev.clientX - r.left}px`;
        dot.style.top = `${ev.clientY - r.top}px`;
        dot.textContent = Math.random() > 0.45 ? "✦" : "·";
        trailLayer.appendChild(dot);
        setTimeout(() => dot.remove(), 700);
      }
    });

    hero.addEventListener("pointerleave", () => {
      gift.style.transform = "";
      stars.forEach((st) => { st.style.transform = ""; });
    });
  }

  /* ---------------- 4. Quick Inline Join Form ---------------- */
  function initQuickJoin() {
    const form = $("hero-quick-join-form");
    const inp = $("hero-quick-join-input");
    if (!form || !inp) return;
    inp.addEventListener("input", () => {
      inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9-]/g, "");
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const code = inp.value.trim().toUpperCase();
      document.dispatchEvent(new CustomEvent("lets-surprise:quick-join", { detail: { code } }));
    });
  }

  /* ---------------- 5. Interactive Mini 3D Rooftop Preview (1..8 Slider) ---------------- */
  function initRooftopPreview() {
    const mount = $("landing-rooftop-preview");
    const slider = $("landing-circle-slider");
    const label = $("landing-circle-count-label");
    if (!mount || !slider || !window.NewYearRooftopScene) return;

    const previewScene = window.NewYearRooftopScene.createRooftopScene(mount);
    const pillsLayer = mount.querySelector(".demo-seats-layer");

    const drawCount = (n) => {
      const subset = DEMO_FRIENDS.slice(0, n);
      if (label) label.textContent = `${n} ${n === 1 ? "friend" : "friends"} seated`;
      const pillCoords = previewScene.render(subset, { participant_id: "d1" }, (p) => {
        previewScene.showSpeechBubble(p.id, `Pick ${p.display_name} in Create! ✨`);
      });
      if (pillsLayer) {
        pillsLayer.replaceChildren();
        pillCoords.forEach(({ participant: p, xPct, yPct }) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = `seat-pill ${p.is_ready ? "is-ready" : ""} ${p.id === "d1" ? "is-me" : ""}`;
          b.style.setProperty("--sx", `${Math.max(8, Math.min(92, xPct)).toFixed(2)}%`);
          b.style.setProperty("--sy", `${Math.max(10, Math.min(94, yPct)).toFixed(2)}%`);
          const dot = document.createElement("span");
          dot.className = "seat-dot";
          dot.style.background = p.avatar_color;
          dot.textContent = p.is_host ? "★" : p.display_name[0];
          const nm = document.createElement("span");
          nm.className = "seat-name";
          nm.textContent = p.display_name;
          b.append(dot, nm);
          b.addEventListener("click", () => {
            document.dispatchEvent(new CustomEvent("lets-surprise:pick-avatar", { detail: { slug: p.chit_style.avatar_style } }));
          });
          pillsLayer.appendChild(b);
        });
      }
    };

    slider.addEventListener("input", () => {
      drawCount(Number(slider.value));
    });
    drawCount(Number(slider.value || 4));
  }

  /* ---------------- 6. Try-It-Now Gold-Foil Scratch Card Demo ---------------- */
  function initScratchDemo() {
    const canvas = $("demo-scratch-canvas");
    const resetBtn = $("btn-reset-demo-scratch");
    const statusEl = $("demo-scratch-status");
    if (!canvas) return;
    let done = false;

    const paintFoil = () => {
      done = false;
      canvas.classList.remove("fading");
      const rect = canvas.parentElement.getBoundingClientRect();
      const w = Math.max(Math.round(rect.width), 300);
      const h = Math.max(Math.round(rect.height), 190);
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, "#c9861b");
      grad.addColorStop(0.28, "#ffe7a3");
      grad.addColorStop(0.55, "#e6a82c");
      grad.addColorStop(0.8, "#fff2c2");
      grad.addColorStop(1, "#b87a14");
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "rgba(74, 34, 4, 0.78)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = '800 18px "Inter", sans-serif';
      ctx.fillText("✦ SCRATCH ME ✦", w / 2, h / 2 - 12);
      ctx.font = '700 13px "Inter", sans-serif';
      ctx.fillText("Drag across the gold foil", w / 2, h / 2 + 16);
      if (statusEl) statusEl.textContent = "Drag with mouse or thumb to test the tactile reveal!";

      let scratching = false;
      const scratchAt = (ev) => {
        if (done) return;
        const r = canvas.getBoundingClientRect();
        const x = ((ev.clientX - r.left) / r.width) * w;
        const y = ((ev.clientY - r.top) / r.height) * h;
        ctx.globalCompositeOperation = "destination-out";
        ctx.beginPath();
        ctx.arc(x, y, 28, 0, Math.PI * 2);
        ctx.fill();
      };
      const checkCleared = () => {
        if (done) return;
        const data = ctx.getImageData(0, 0, w, h).data;
        let cleared = 0, total = 0;
        for (let i = 3; i < data.length; i += 40) {
          total += 1;
          if (data[i] < 100) cleared += 1;
        }
        if (total > 0 && cleared / total >= 0.34) {
          done = true;
          canvas.classList.add("fading");
          window.NewYearSurpriseTestFX?.("gold_rain");
          if (statusEl) statusEl.textContent = "🎉 Unwrapped! That's exactly how every friend opens their chit.";
        }
      };

      canvas.onpointerdown = (ev) => {
        ev.preventDefault();
        canvas.setPointerCapture(ev.pointerId);
        scratching = true;
        scratchAt(ev);
      };
      canvas.onpointermove = (ev) => { if (scratching) scratchAt(ev); };
      canvas.onpointerup = () => { scratching = false; checkCleared(); };
      canvas.onpointercancel = () => { scratching = false; checkCleared(); };
    };

    resetBtn?.addEventListener("click", paintFoil);
    // Paint immediately & once layout settles
    paintFoil();
    setTimeout(paintFoil, 350);
  }

  /* ---------------- 7. Meet the 3D Cast Showcase Strip ---------------- */
  function initCastStrip() {
    const mount = $("landing-cast-strip");
    if (!mount) return;
    mount.replaceChildren();
    CAST_ITEMS.forEach((c) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "cast-card";
      card.title = `Start a circle as ${c.name}`;
      const imgWrap = document.createElement("div");
      imgWrap.className = "cast-img-wrap";
      const img = document.createElement("img");
      img.src = c.img;
      img.alt = c.name;
      img.loading = "lazy";
      imgWrap.appendChild(img);
      const name = document.createElement("strong");
      name.textContent = c.name;
      const vibe = document.createElement("span");
      vibe.textContent = c.vibe;
      card.append(imgWrap, name, vibe);
      card.addEventListener("click", () => {
        document.dispatchEvent(new CustomEvent("lets-surprise:pick-avatar", { detail: { slug: c.slug } }));
      });
      mount.appendChild(card);
    });
  }

  /* ---------------- 8. Live Zero-Self-Match Visualizer ---------------- */
  function initDerangementDemo() {
    const mount = $("derangement-demo-svg");
    const btn = $("btn-shuffle-demo");
    const note = $("derangement-demo-note");
    if (!mount || !btn) return;

    const people = [
      { name: "Aman", color: "#F5B73B", x: 130, y: 42 },
      { name: "Mia", color: "#E04B96", x: 218, y: 120 },
      { name: "Kabir", color: "#2AA9E0", x: 130, y: 198 },
      { name: "Zoya", color: "#8B5CF6", x: 42, y: 120 },
    ];
    let draws = 0;

    const randomDerangement = (n) => {
      const arr = Array.from({ length: n }, (_, i) => i);
      for (let t = 0; t < 200; t += 1) {
        const copy = [...arr];
        for (let i = n - 1; i > 0; i -= 1) {
          const j = Math.floor(Math.random() * (i + 1));
          [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        if (copy.every((v, i) => v !== i)) return copy;
      }
      return [1, 2, 3, 0];
    };

    const render = () => {
      const perm = randomDerangement(people.length);
      draws += 1;
      const arrows = perm.map((j, i) => {
        const a = people[i], b = people[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const nx = -dy / dist, ny = dx / dist;
        const mx = (a.x + b.x) / 2 + nx * Math.min(24, dist * 0.18);
        const my = (a.y + b.y) / 2 + ny * Math.min(24, dist * 0.18);
        const sdx = mx - a.x, sdy = my - a.y, sl = Math.hypot(sdx, sdy) || 1;
        const edx = b.x - mx, edy = b.y - my, el = Math.hypot(edx, edy) || 1;
        const sx = a.x + (sdx / sl) * 24, sy = a.y + (sdy / sl) * 24;
        const ex = b.x - (edx / el) * 25, ey = b.y - (edy / el) * 25;
        return `<path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none" stroke="#ffd166" stroke-width="2.4" marker-end="url(#demoArr)" class="demo-arrow-path" />`;
      }).join("");
      const nodes = people.map((p) => `
        <g transform="translate(${p.x}, ${p.y})">
          <circle r="21" fill="${p.color}" stroke="#fff8ea" stroke-width="2.2" />
          <text text-anchor="middle" dy="5" fill="#2c1015" font-weight="800" font-size="11" font-family="Inter,sans-serif">${p.name}</text>
        </g>`).join("");
      mount.innerHTML = `
        <svg viewBox="0 0 260 240" role="img" aria-label="Sample valid draw with zero self-matches">
          <defs>
            <marker id="demoArr" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
              <path d="M0,0 L0,6 L7,3 z" fill="#ffd166" />
            </marker>
          </defs>
          ${arrows}${nodes}
        </svg>`;
      if (note) note.textContent = `Draw #${draws}: ${people.map((p, i) => `${p.name}→${people[perm[i]].name}`).join(" · ")} (0 self-matches!)`;
    };

    btn.addEventListener("click", render);
    render();
  }

  /* ---------------- 9. Scroll Reveals & Sticky Bottom Bar ---------------- */
  function initScrollEnhancements() {
    const revealTargets = Array.from(document.querySelectorAll(".reveal-on-scroll"));
    if ("IntersectionObserver" in window && !prefersReduced()) {
      const obs = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add("is-revealed");
            obs.unobserve(en.target);
          }
        });
      }, { threshold: 0.14 });
      revealTargets.forEach((el) => obs.observe(el));
    } else {
      revealTargets.forEach((el) => el.classList.add("is-revealed"));
    }

    const sticky = $("sticky-landing-cta");
    const hero = document.querySelector(".landing-hero");
    if (sticky && hero && "IntersectionObserver" in window) {
      const viewLanding = $("view-landing");
      const heroObs = new IntersectionObserver((entries) => {
        const visibleOnLanding = viewLanding && !viewLanding.classList.contains("hidden");
        const pastHero = !entries[0].isIntersecting;
        sticky.classList.toggle("is-visible", Boolean(visibleOnLanding && pastHero));
      }, { threshold: 0.12 });
      heroObs.observe(hero);
    }
  }

  function boot() {
    initHeroCountdown();
    initClickableGift();
    initHeroParallax();
    initQuickJoin();
    initRooftopPreview();
    initScratchDemo();
    initCastStrip();
    initDerangementDemo();
    initScrollEnhancements();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
