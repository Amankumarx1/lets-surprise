/* Let's Surprise — Client Application, Realtime Hub, Bowl Pick, Scratch-Off & Finale */
(() => {
  const STORAGE_SESSIONS = "new_year_chit_sessions_v1";
  const STORAGE_RECORDS = "lets_surprise_records_v1";

  const FX = window.NewYearFX;
  const StudioAPI = window.NewYearChitStudio;
  const RooftopSceneAPI = window.NewYearRooftopScene;
  const sound = new FX.SoundEngine();
  const confetti = new FX.ConfettiEngine(document.getElementById("confetti-canvas"));
  const sparklesLanding = new FX.SparkleEngine(document.getElementById("sparkle-canvas-landing"), { fireworks: true });
  const sparklesReveal = new FX.SparkleEngine(document.getElementById("sparkle-canvas-reveal"), { fireworks: true });
  const lobbyStageEl = document.getElementById("lobby-scene-stage");
  const rooftopScene = RooftopSceneAPI && lobbyStageEl ? RooftopSceneAPI.createRooftopScene(lobbyStageEl) : null;

  window.NewYearSurpriseTestFX = (effect) => {
    sound.playPop();
    confetti.playRevealEffect(effect);
  };

  let createStudio = null;
  let joinStudio = null;
  let editStudio = null;

  const state = {
    room: null,
    sessionToken: null,
    assignment: null,
    chitOpen: false,
    scratching: false,
    scratchDone: false,
    receivedNoteOpen: false,
    chatOpen: false,
    chatMessages: [],
    chatLastId: 0,
    chatUnread: 0,
    finale: null,
    ws: null,
    wsPingTimer: null,
    wsReconnectTimer: null,
    pollTimer: null,
    wsReconnectAttempts: 0,
    activeRoomCode: null,
    countdownActive: false,
    midnightTimer: null,
    midnightCelebrated: false,
    lastFocusBeforeModal: null,
    previewAbort: null,
  };

  const BOWL_CHIT_SLOTS = [
    { x: 26, y: 38, r: -16 },
    { x: 40, y: 39, r: 12 },
    { x: 54, y: 38, r: -8 },
    { x: 67, y: 39, r: 16 },
    { x: 75, y: 34, r: -18 },
    { x: 32, y: 33, r: 22 },
    { x: 47, y: 33, r: -14 },
    { x: 61, y: 34, r: 9 },
  ];

  /* ---------------- Local Session Storage ---------------- */
  function readSessions() {
    try { return JSON.parse(localStorage.getItem(STORAGE_SESSIONS) || "{}"); } catch { return {}; }
  }

  function saveSession(code, payload) {
    const map = readSessions();
    map[code.toUpperCase()] = { ...payload, code: code.toUpperCase(), updatedAt: new Date().toISOString() };
    localStorage.setItem(STORAGE_SESSIONS, JSON.stringify(map));
  }

  function getSession(code) { return readSessions()[code.toUpperCase()] || null; }

  /* ---------------- Local Storage Player Game Records ---------------- */
  function readRecords() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_RECORDS) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch { return {}; }
  }

  function writeRecords(map) {
    try { localStorage.setItem(STORAGE_RECORDS, JSON.stringify(map)); } catch { /* quota */ }
    syncRecordsBadges();
  }

  function recordKeyFor(code, roundNumber = 1) {
    return `${String(code || "").toUpperCase()}#R${Math.max(1, Number(roundNumber) || 1)}`;
  }

  function upsertGameRecord(room, patch = {}) {
    if (!room?.code) return;
    const rn = Math.max(1, Number(room.round_number || patch.roundNumber || 1));
    const key = recordKeyFor(room.code, rn);
    const map = readRecords();
    const prev = map[key] || {};
    const me = room.me || {};
    const savedSess = getSession(room.code) || {};
    const st = StudioAPI.normalizeStyle(me.chit_style || prev.myChitStyle);
    const now = new Date().toISOString();

    map[key] = {
      ...prev,
      key,
      roomCode: room.code.toUpperCase(),
      roomName: room.name || prev.roomName || room.code,
      roundNumber: rn,
      role: me.is_host ? "host" : (prev.role || "participant"),
      myName: me.display_name || savedSess.displayName || prev.myName || "Player",
      myAvatarColor: me.avatar_color || prev.myAvatarColor || "#FFD166",
      myAvatarStyle: st.avatar_style || prev.myAvatarStyle || "3d-arjun",
      myAvatarSeed: st.avatar_seed || prev.myAvatarSeed || "",
      participantCount: room.participant_count ?? prev.participantCount ?? 0,
      status: room.finale_revealed ? "finale" : (room.status || prev.status || "lobby"),
      recoveryPin: savedSess.recoveryPin || prev.recoveryPin || null,
      playedAt: prev.playedAt || now,
      updatedAt: now,
      ...patch,
    };
    writeRecords(map);
  }

  function recordAssignmentSnapshot(room, assign) {
    if (!room || !assign) return;
    const patch = {};
    if (assign.has_revealed && assign.recipient) {
      patch.pickedName = assign.recipient.display_name;
      patch.pickedAvatarColor = assign.recipient.avatar_color || "#FFD166";
      patch.revealedAt = assign.revealed_at || new Date().toISOString();
    }
    if (assign.my_guess_id) {
      patch.myGuessId = assign.my_guess_id;
      const gName = (room.participants || []).find((p) => p.id === assign.my_guess_id)?.display_name;
      if (gName) patch.myGuessName = gName;
    }
    if (assign.my_note) patch.myNoteSent = assign.my_note;
    if (assign.received_note) {
      patch.receivedNote = assign.received_note;
      patch.receivedNoteFrom = assign.received_note_from_name || "Secret Friend";
    }
    upsertGameRecord(room, patch);
  }

  function recordFinaleSnapshot(room, finaleData) {
    if (!room || !finaleData?.pairings?.length) return;
    const myId = room.me?.participant_id;
    const myGuessRow = (finaleData.guesses || []).find((g) => g.participant_id === myId);
    const patch = {
      status: "finale",
      winners: finaleData.winners || [],
      pairings: finaleData.pairings.map((p) => ({
        giver: p.giver.display_name,
        receiver: p.receiver.display_name,
      })),
    };
    if (myGuessRow) {
      patch.myGuessName = myGuessRow.guessed_giver_name || patch.myGuessName;
      patch.actualGiverName = myGuessRow.actual_giver_name || null;
      patch.guessedCorrectly = myGuessRow.guessed_giver_id ? Boolean(myGuessRow.guessed_correctly) : null;
    }
    upsertGameRecord(room, patch);
  }

  function syncRecordsBadges() {
    const count = Object.keys(readRecords()).length;
    document.querySelectorAll(".records-badge").forEach((el) => {
      el.textContent = String(count);
      el.classList.toggle("hidden", count === 0);
    });
  }

  function formatShortDate(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch { return ""; }
  }

  function openRecordsModal() {
    const list = Object.values(readRecords()).sort((a, b) =>
      String(b.updatedAt || b.playedAt || "").localeCompare(String(a.updatedAt || a.playedAt || ""))
    );
    const gamesPlayed = list.length;
    const chitsOpened = list.filter((r) => Boolean(r.pickedName)).length;
    const hosted = list.filter((r) => r.role === "host").length;
    const guessedTotal = list.filter((r) => r.guessedCorrectly !== null && r.guessedCorrectly !== undefined).length;
    const guessWins = list.filter((r) => r.guessedCorrectly === true).length;
    const winPct = guessedTotal > 0 ? Math.round((guessWins / guessedTotal) * 100) : null;

    $("records-stats-grid").innerHTML = `
      <div class="rec-stat"><span class="rec-stat-num">${gamesPlayed}</span><span class="rec-stat-label">Rounds Played</span></div>
      <div class="rec-stat"><span class="rec-stat-num">${chitsOpened}</span><span class="rec-stat-label">Chits Opened</span></div>
      <div class="rec-stat"><span class="rec-stat-num">${hosted}</span><span class="rec-stat-label">Hosted</span></div>
      <div class="rec-stat"><span class="rec-stat-num">${guessWins}${winPct !== null ? ` <small style="font-size:13px;opacity:.7">(${winPct}%)</small>` : ""}</span><span class="rec-stat-label">Guess Wins</span></div>`;

    const listEl = $("records-list");
    listEl.replaceChildren();
    $("btn-export-records").disabled = gamesPlayed === 0;
    $("btn-clear-records").disabled = gamesPlayed === 0;

    if (gamesPlayed === 0) {
      const empty = document.createElement("div");
      empty.className = "record-empty";
      empty.textContent = "No game records yet! Create or join a Surprise Circle to start tracking your 2027 match history.";
      listEl.appendChild(empty);
      openModal("modal-records");
      return;
    }

    list.forEach((rec) => {
      const card = document.createElement("article");
      card.className = "record-card";

      const head = document.createElement("div");
      head.className = "record-head";
      const ident = document.createElement("div");
      ident.className = "record-identity";
      const avWrap = document.createElement("div");
      avWrap.className = "record-avatar";
      const avImg = document.createElement("img");
      avImg.alt = "";
      avImg.src = StudioAPI.avatarUrlFor(rec.myName, { avatar_style: rec.myAvatarStyle, avatar_seed: rec.myAvatarSeed });
      avWrap.appendChild(avImg);

      const info = document.createElement("div");
      info.style.minWidth = "0";
      const title = document.createElement("div");
      title.className = "record-title";
      title.textContent = rec.roomName || rec.roomCode;
      const meta = document.createElement("div");
      meta.className = "record-meta";
      meta.textContent = `${rec.roomCode} · Round ${rec.roundNumber || 1} · ${rec.participantCount || 0} friends · ${formatShortDate(rec.updatedAt || rec.playedAt)}`;
      info.append(title, meta);
      ident.append(avWrap, info);

      const reopenBtn = document.createElement("button");
      reopenBtn.type = "button";
      reopenBtn.className = "btn btn-outline-modal btn-sm";
      reopenBtn.textContent = "Reopen";
      reopenBtn.addEventListener("click", () => {
        closeAllModals(false);
        enterRoom(rec.roomCode);
      });
      head.append(ident, reopenBtn);
      card.appendChild(head);

      const chips = document.createElement("div");
      chips.className = "record-chips";
      if (rec.role === "host") {
        const hChip = document.createElement("span");
        hChip.className = "rec-chip is-host";
        hChip.textContent = "★ Host";
        chips.appendChild(hChip);
      }
      const statChip = document.createElement("span");
      statChip.className = "rec-chip";
      statChip.textContent = rec.status === "finale" ? "Grand Finale" : rec.status === "completed" ? "All Revealed" : rec.status === "drawn" ? "Drawn" : "Lobby";
      chips.appendChild(statChip);

      if (rec.recoveryPin) {
        const pinChip = document.createElement("span");
        pinChip.className = "rec-chip";
        pinChip.textContent = `PIN: ${rec.recoveryPin}`;
        chips.appendChild(pinChip);
      }

      if (rec.pickedName) {
        const secretBtn = document.createElement("button");
        secretBtn.type = "button";
        secretBtn.className = "rec-chip is-secret";
        secretBtn.title = "Tap to peek or hide your picked match";
        const pre = document.createTextNode("Picked: ");
        const blur = document.createElement("span");
        blur.className = "rec-blur";
        blur.textContent = rec.pickedName;
        secretBtn.append(pre, blur);
        secretBtn.addEventListener("click", () => secretBtn.classList.toggle("is-peeked"));
        chips.appendChild(secretBtn);
      }

      if (rec.guessedCorrectly === true) {
        const wChip = document.createElement("span");
        wChip.className = "rec-chip is-win";
        wChip.textContent = `🎯 Guessed right (${rec.actualGiverName || rec.myGuessName})!`;
        chips.appendChild(wChip);
      } else if (rec.guessedCorrectly === false) {
        const mChip = document.createElement("span");
        mChip.className = "rec-chip is-miss";
        mChip.textContent = `Guessed ${rec.myGuessName || "?"} (was ${rec.actualGiverName || "?"})`;
        chips.appendChild(mChip);
      } else if (rec.myGuessName) {
        const gChip = document.createElement("span");
        gChip.className = "rec-chip";
        gChip.textContent = `Guess: ${rec.myGuessName}`;
        chips.appendChild(gChip);
      }
      card.appendChild(chips);

      if (rec.receivedNote) {
        const noteBox = document.createElement("div");
        noteBox.className = "record-note-box";
        noteBox.textContent = `💌 “${rec.receivedNote}” — ${rec.receivedNoteFrom || "Secret Friend"}`;
        card.appendChild(noteBox);
      }

      if (Array.isArray(rec.pairings) && rec.pairings.length > 0) {
        const pWrap = document.createElement("div");
        pWrap.className = "record-pairings";
        rec.pairings.forEach((pair) => {
          const pm = document.createElement("span");
          pm.className = "record-pair-mini";
          pm.textContent = `${pair.giver} → ${pair.receiver}`;
          pWrap.appendChild(pm);
        });
        card.appendChild(pWrap);
      }

      listEl.appendChild(card);
    });

    openModal("modal-records");
  }

  function exportRecordsJson() {
    const records = Object.values(readRecords());
    const blob = new Blob([JSON.stringify({ app: "Let's Surprise", exportedAt: new Date().toISOString(), records }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "lets-surprise-records.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Game records exported as JSON!", { avatar: "💾", color: "#FFD166" });
  }

  function clearAllRecords() {
    if (!window.confirm("Clear all saved game records from this browser?")) return;
    localStorage.removeItem(STORAGE_RECORDS);
    syncRecordsBadges();
    openRecordsModal();
    showToast("Local game records cleared.", { duration: 2200 });
  }

  /* ---------------- Helpers ---------------- */
  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

  function initialOf(name) {
    const t = (name || "?").trim();
    return t ? t[0].toUpperCase() : "?";
  }

  function relativeTime(iso) {
    if (!iso) return "";
    const diff = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diff < 12) return "just now";
    if (diff < 60) return `${diff}s ago`;
    const m = Math.floor(diff / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    return new Date(iso).toLocaleDateString();
  }

  function inviteUrlFor(code) { return `${window.location.origin}/room/${encodeURIComponent(code)}`; }

  function showToast(message, { variant = "info", avatar = null, color = "#FFD166", duration = 4000 } = {}) {
    const stack = $("toast-stack");
    const el = document.createElement("div");
    el.className = `toast toast-${variant}`;
    el.setAttribute("role", variant === "error" ? "alert" : "status");
    const av = avatar ? `<div class="toast-avatar" style="background:${esc(color)}">${esc(avatar)}</div>` : "";
    el.innerHTML = `${av}<div>${esc(message)}</div>`;
    stack.appendChild(el);
    setTimeout(() => {
      el.classList.add("toast-exit");
      setTimeout(() => el.remove(), 260);
    }, duration);
  }

  function syncSoundButtons() {
    const on = sound.isEnabled();
    document.querySelectorAll('[data-action="toggle-sound"]').forEach((btn) => {
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.textContent = on ? "🔊 Sound On" : "🔇 Sound Off";
    });
  }

  function syncAmbienceButtons() {
    const on = sound.isAmbienceEnabled();
    document.querySelectorAll('[data-action="toggle-ambience"]').forEach((btn) => {
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.classList.toggle("btn-ready-active", on);
      btn.textContent = on ? "♫ Music On" : "♫ Music";
    });
  }

  async function apiFetch(path, options = {}, token = state.sessionToken) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
    if (token) headers["X-Session-Token"] = token;
    const res = await fetch(path, { ...options, headers });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      if (typeof data?.detail === "string" && data.detail.trim()) {
        msg = data.detail;
      } else if (Array.isArray(data?.detail) && data.detail.length > 0) {
        msg = data.detail
          .map((item) => {
            if (typeof item === "string") return item;
            const field = Array.isArray(item?.loc) ? item.loc[item.loc.length - 1] : "";
            const text = item?.msg || "Invalid value";
            return field ? `${field}: ${text}` : text;
          })
          .join(" · ");
      }
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ---------------- Midnight 2027 Countdown Clock ---------------- */
  function startMidnightClock() {
    if (state.midnightTimer) return;
    const target = new Date("2027-01-01T00:00:00").getTime();
    const tick = () => {
      const pill = $("midnight-clock-pill");
      if (!pill) return;
      const diff = target - Date.now();
      if (diff <= 0) {
        pill.textContent = "🎆 Happy 2027!";
        if (!state.midnightCelebrated) {
          state.midnightCelebrated = true;
          confetti.playRevealEffect("fireworks");
          sound.playCelebration();
        }
        return;
      }
      const hrs = Math.floor(diff / 3600000);
      const mins = Math.floor((diff % 3600000) / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      pill.textContent = `⏳ ${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} to 2027`;
    };
    tick();
    state.midnightTimer = setInterval(tick, 1000);
  }

  /* ---------------- Views & Routing ---------------- */
  function showView(viewId) {
    ["view-landing", "view-room", "view-reveal"].forEach((id) => {
      $(id).classList.toggle("hidden", id !== viewId);
    });
    const inRoomView = viewId === "view-room" || viewId === "view-reveal";
    $("chat-fab")?.classList.toggle("hidden", !inRoomView);
    if (!inRoomView) {
      state.chatOpen = false;
      $("room-chat-drawer")?.classList.add("hidden");
      $("chat-fab")?.setAttribute("aria-expanded", "false");
    }
    if (viewId === "view-landing") {
      sparklesReveal.stop();
      sparklesLanding.start();
    } else if (viewId === "view-reveal") {
      sparklesLanding.stop();
      sparklesReveal.start();
      $("sticky-landing-cta")?.classList.remove("is-visible");
    } else {
      sparklesLanding.stop();
      sparklesReveal.stop();
      $("sticky-landing-cta")?.classList.remove("is-visible");
      startMidnightClock();
    }
  }

  function navigateTo(path, { replace = false } = {}) {
    if (replace) window.history.replaceState({}, "", path);
    else if (window.location.pathname !== path) window.history.pushState({}, "", path);
  }

  function goHome() {
    disconnectWs();
    state.room = null;
    state.activeRoomCode = null;
    state.assignment = null;
    state.chitOpen = false;
    state.scratching = false;
    state.finale = null;
    closeAllModals();
    navigateTo("/");
    showView("view-landing");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  /* ---------------- Modals ---------------- */
  function openModal(id) {
    closeAllModals(false);
    state.lastFocusBeforeModal = document.activeElement;
    const modal = $(id);
    modal.classList.remove("hidden");
    const firstInput = modal.querySelector("input:not([readonly]), textarea, button:not(.modal-close)");
    if (firstInput) setTimeout(() => firstInput.focus(), 40);
  }

  function closeAllModals(restoreFocus = true) {
    document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
    $("seat-popover")?.classList.add("hidden");
    if (restoreFocus && state.lastFocusBeforeModal?.focus) {
      state.lastFocusBeforeModal.focus();
      state.lastFocusBeforeModal = null;
    }
  }

  function openCreateModal({ avatarStyle = null } = {}) {
    $("create-error").classList.add("hidden");
    $("create-chit-studio-wrap").classList.toggle("hidden", !$("create-host-participates").checked);
    if (!createStudio) {
      createStudio = new StudioAPI.ChitStudio($("create-chit-studio-wrap"), {
        getName: () => $("create-host-name").value.trim() || "Your Name",
        initialStyle: avatarStyle ? { ...StudioAPI.DEFAULT_STYLE, avatar_style: avatarStyle } : null,
      });
    } else if (avatarStyle) {
      createStudio.setStyle({ ...createStudio.getStyle(), avatar_style: avatarStyle });
    } else {
      createStudio.refreshPreview();
    }
    openModal("modal-create");
  }

  function renderRecentRooms() {
    const section = $("recent-rooms-section");
    const list = $("recent-rooms-list");
    const sessions = Object.values(readSessions())
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))
      .slice(0, 5);
    if (sessions.length === 0) { section.classList.add("hidden"); return; }
    section.classList.remove("hidden");
    list.innerHTML = sessions.map((s) => `
      <button type="button" class="recent-item" data-rejoin-code="${esc(s.code)}">
        <div>
          <strong>${esc(s.roomName || s.code)}</strong>
          <span>${esc(s.code)} · ${esc(s.displayName || "Guest")} ${s.isHost ? "(Host)" : ""}</span>
        </div>
        <span style="color:#a80d19;font-weight:800">Open →</span>
      </button>`).join("");
    list.querySelectorAll("[data-rejoin-code]").forEach((btn) => {
      btn.addEventListener("click", () => { closeAllModals(); enterRoom(btn.dataset.rejoinCode); });
    });
  }

  function openJoinModal({ code = "" } = {}) {
    $("join-error").classList.add("hidden");
    if (code) { $("join-room-code").value = code.toUpperCase(); fetchJoinPreview(code.toUpperCase()); }
    else $("join-preview-box").classList.add("hidden");
    if (!joinStudio) {
      joinStudio = new StudioAPI.ChitStudio($("join-chit-studio-wrap"), {
        getName: () => $("join-display-name").value.trim() || "Your Name",
        initialStyle: StudioAPI.PRESETS[Math.floor(Math.random() * StudioAPI.PRESETS.length)],
      });
    } else {
      joinStudio.refreshPreview();
    }
    renderRecentRooms();
    openModal("modal-join");
  }

  function openMyChitModal() {
    if (!state.room?.me?.is_participant) return;
    $("my-chit-error").classList.add("hidden");
    if (!editStudio) {
      editStudio = new StudioAPI.ChitStudio($("edit-chit-studio-wrap"), {
        getName: () => state.room?.me?.display_name || "Your Name",
        initialStyle: state.room?.me?.chit_style,
      });
    } else {
      editStudio.setStyle(state.room?.me?.chit_style);
    }
    openModal("modal-my-chit");
  }

  async function fetchJoinPreview(rawCode) {
    const code = rawCode.trim().toUpperCase();
    const box = $("join-preview-box");
    if (code.length < 6) { box.classList.add("hidden"); return; }
    if (state.previewAbort) state.previewAbort.abort();
    const controller = new AbortController();
    state.previewAbort = controller;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`, { signal: controller.signal });
      if (!res.ok) { box.classList.add("hidden"); return; }
      const data = await res.json();
      if (data.can_join) {
        box.className = "preview-box";
        box.innerHTML = `<div><strong>${esc(data.name)}</strong><div style="color:var(--muted-dark);font-size:12px">${data.participant_count} joined</div></div><span class="role-badge" style="background:#e6f6ec;color:#166534">Open</span>`;
      } else {
        box.className = "preview-box closed";
        box.innerHTML = `<div><strong>${esc(data.name)}</strong><div style="font-size:12px">This draw has already started — joining is closed.</div></div>`;
      }
      box.classList.remove("hidden");
    } catch { /* ignore */ }
  }

  /* ---------------- Floating Reactions & Rooftop Seats ---------------- */
  function spawnFloatingReaction(emoji, senderName) {
    const layer = $("scene-reactions-layer");
    if (!layer) return;
    const node = document.createElement("div");
    node.className = "floating-reaction";
    node.style.left = `${16 + Math.random() * 68}%`;
    const icon = document.createTextNode(emoji);
    const label = document.createElement("span");
    label.textContent = senderName || "";
    node.append(icon, label);
    layer.appendChild(node);
    setTimeout(() => node.remove(), 2700);
  }

  function sendWsEvent(obj) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(obj));
    }
  }

  function openSeatPopover(p) {
    const pop = $("seat-popover");
    if (!pop) return;
    const st = StudioAPI.normalizeStyle(p.chit_style);
    const swBg = st.bg_color_2 ? `linear-gradient(135deg, ${st.bg_color}, ${st.bg_color_2})` : st.bg_color;
    pop.replaceChildren();
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "seat-popover-close";
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", () => pop.classList.add("hidden"));

    const nameEl = document.createElement("strong");
    nameEl.textContent = `${p.display_name}${p.is_host ? " ★" : ""}`;
    const stat = document.createElement("div");
    stat.className = "pop-status";
    stat.textContent = p.is_ready ? "✓ Ready for the 2027 draw!" : "Waiting around the bowl";

    const popAv = document.createElement("div");
    popAv.className = "popover-avatar-ring";
    popAv.style.borderColor = p.is_ready ? "#4ade80" : p.avatar_color || "#FFD166";
    const popAvImg = document.createElement("img");
    popAvImg.alt = `${p.display_name}'s character`;
    popAvImg.src = StudioAPI.avatarUrlFor(p.display_name, st);
    popAv.appendChild(popAvImg);

    const swatch = document.createElement("div");
    swatch.style.cssText = `width:110px;height:40px;margin:6px auto 12px;border-radius:10px;border:2px solid ${st.accent_color};background:${swBg};display:grid;place-items:center;color:${st.text_color};font-weight:800;font-size:12px`;
    swatch.textContent = st.sticker || "2027";

    const waveBtn = document.createElement("button");
    waveBtn.type = "button";
    waveBtn.className = "btn btn-gold btn-sm";
    waveBtn.textContent = `Wave at ${p.display_name.split(" ")[0]} 👋`;
    waveBtn.addEventListener("click", () => {
      sendWsEvent({ type: "reaction", emoji: "👋" });
      sound.playPop();
      pop.classList.add("hidden");
    });

    pop.append(closeBtn, popAv, nameEl, stat, swatch, waveBtn);
    pop.classList.remove("hidden");
  }

  function renderSceneSeats(participants, me) {
    const seatsLayer = $("scene-seats-layer");
    const extraBadge = $("scene-extra-badge");
    const countPill = $("scene-count-pill");
    if (!seatsLayer) return;
    const list = participants || [];
    if (countPill) {
      countPill.textContent = `${list.length} ${list.length === 1 ? "person" : "people"} seated`;
    }
    seatsLayer.replaceChildren();

    const pillPositions = rooftopScene
      ? rooftopScene.render(list, me, openSeatPopover)
      : [];

    pillPositions.forEach(({ participant: p, xPct, yPct }) => {
      const isMe = me?.participant_id && p.id === me.participant_id;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `seat-pill ${isMe ? "is-me" : ""} ${p.is_ready ? "is-ready" : ""}`;
      btn.style.setProperty("--sx", `${Math.max(8, Math.min(92, xPct)).toFixed(2)}%`);
      btn.style.setProperty("--sy", `${Math.max(10, Math.min(94, yPct)).toFixed(2)}%`);
      btn.title = `${p.display_name} — tap to preview`;

      const dot = document.createElement("span");
      dot.className = "seat-dot";
      dot.style.background = p.avatar_color || "#FFD166";
      dot.textContent = p.is_host ? "★" : initialOf(p.display_name);

      const label = document.createElement("span");
      label.className = "seat-name";
      label.textContent = p.display_name;
      btn.append(dot, label);

      if (p.is_ready) {
        const chk = document.createElement("span");
        chk.className = "seat-ready-check";
        chk.textContent = "✓";
        btn.appendChild(chk);
      }

      btn.addEventListener("click", () => openSeatPopover(p));
      seatsLayer.appendChild(btn);
    });

    const maxShown = RooftopSceneAPI?.MAX_RENDERED_SEATS || 16;
    const extra = Math.max(0, list.length - maxShown);
    if (extra > 0) {
      extraBadge.textContent = `+${extra} more around the bowl`;
      extraBadge.classList.remove("hidden");
    } else {
      extraBadge.classList.add("hidden");
    }
  }

  function animateSceneChitDrop(chitStyle = null) {
    const layer = $("lobby-chits-layer");
    if (!layer) return;
    const chit = document.createElement("i");
    chit.className = "scene-chit-drop";
    if (chitStyle?.bg_color) {
      chit.style.background = chitStyle.bg_color_2
        ? `linear-gradient(145deg, ${chitStyle.bg_color}, ${chitStyle.bg_color_2})`
        : chitStyle.bg_color;
      chit.style.borderColor = chitStyle.accent_color || "#FFD166";
    }
    chit.style.setProperty("--r", `${Math.round((Math.random() - 0.5) * 32)}deg`);
    layer.appendChild(chit);
    setTimeout(() => chit.remove(), 1200);
  }

  function renderBowlChits(containerId, participants) {
    const layer = $(containerId);
    if (!layer) return;
    const shown = (participants || []).slice(0, BOWL_CHIT_SLOTS.length);
    layer.innerHTML = shown.map((p, i) => {
      const slot = BOWL_CHIT_SLOTS[i % BOWL_CHIT_SLOTS.length];
      const st = StudioAPI.normalizeStyle(p.chit_style);
      const bg = st.bg_color_2 ? `linear-gradient(145deg, ${st.bg_color}, ${st.bg_color_2})` : st.bg_color;
      return `<i class="paper-chit" style="--x:${slot.x}%;--y:${slot.y}%;--r:${slot.r}deg;background:${esc(bg)};border-color:${esc(st.accent_color)}"></i>`;
    }).join("");
  }

  /* ---------------- Render Lobby ---------------- */
  function renderLobby(triggerChitDrop = false) {
    const room = state.room;
    if (!room) return;
    $("room-name-heading").textContent = room.name;
    $("room-code-badge").textContent = room.code;

    const count = room.participant_count;
    const readyCount = room.ready_count || 0;
    const target = Math.max(room.target_count || 8, count, 2);
    const pct = Math.min(100, Math.round((count / target) * 100));
    $("party-count-label").textContent = `${String(count).padStart(2, "0")} ${count === 1 ? "friend has" : "friends have"} joined`;
    $("lobby-progress-fill").style.width = `${pct}%`;
    $("lobby-progress-bar").setAttribute("aria-valuemax", String(target));
    $("lobby-progress-bar").setAttribute("aria-valuenow", String(count));
    $("lobby-progress-left").textContent = `${readyCount} / ${count} ready`;
    $("lobby-progress-right").textContent = `Target: ${target}`;
    $("bowl-ready-label").textContent = `${count} / ${target} IN CIRCLE · ${readyCount} READY`;
    $("roster-count-pill").textContent = `${count}`;
    const roundPill = $("room-round-pill");
    if (roundPill) {
      const rn = room.round_number || 1;
      roundPill.textContent = `Round ${rn}`;
      roundPill.classList.toggle("hidden", rn <= 1);
    }
    const pinPill = $("my-pin-pill");
    const savedPin = getSession(room.code)?.recoveryPin;
    if (pinPill) {
      if (savedPin && room.me?.is_participant) {
        pinPill.textContent = `PIN: ${savedPin}`;
        pinPill.classList.remove("hidden");
      } else {
        pinPill.classList.add("hidden");
      }
    }

    const me = room.me;
    const isHost = Boolean(me?.is_host);
    const participants = room.participants || [];
    const rosterEl = $("roster-list");
    rosterEl.innerHTML = participants.map((p) => {
      const isMe = me?.participant_id && p.id === me.participant_id;
      const canRemove = isHost && !p.is_host && room.status === "lobby";
      const st = StudioAPI.normalizeStyle(p.chit_style);
      const swBg = st.bg_color_2 ? `linear-gradient(135deg, ${st.bg_color}, ${st.bg_color_2})` : st.bg_color;
      const avUrl = StudioAPI.avatarUrlFor(p.display_name, st);
      return `
        <li class="roster-item">
          <div class="roster-person">
            <div class="avatar roster-avatar-wrap" style="background:${esc(p.avatar_color)}"><img src="${esc(avUrl)}" alt="" class="roster-avatar-img" loading="lazy" /></div>
            <span class="roster-name">${esc(p.display_name)}</span>
            ${p.is_host ? '<span class="role-badge">Host</span>' : ""}
            ${isMe ? '<span class="role-badge you">You</span>' : ""}
            ${p.is_ready ? '<span class="role-badge" style="background:rgba(34,197,94,0.28);color:#bbf7d0">✓</span>' : ""}
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <span class="roster-chit-swatch" style="background:${esc(swBg)};border-color:${esc(st.accent_color)}" title="${esc(p.display_name)}'s chit style"></span>
            ${canRemove ? `<button type="button" class="btn-remove" data-remove-id="${esc(p.id)}" data-remove-name="${esc(p.display_name)}" aria-label="Remove ${esc(p.display_name)}">×</button>` : ""}
          </div>
        </li>`;
    }).join("");
    rosterEl.querySelectorAll("[data-remove-id]").forEach((btn) => {
      btn.addEventListener("click", () => handleRemoveParticipant(btn.dataset.removeId, btn.dataset.removeName));
    });

    $("activity-feed").innerHTML = (room.activity || []).map((ev) => `
      <div class="feed-event">
        <div class="avatar avatar-sm" style="background:${esc(ev.avatar_color || "#FFD166")}">${esc(ev.display_name ? initialOf(ev.display_name) : "✨")}</div>
        <div><b>${esc(ev.message)}</b><span class="feed-time">${esc(relativeTime(ev.created_at))}</span></div>
      </div>`).join("");

    renderSceneSeats(participants, me);
    if (triggerChitDrop) animateSceneChitDrop(participants[participants.length - 1]?.chit_style);

    if (me?.is_participant && room.status === "lobby") {
      $("customize-chit-bar").classList.remove("hidden");
      const rBtn = $("btn-ready-toggle");
      rBtn.setAttribute("aria-pressed", me.is_ready ? "true" : "false");
      rBtn.classList.toggle("btn-ready-active", Boolean(me.is_ready));
      rBtn.textContent = me.is_ready ? "✓ Ready!" : "○ I'm Ready!";
      StudioAPI.renderChitCard($("my-chit-mini-preview"), me.display_name, me.chit_style, { compact: true, applyTilt: false });
    } else {
      $("customize-chit-bar").classList.add("hidden");
    }

    $("host-edit-wrap").classList.toggle("hidden", !isHost);
    $("host-controls-zone").classList.toggle("hidden", !isHost);
    $("guest-controls-zone").classList.toggle("hidden", isHost);
    $("btn-start-draw").disabled = count < 2;
    $("host-draw-helper").textContent = count < 2
      ? "Invite at least 1 more friend — minimum 2 participants required."
      : `Ready to lock ${count} participants and start the 2027 draw.`;
  }

  /* ---------------- Interactive Bowl Pick & Scratch-Off Foil ---------------- */
  function renderInteractivePickBowl() {
    const mount = $("bowl-pick-chits");
    if (!mount) return;
    mount.replaceChildren();
    const participants = state.room?.participants || [];
    const total = Math.max(4, Math.min(8, participants.length || 4));
    for (let i = 0; i < total; i++) {
      const slot = BOWL_CHIT_SLOTS[i % BOWL_CHIT_SLOTS.length];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pickable-chit";
      btn.style.setProperty("--x", `${slot.x}%`);
      btn.style.setProperty("--y", `${slot.y}%`);
      btn.style.setProperty("--r", `${slot.r}deg`);
      btn.setAttribute("aria-label", `Pick chit ${i + 1} from the bowl`);
      btn.addEventListener("click", () => {
        btn.classList.add("picked");
        sound.playPop();
        setTimeout(() => handleRevealChit({ useScratch: true }), 260);
      });
      mount.appendChild(btn);
    }
  }

  function setupScratchCanvas(rec) {
    const under = $("scratch-under-mount");
    const canvas = $("scratch-canvas");
    if (!under || !canvas) return;
    state.scratchDone = false;
    canvas.classList.remove("fading");

    StudioAPI.renderChitCard(under, rec.display_name, rec.chit_style, {
      eyebrow: "YOUR 2027 MATCH",
      footerText: "Keep it to yourself — Happy New Year 2027!",
      applyTilt: false,
      enableShimmer: false,
    });

    requestAnimationFrame(() => {
      const rect = under.getBoundingClientRect();
      const w = Math.max(Math.round(rect.width), 300);
      const h = Math.max(Math.round(rect.height), 190);
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");

      // Paint rich metallic gold foil coating
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, "#d4941d");
      grad.addColorStop(0.28, "#ffe7a3");
      grad.addColorStop(0.55, "#e6a82c");
      grad.addColorStop(0.8, "#fff2c2");
      grad.addColorStop(1, "#b87a14");
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = "rgba(84, 42, 6, 0.72)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = '800 18px "Inter", sans-serif';
      ctx.fillText("✦ SCRATCH GOLD FOIL ✦", w / 2, h / 2 - 12);
      ctx.font = '700 13px "Inter", sans-serif';
      ctx.fillText("Uncover your 2027 surprise", w / 2, h / 2 + 16);

      let scratching = false;
      const scratchAt = (ev) => {
        if (state.scratchDone) return;
        const r = canvas.getBoundingClientRect();
        const x = ((ev.clientX - r.left) / r.width) * w;
        const y = ((ev.clientY - r.top) / r.height) * h;
        ctx.globalCompositeOperation = "destination-out";
        ctx.beginPath();
        ctx.arc(x, y, 28, 0, Math.PI * 2);
        ctx.fill();
      };

      const checkCleared = () => {
        if (state.scratchDone) return;
        const data = ctx.getImageData(0, 0, w, h).data;
        let cleared = 0;
        let total = 0;
        for (let i = 3; i < data.length; i += 40) {
          total += 1;
          if (data[i] < 100) cleared += 1;
        }
        if (total > 0 && cleared / total >= 0.34) finishScratchReveal();
      };

      canvas.onpointerdown = (ev) => {
        ev.preventDefault();
        canvas.setPointerCapture(ev.pointerId);
        scratching = true;
        scratchAt(ev);
      };
      canvas.onpointermove = (ev) => {
        if (!scratching) return;
        scratchAt(ev);
      };
      canvas.onpointerup = () => { scratching = false; checkCleared(); };
      canvas.onpointercancel = () => { scratching = false; checkCleared(); };
    });
  }

  function finishScratchReveal() {
    if (state.scratchDone) return;
    state.scratchDone = true;
    const canvas = $("scratch-canvas");
    if (canvas) canvas.classList.add("fading");
    const rec = state.assignment?.recipient;
    const effect = rec?.chit_style?.reveal_effect || "confetti";
    sound.playPaperUnwrap();
    confetti.playRevealEffect(effect);
    setTimeout(() => {
      state.scratching = false;
      state.chitOpen = true;
      renderReveal();
    }, 360);
  }

  /* ---------------- Grand Finale 2.0 (3D Portrait Nodes + Guess Winners + PNG Export) ---------------- */
  function renderFinaleRing(finaleData) {
    const mount = $("finale-ring-mount");
    const winnersEl = $("finale-winners-banner");
    if (!mount || !finaleData?.pairings?.length) return;
    const pairings = finaleData.pairings;
    const n = pairings.length;
    const cx = 240, cy = 220, R = 148;
    const pos = pairings.map((_p, i) => {
      const ang = -Math.PI / 2 + (Math.PI * 2 * i) / n;
      return { x: cx + R * Math.cos(ang), y: cy + R * Math.sin(ang) };
    });
    const idxById = {};
    pairings.forEach((p, i) => { idxById[p.giver.id] = i; });
    const winnersSet = new Set(finaleData.winners || []);

    if (winnersEl) {
      if ((finaleData.winners || []).length > 0) {
        winnersEl.textContent = `🏆 Sharpest Guesser${finaleData.winners.length > 1 ? "s" : ""}: ${finaleData.winners.join(", ")}!`;
        winnersEl.classList.remove("hidden");
      } else {
        winnersEl.classList.add("hidden");
      }
    }

    const arrows = pairings.map((p, i) => {
      const j = idxById[p.receiver.id] ?? ((i + 1) % n);
      const a = pos[i], b = pos[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist, uy = dy / dist;
      const nx = -uy, ny = ux;
      const curveOffset = Math.min(34, dist * 0.19);
      const mx = (a.x + b.x) / 2 + nx * curveOffset;
      const my = (a.y + b.y) / 2 + ny * curveOffset;
      const startDx = mx - a.x, startDy = my - a.y;
      const startLen = Math.hypot(startDx, startDy) || 1;
      const sx = a.x + (startDx / startLen) * 30;
      const sy = a.y + (startDy / startLen) * 30;
      const endDx = b.x - mx, endDy = b.y - my;
      const endLen = Math.hypot(endDx, endDy) || 1;
      const ex = b.x - (endDx / endLen) * 31;
      const ey = b.y - (endDy / endLen) * 31;
      return `<path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none" stroke="rgba(255,209,102,0.9)" stroke-width="2.6" marker-end="url(#goldArrow)" />`;
    }).join("");

    const clipDefs = pairings.map((p, i) =>
      `<clipPath id="finClip${i}"><circle cx="0" cy="0" r="24" /></clipPath>`
    ).join("");

    const nodes = pairings.map((p, i) => {
      const pt = pos[i];
      const isWin = winnersSet.has(p.giver.display_name);
      const avUrl = StudioAPI.avatarUrlFor(p.giver.display_name, {
        avatar_style: p.giver.avatar_style || "3d-arjun",
        avatar_seed: p.giver.avatar_seed || "",
      });
      // Push labels outward radially away from the center so arrows never cross names!
      const radDx = pt.x - cx, radDy = pt.y - cy;
      const radLen = Math.hypot(radDx, radDy) || 1;
      const lx = (radDx / radLen) * 44;
      const ly = (radDy / radLen) * 42 + 4;
      return `
        <g transform="translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})">
          <circle r="26" fill="#1d1542" stroke="${isWin ? "#4ade80" : "#ffd166"}" stroke-width="${isWin ? "3.2" : "2.6"}" />
          <image href="${esc(avUrl)}" x="-24" y="-24" width="48" height="48" preserveAspectRatio="xMidYMin slice" clip-path="url(#finClip${i})" />
          ${isWin ? '<text text-anchor="middle" y="-30" font-size="15">👑</text>' : ""}
          <text text-anchor="middle" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="#fff8ea" font-weight="800" font-size="12" font-family="Inter,sans-serif">${esc(p.giver.display_name)}</text>
        </g>`;
    }).join("");

    const chips = pairings.map((p) =>
      `<span class="finale-pair-chip">${esc(p.giver.display_name)} → ${esc(p.receiver.display_name)}</span>`
    ).join("");

    mount.innerHTML = `
      <svg id="finale-ring-svg" viewBox="0 0 480 440" role="img" aria-label="Full 2027 surprise circle pairings">
        <defs>
          <marker id="goldArrow" markerWidth="9" markerHeight="9" refX="7" refY="3" orient="auto">
            <path d="M0,0 L0,6 L8,3 z" fill="#ffd166" />
          </marker>
          ${clipDefs}
        </defs>
        <text x="${cx}" y="${cy + 8}" text-anchor="middle" fill="#ffe8a3" font-size="26" font-weight="800" font-family="Fraunces,Georgia,serif">2027</text>
        ${arrows}
        ${nodes}
      </svg>
      <div class="finale-pairs-list">${chips}</div>`;
  }

  async function downloadFinalePng() {
    const finale = state.finale;
    if (!finale?.pairings?.length) return;
    const W = 1080, H = 1080;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#7c0610");
    bg.addColorStop(1, "#3d0208");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 6; ctx.strokeRect(36, 36, W - 72, H - 72);

    ctx.textAlign = "center";
    ctx.fillStyle = "#ffe8a3";
    ctx.font = '800 28px "Inter", sans-serif';
    ctx.fillText("LET'S SURPRISE · GRAND FINALE 2027", W / 2, 108);
    ctx.fillStyle = "#fff8ea";
    ctx.font = '700 54px "Fraunces", Georgia, serif';
    ctx.fillText(state.room?.name || "2027 Surprise Circle", W / 2, 174);
    ctx.fillStyle = "#f5b63b";
    ctx.font = '700 24px "Inter", sans-serif';
    ctx.fillText(`Room ${finale.code} · Round ${finale.round_number || 1}`, W / 2, 218);

    const lines = finale.pairings;
    const startY = 300;
    const step = Math.min(64, Math.floor(620 / Math.max(lines.length, 1)));
    ctx.font = '700 30px "Inter", sans-serif';
    lines.forEach((p, i) => {
      const y = startY + i * step;
      ctx.fillStyle = "rgba(255, 243, 220, 0.12)";
      ctx.fillRect(140, y - 34, W - 280, 48);
      ctx.fillStyle = "#fff8ea";
      ctx.fillText(`${p.giver.display_name}  →  ${p.receiver.display_name}`, W / 2, y);
    });

    if ((finale.winners || []).length > 0) {
      ctx.fillStyle = "#4ade80";
      ctx.font = '800 26px "Inter", sans-serif';
      ctx.fillText(`🏆 Sharpest Guesser: ${finale.winners.join(", ")}`, W / 2, H - 96);
    }

    const a = document.createElement("a");
    a.download = `lets-surprise-finale-${finale.code.toLowerCase()}.png`;
    a.href = canvas.toDataURL("image/png");
    a.click();
    showToast("Finale keepsake PNG saved!", { avatar: "✨", color: "#FFD166" });
  }

  async function downloadStoryInvitePng() {
    if (!state.room) return;
    const W = 1080, H = 1920;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");

    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#b80d1b");
    bg.addColorStop(0.55, "#780610");
    bg.addColorStop(1, "#3b0208");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 8; ctx.strokeRect(48, 48, W - 96, H - 96);

    ctx.textAlign = "center";
    ctx.fillStyle = "#ffe8a3";
    ctx.font = '800 36px "Inter", sans-serif';
    ctx.fillText("YOU'RE INVITED TO", W / 2, 220);
    ctx.fillStyle = "#fff8ea";
    ctx.font = 'italic 700 84px "Lobster Two", Georgia, serif';
    ctx.fillText("Let's Surprise", W / 2, 330);
    ctx.fillStyle = "#ffd166";
    ctx.font = '900 124px "Fraunces", Georgia, serif';
    ctx.fillText("2027", W / 2, 470);

    ctx.fillStyle = "#fff8ea";
    ctx.font = '700 58px "Fraunces", Georgia, serif';
    ctx.fillText(state.room.name.slice(0, 28), W / 2, 600);

    // Draw crisp QR SVG into canvas
    await new Promise((resolve) => {
      const qr = new Image();
      qr.onload = () => {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect((W - 560) / 2, 710, 560, 560);
        ctx.drawImage(qr, (W - 500) / 2, 740, 500, 500);
        resolve();
      };
      qr.onerror = () => resolve();
      qr.src = `/api/rooms/${encodeURIComponent(state.room.code)}/qr`;
    });

    ctx.fillStyle = "#ffe8a3";
    ctx.font = '800 32px "Inter", sans-serif';
    ctx.fillText("ROOM CODE", W / 2, 1380);
    ctx.fillStyle = "#ffffff";
    ctx.font = '900 92px "Space Mono", monospace';
    ctx.fillText(state.room.code, W / 2, 1490);
    ctx.fillStyle = "#ffdfd5";
    ctx.font = '600 32px "Inter", sans-serif';
    ctx.fillText("Design your chit & pick a 3D avatar!", W / 2, 1600);
    ctx.fillText("Zero self-matches · 100% private draw", W / 2, 1656);

    const a = document.createElement("a");
    a.download = `lets-surprise-invite-${state.room.code.toLowerCase()}.png`;
    a.href = canvas.toDataURL("image/png");
    a.click();
    showToast("Story Invite PNG downloaded!", { avatar: "📲", color: "#FFD166" });
  }

  function renderGuessCard(room, assign, finaleUnlocked) {
    const sec = $("guess-section");
    if (!sec) return;
    const isPart = Boolean(room.me?.is_participant);
    if (!isPart || finaleUnlocked || !assign?.has_revealed) {
      sec.classList.add("hidden");
      return;
    }
    sec.classList.remove("hidden");
    const sel = $("guess-select");
    const others = (room.participants || []).filter((p) => p.id !== room.me?.participant_id);
    const currentGuess = assign.my_guess_id || room.me?.my_guess_id || "";
    if (sel.dataset.roomKey !== `${room.code}:${others.length}`) {
      sel.innerHTML = others.map((p) => `<option value="${esc(p.id)}">${esc(p.display_name)}</option>`).join("");
      sel.dataset.roomKey = `${room.code}:${others.length}`;
    }
    if (currentGuess) sel.value = currentGuess;
    const total = assign.total_participants ?? room.participant_count ?? 0;
    const gCount = assign.guesses_count ?? room.guesses_count ?? 0;
    const guessedName = others.find((p) => p.id === currentGuess)?.display_name;
    $("guess-status-text").textContent = guessedName
      ? `Locked guess: ${guessedName} · ${gCount} of ${total} friends have guessed!`
      : `Pick who you think got you · ${gCount} of ${total} friends have guessed.`;
  }

  function renderFinaleNotesWall(finaleData) {
    const wrap = $("finale-notes-wall-wrap");
    const wall = $("finale-notes-wall");
    const counter = $("finale-notes-counter");
    if (!wrap || !wall) return;
    const notes = Array.isArray(finaleData?.notes) ? finaleData.notes : [];
    if (notes.length === 0) {
      wrap.classList.add("hidden");
      return;
    }
    wrap.classList.remove("hidden");
    const withNotes = notes.filter((n) => n.has_note).length;
    const sharedCount = notes.filter((n) => n.shared && n.message).length;
    if (counter) {
      counter.textContent = withNotes > 0 ? `${sharedCount} of ${withNotes} shown` : "No notes yet";
    }
    wall.replaceChildren();
    notes.forEach((n) => {
      if (n.shared && n.message) {
        const card = document.createElement("article");
        card.className = "wall-note-card";
        const head = document.createElement("div");
        head.className = "wall-note-head";
        const av = document.createElement("img");
        av.alt = "";
        av.src = StudioAPI.avatarUrlFor(n.receiver_name, {
          avatar_style: n.receiver_avatar_style || "3d-arjun",
          avatar_seed: n.receiver_avatar_seed || "",
        });
        const label = document.createElement("strong");
        label.textContent = `For ${n.receiver_name}`;
        head.append(av, label);
        const quote = document.createElement("blockquote");
        quote.className = "wall-note-quote";
        quote.textContent = `“${n.message}”`;
        const from = document.createElement("div");
        from.className = "wall-note-from";
        from.textContent = `— From ${n.giver_name}`;
        card.append(head, quote, from);
        wall.appendChild(card);
      } else {
        const ph = document.createElement("div");
        ph.className = "wall-note-placeholder";
        ph.textContent = n.has_note
          ? `💌 ${n.receiver_name} hasn't shown their note yet…`
          : `· ${n.receiver_name} — no note left this round`;
        wall.appendChild(ph);
      }
    });
  }

  function renderSecretNotes(room, assign, finaleUnlocked) {
    const aggNotes = $("aggregate-notes-label");
    const total = assign?.total_participants ?? room.participant_count ?? 0;
    const notesCount = assign?.notes_count ?? room.notes_count ?? 0;
    if (aggNotes) {
      if (finaleUnlocked && state.finale) {
        const shown = state.finale.shared_notes_count ?? 0;
        const written = state.finale.notes_count ?? notesCount;
        aggNotes.textContent = `💌 ${shown} of ${written} secret notes shown on the Circle Wall`;
      } else {
        aggNotes.textContent = `💌 ${notesCount} of ${total} secret notes sealed`;
      }
    }

    const sendCard = $("secret-note-send-card");
    const teaser = $("secret-note-teaser");
    const recvSection = $("received-note-section");
    const isPart = Boolean(room.me?.is_participant);

    if (!isPart || state.scratching) {
      sendCard?.classList.add("hidden");
      teaser?.classList.add("hidden");
      recvSection?.classList.add("hidden");
      return;
    }

    if (finaleUnlocked) {
      sendCard?.classList.add("hidden");
      teaser?.classList.add("hidden");
      if (!recvSection) return;
      recvSection.classList.remove("hidden");

      const sealedBox = $("received-note-sealed");
      const openBox = $("received-note-opened");
      const emptyBox = $("received-note-empty");
      if (!assign?.has_received_note || !assign?.received_note) {
        sealedBox?.classList.add("hidden");
        openBox?.classList.add("hidden");
        emptyBox?.classList.remove("hidden");
        return;
      }
      emptyBox?.classList.add("hidden");
      if (assign.received_note_shared) state.receivedNoteOpen = true;

      if (!state.receivedNoteOpen) {
        sealedBox?.classList.remove("hidden");
        openBox?.classList.add("hidden");
        return;
      }
      sealedBox?.classList.add("hidden");
      openBox?.classList.remove("hidden");
      const textEl = $("received-note-text");
      if (textEl) textEl.textContent = `“${assign.received_note}”`;
      const fromEl = $("received-note-from");
      if (fromEl) {
        fromEl.replaceChildren();
        const av = document.createElement("img");
        av.alt = "";
        av.src = StudioAPI.avatarUrlFor(assign.received_note_from_name || "Friend", {
          avatar_style: assign.received_note_from_avatar_style || "3d-arjun",
          avatar_seed: assign.received_note_from_avatar_seed || "",
        });
        const span = document.createElement("span");
        span.textContent = `From ${assign.received_note_from_name || "your 2027 match"}`;
        fromEl.append(av, span);
      }
      const shareBtn = $("btn-share-my-note");
      if (shareBtn) {
        const isShared = Boolean(assign.received_note_shared);
        shareBtn.textContent = isShared ? "✓ Shown on Circle Wall (Hide)" : "Show my message to everyone 📣";
        shareBtn.className = isShared ? "btn btn-outline-modal btn-sm" : "btn btn-ruby btn-sm";
      }
      return;
    }

    recvSection?.classList.add("hidden");
    if (!assign?.has_revealed) {
      sendCard?.classList.add("hidden");
      teaser?.classList.add("hidden");
      return;
    }

    if (sendCard) {
      sendCard.classList.remove("hidden");
      const recName = assign.recipient?.display_name || "your match";
      const titleEl = $("secret-note-send-title");
      const subEl = $("secret-note-send-sub");
      const bodyEl = $("secret-note-compose-body");
      const statusEl = $("secret-note-send-status");
      const inputEl = $("secret-note-input");
      const countEl = $("secret-note-char-count");
      const sendBtn = $("btn-send-secret-note");

      if (state.chitOpen && assign.recipient) {
        if (titleEl) titleEl.textContent = `Leave a secret 2027 note for ${recName}`;
        if (subEl) subEl.textContent = `${recName} won't know who sent it — it unlocks at the Grand Finale!`;
        bodyEl?.classList.remove("hidden");
        const seedKey = `${room.code}:${room.round_number || 1}`;
        if (inputEl && inputEl.dataset.seedKey !== seedKey && document.activeElement !== inputEl) {
          inputEl.value = assign.my_note || "";
          inputEl.dataset.seedKey = seedKey;
          if (countEl) countEl.textContent = `${inputEl.value.length} / 280`;
        }
        if (sendBtn) sendBtn.textContent = assign.my_note ? "Update sealed note 💌" : "Seal & send note 💌";
      } else {
        if (titleEl) titleEl.textContent = assign.my_note ? "Your secret note is sealed!" : "Want to leave a secret note?";
        if (subEl) subEl.textContent = "Tap 'Peek at my chit again' above to write or edit your message privately.";
        bodyEl?.classList.add("hidden");
      }

      if (statusEl) {
        if (assign.my_note) {
          statusEl.textContent = state.chitOpen
            ? `✓ Sealed inside ${recName}'s mystery envelope — edit anytime before Grand Finale!`
            : "✓ Sealed inside your match's mystery envelope — zero spoilers!";
          statusEl.classList.remove("hidden");
        } else {
          statusEl.classList.add("hidden");
        }
      }
    }

    if (teaser) {
      teaser.classList.remove("hidden");
      if (assign.has_received_note) {
        teaser.className = "secret-note-teaser has-note";
        teaser.textContent = "💌 Someone left a Secret 2027 Note for you! Unlocks at the Grand Finale — sender stays a mystery!";
      } else {
        teaser.className = "secret-note-teaser";
        teaser.textContent = "💌 No secret note in your envelope yet — check back before the Grand Finale!";
      }
    }
  }

  function downloadNotePng() {
    const assign = state.assignment;
    if (!assign?.received_note) return;
    const W = 1080, H = 1080;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#7c0610");
    bg.addColorStop(1, "#3b0208");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 6; ctx.strokeRect(42, 42, W - 84, H - 84);

    // Cream letter card inside
    ctx.fillStyle = "#fff8ea";
    ctx.beginPath();
    ctx.roundRect(108, 220, W - 216, 620, 32);
    ctx.fill();
    ctx.strokeStyle = "#d99622"; ctx.lineWidth = 5; ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#ffe8a3";
    ctx.font = '800 30px "Inter", sans-serif';
    ctx.fillText("LET'S SURPRISE · SECRET 2027 NOTE", W / 2, 132);
    ctx.fillStyle = "#f5b63b";
    ctx.font = '700 24px "Inter", sans-serif';
    ctx.fillText(`For ${state.room?.me?.display_name || "You"} · ${state.room?.name || ""}`, W / 2, 178);

    // Wrap message text neatly
    ctx.fillStyle = "#3a0d14";
    ctx.font = 'italic 700 44px "Fraunces", Georgia, serif';
    const words = `“${assign.received_note}”`.split(/\s+/);
    const lines = [];
    let cur = "";
    words.forEach((w) => {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > 740 && cur) { lines.push(cur); cur = w; }
      else cur = test;
    });
    if (cur) lines.push(cur);
    const lineH = 58;
    const startY = 500 - ((lines.length - 1) * lineH) / 2;
    lines.slice(0, 7).forEach((line, i) => ctx.fillText(line, W / 2, startY + i * lineH));

    ctx.fillStyle = "#8a0c16";
    ctx.font = '800 30px "Inter", sans-serif';
    ctx.fillText(`— From ${assign.received_note_from_name || "your 2027 match"}`, W / 2, 770);

    ctx.fillStyle = "#ffd166";
    ctx.font = '700 24px "Inter", sans-serif';
    ctx.fillText("Happy New Year 2027 ✨", W / 2, 946);

    const a = document.createElement("a");
    a.download = `lets-surprise-note-${(state.room?.code || "2027").toLowerCase()}.png`;
    a.href = canvas.toDataURL("image/png");
    a.click();
    showToast("Secret note keepsake PNG saved!", { avatar: "💌", color: "#FFD166" });
  }

  /* ---------------- Render Reveal & Completed ---------------- */
  function renderReveal() {
    const room = state.room;
    const assign = state.assignment;
    if (!room) return;
    $("reveal-room-code-pill").textContent = room.code;
    $("reveal-room-name").textContent = room.name;

    const total = assign?.total_participants ?? room.participant_count ?? 0;
    const revealed = assign?.revealed_count ?? room.revealed_count ?? 0;
    const pct = total > 0 ? Math.min(100, Math.round((revealed / total) * 100)) : 0;
    $("aggregate-label").textContent = `${revealed} of ${total} participants have opened their chit`;
    $("aggregate-pct").textContent = `${pct}%`;
    $("aggregate-fill").style.width = `${pct}%`;
    $("aggregate-bar").setAttribute("aria-valuenow", String(pct));

    const isCompleted = room.status === "completed" || (total > 0 && revealed >= total);
    const finaleUnlocked = Boolean(room.finale_revealed || assign?.finale_revealed || state.finale);
    $("completed-banner").classList.toggle("hidden", !isCompleted);
    $("completed-banner-sub").textContent = `All ${total} chits have been privately revealed in ${room.code}. Happy New Year 2027!`;
    $("btn-new-room-after").classList.toggle("hidden", !isCompleted);

    const isHost = Boolean(room.me?.is_host);
    $("btn-open-finale-modal").classList.toggle("hidden", !(isHost && !finaleUnlocked && !state.scratching && (isCompleted || revealed > 0)));
    $("btn-rematch-round2")?.classList.toggle("hidden", !isHost);
    renderGuessCard(room, assign, finaleUnlocked);
    renderSecretNotes(room, assign, finaleUnlocked);

    if (finaleUnlocked && state.finale) {
      $("finale-circle-section").classList.remove("hidden");
      renderFinaleRing(state.finale);
      renderFinaleNotesWall(state.finale);
    } else {
      $("finale-circle-section").classList.add("hidden");
    }

    if (isCompleted) {
      $("reveal-eyebrow").textContent = "HAPPY NEW YEAR 2027";
      $("reveal-heading").innerHTML = "Every chit is open.<br />Let's celebrate 2027!";
    } else {
      $("reveal-eyebrow").textContent = "YOUR 2027 SURPRISE IS READY";
      $("reveal-heading").innerHTML = "A little surprise<br />for the new year.";
    }

    const isParticipant = Boolean(room.me?.is_participant);
    if (!isParticipant) {
      $("bowl-pick-wrap").classList.add("hidden");
      $("chit-sealed-wrap").classList.add("hidden");
      $("scratch-wrap").classList.add("hidden");
      $("chit-opened-wrap").classList.add("hidden");
      $("organizer-only-wrap").classList.remove("hidden");
      $("btn-hide-chit").classList.add("hidden");
      $("reveal-footnote").textContent = "Even as the host, pairings stay completely hidden.";
      return;
    }

    $("organizer-only-wrap").classList.add("hidden");

    if (state.scratching && assign?.recipient) {
      $("bowl-pick-wrap").classList.add("hidden");
      $("chit-sealed-wrap").classList.add("hidden");
      $("chit-opened-wrap").classList.add("hidden");
      $("scratch-wrap").classList.remove("hidden");
      $("btn-hide-chit").classList.add("hidden");
      $("reveal-footnote").textContent = "Scratch gently — only you can see this match.";
      return;
    }

    $("scratch-wrap").classList.add("hidden");

    if (state.chitOpen && assign?.recipient) {
      $("bowl-pick-wrap").classList.add("hidden");
      $("chit-sealed-wrap").classList.add("hidden");
      $("chit-opened-wrap").classList.remove("hidden");
      $("btn-hide-chit").classList.remove("hidden");
      const rec = assign.recipient;
      StudioAPI.renderChitCard($("custom-reveal-mount"), rec.display_name, rec.chit_style, {
        eyebrow: "YOUR 2027 MATCH",
        footerText: "Keep it to yourself — Happy New Year 2027!",
        folded: false,
        enableShimmer: true,
      });
      $("reveal-footnote").textContent = "This exact chit was crafted by your match. Only you can see it.";
    } else if (!assign?.has_revealed) {
      // Interactive wooden bowl pick on first reveal!
      $("chit-opened-wrap").classList.add("hidden");
      $("chit-sealed-wrap").classList.add("hidden");
      $("bowl-pick-wrap").classList.remove("hidden");
      $("btn-hide-chit").classList.add("hidden");
      renderInteractivePickBowl();
      $("reveal-footnote").textContent = "Guaranteed zero self-matches. Only you see who you picked.";
    } else {
      // Already revealed -> tucked behind privacy curtain
      $("bowl-pick-wrap").classList.add("hidden");
      $("chit-opened-wrap").classList.add("hidden");
      $("chit-sealed-wrap").classList.remove("hidden");
      $("btn-hide-chit").classList.add("hidden");
      const sealCol = assign?.recipient?.chit_style?.seal_color || "#F5B63B";
      $("reveal-wax-seal").style.background = `radial-gradient(circle at 35% 30%, #fff4cf 0%, ${sealCol} 68%, rgba(0,0,0,0.45) 140%)`;
      $("chit-sealed-title").textContent = "Your chit is safely tucked away";
      $("chit-sealed-copy").textContent = "Need a reminder? Peek privately whenever you like — nobody nearby will see it until you tap.";
      $("btn-reveal-chit").textContent = "Peek at my chit again";
      $("reveal-footnote").textContent = "Your match is saved privately across refreshes.";
    }
  }

  /* ---------------- Draw Countdown Sequence ---------------- */
  function playCountdown(seconds = 3) {
    if (state.countdownActive) return;
    state.countdownActive = true;
    closeAllModals(false);
    const overlay = $("overlay-countdown");
    const numEl = $("countdown-num");
    renderBowlChits("countdown-chits-layer", state.room?.participants || []);
    overlay.classList.remove("hidden");
    let current = seconds;
    const step = () => {
      if (current <= 0) {
        overlay.classList.add("hidden");
        state.countdownActive = false;
        sound.playDrawFanfare();
        confetti.celebrate();
        loadAssignmentAndShowReveal();
        return;
      }
      numEl.textContent = String(current);
      numEl.style.animation = "none";
      void numEl.offsetWidth;
      numEl.style.animation = "";
      sound.playTick(current);
      current -= 1;
      setTimeout(step, 880);
    };
    step();
  }

  /* ---------------- In-Room Chat Drawer & Realtime Sync ---------------- */
  function syncChatUnreadBadge() {
    const badge = $("chat-unread-badge");
    if (!badge) return;
    badge.textContent = state.chatUnread > 99 ? "99+" : String(state.chatUnread);
    badge.classList.toggle("hidden", state.chatUnread <= 0);
  }

  function formatChatTime(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch { return ""; }
  }

  function renderChatMessages({ scroll = false } = {}) {
    const list = $("chat-messages-list");
    const sub = $("chat-room-sub");
    if (sub && state.room) {
      sub.textContent = `${state.room.code} · Keep your chit a secret!`;
    }
    if (!list) return;
    list.replaceChildren();
    if (!state.chatMessages.length) {
      const empty = document.createElement("div");
      empty.className = "chat-empty";
      empty.textContent = "Say hi to your 2027 crew! Keep your chit a secret 😉";
      list.appendChild(empty);
      return;
    }
    const myId = state.room?.me?.participant_id || null;
    const myName = state.room?.me?.display_name || "";
    state.chatMessages.forEach((m) => {
      const isMine = (myId && m.participant_id === myId) || (!m.participant_id && m.display_name === myName);
      const row = document.createElement("div");
      row.className = `chat-msg${isMine ? " is-mine" : ""}`;
      const av = document.createElement("img");
      av.className = "chat-msg-avatar";
      av.alt = "";
      av.src = StudioAPI.avatarUrlFor(m.display_name, {
        avatar_style: m.avatar_style || "3d-arjun",
        avatar_seed: m.avatar_seed || "",
      });
      const bubble = document.createElement("div");
      bubble.className = "chat-msg-bubble";
      const meta = document.createElement("div");
      meta.className = "chat-msg-meta";
      const nameSpan = document.createElement("span");
      nameSpan.textContent = `${m.display_name}${m.is_host ? " ★" : ""}`;
      const timeSpan = document.createElement("span");
      timeSpan.className = "chat-msg-time";
      timeSpan.textContent = formatChatTime(m.created_at);
      meta.append(nameSpan, timeSpan);
      const textDiv = document.createElement("div");
      textDiv.textContent = m.message;
      bubble.append(meta, textDiv);
      row.append(av, bubble);
      list.appendChild(row);
    });
    if (scroll) list.scrollTop = list.scrollHeight;
  }

  function appendChatMessage(msg, { playSound = true, showBubble = true } = {}) {
    if (!msg || typeof msg.id !== "number") return;
    if (state.chatMessages.some((m) => m.id === msg.id)) return;
    state.chatMessages.push(msg);
    if (msg.id > state.chatLastId) state.chatLastId = msg.id;
    const isMine = state.room?.me?.participant_id && msg.participant_id === state.room.me.participant_id;
    if (!state.chatOpen && !isMine) {
      state.chatUnread += 1;
      syncChatUnreadBadge();
    }
    if (playSound && !isMine) sound.playChatPop();
    if (showBubble && msg.participant_id && msg.message.length <= 42) {
      rooftopScene?.showSpeechBubble?.(msg.participant_id, msg.message);
    }
    renderChatMessages({ scroll: state.chatOpen });
  }

  async function loadChatMessages(code, { incremental = false } = {}) {
    if (!code || !state.sessionToken) return;
    try {
      const after = incremental ? state.chatLastId : 0;
      const data = await apiFetch(`/api/rooms/${encodeURIComponent(code)}/chat?after_id=${after}`);
      const msgs = Array.isArray(data?.messages) ? data.messages : [];
      if (!incremental) {
        state.chatMessages = msgs;
        state.chatLastId = msgs.reduce((mx, m) => Math.max(mx, m.id || 0), 0);
        renderChatMessages({ scroll: state.chatOpen });
      } else if (msgs.length) {
        msgs.forEach((m) => appendChatMessage(m, { playSound: true, showBubble: true }));
      }
    } catch { /* ignore transient chat fetch errors */ }
  }

  function resetChatState() {
    state.chatMessages = [];
    state.chatLastId = 0;
    state.chatUnread = 0;
    syncChatUnreadBadge();
    renderChatMessages();
  }

  function toggleChatDrawer(forceState) {
    const drawer = $("room-chat-drawer");
    const fab = $("chat-fab");
    if (!drawer) return;
    const next = typeof forceState === "boolean" ? forceState : !state.chatOpen;
    state.chatOpen = next;
    drawer.classList.toggle("hidden", !next);
    fab?.setAttribute("aria-expanded", next ? "true" : "false");
    if (next) {
      sound.unlock();
      state.chatUnread = 0;
      syncChatUnreadBadge();
      renderChatMessages({ scroll: true });
      setTimeout(() => $("chat-input")?.focus(), 40);
    }
  }

  async function handleChatSubmit(e) {
    e.preventDefault();
    if (!state.room || !state.sessionToken) return;
    const input = $("chat-input");
    const btn = $("btn-send-chat");
    const text = (input?.value || "").trim();
    if (!text) return;
    if (btn) btn.disabled = true;
    try {
      sound.unlock();
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/chat`, {
        method: "POST",
        body: JSON.stringify({ message: text }),
      });
      if (input) input.value = "";
      if (res?.chat) {
        appendChatMessage(res.chat, { playSound: false, showBubble: true });
        sound.playChatPop();
      }
    } catch (err) {
      showToast(err.message || "Could not send message.", { variant: "error" });
    } finally {
      if (btn) btn.disabled = false;
      input?.focus();
    }
  }

  /* ---------------- Room Lifecycle & WebSocket ---------------- */
  async function enterRoom(rawCode) {
    const code = rawCode.trim().toUpperCase();
    const saved = getSession(code);
    state.activeRoomCode = code;
    state.sessionToken = saved?.token || null;
    state.chitOpen = false;
    state.scratching = false;
    state.receivedNoteOpen = false;
    resetChatState();
    state.assignment = null;
    state.finale = null;
    navigateTo(`/room/${encodeURIComponent(code)}`);

    try {
      const room = await apiFetch(`/api/rooms/${encodeURIComponent(code)}`, {}, state.sessionToken);
      state.room = room;
      if (!room.authenticated) {
        state.sessionToken = null;
        showView("view-landing");
        openJoinModal({ code });
        if (!room.can_join) {
          $("join-error").textContent = "This draw has already started — joining is closed.";
          $("join-error").classList.remove("hidden");
        }
        return;
      }
      saveSession(code, { token: state.sessionToken, roomName: room.name, displayName: room.me?.display_name, isHost: room.me?.is_host, recoveryPin: saved?.recoveryPin || null });
      upsertGameRecord(room);
      connectWs(code, state.sessionToken);
      if (room.status === "lobby") {
        showView("view-room");
        renderLobby(false);
      } else {
        await loadAssignmentAndShowReveal();
      }
      loadChatMessages(room.code, { incremental: false });
    } catch (err) {
      showToast(err.message || "Could not open circle.", { variant: "error" });
      goHome();
    }
  }

  async function loadAssignmentAndShowReveal() {
    if (!state.activeRoomCode || !state.sessionToken) return;
    try {
      const [room, assignment] = await Promise.all([
        apiFetch(`/api/rooms/${encodeURIComponent(state.activeRoomCode)}`),
        apiFetch(`/api/rooms/${encodeURIComponent(state.activeRoomCode)}/me/assignment`),
      ]);
      state.room = room;
      state.assignment = assignment;
      recordAssignmentSnapshot(room, assignment);
      if (room.finale_revealed) {
        try {
          state.finale = await apiFetch(`/api/rooms/${encodeURIComponent(state.activeRoomCode)}/finale`);
          recordFinaleSnapshot(room, state.finale);
        } catch { /* ignore */ }
      }
      showView("view-reveal");
      renderReveal();
    } catch (err) {
      showToast(err.message || "Could not load your match.", { variant: "error" });
    }
  }

  function stopFallbackPoll() {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }

  function startFallbackPoll(code, token) {
    if (state.pollTimer) return;
    state.pollTimer = setInterval(async () => {
      if (document.hidden || state.activeRoomCode !== code || state.sessionToken !== token) return;
      try {
        const room = await apiFetch(`/api/rooms/${encodeURIComponent(code)}`, {}, token);
        const prevStatus = state.room?.status;
        const prevNotesCount = state.room?.notes_count ?? 0;
        const prevSharedCount = state.room?.shared_notes_count ?? 0;
        const prevChatCount = state.room?.chat_count ?? state.chatMessages.length;
        const prevFinale = Boolean(state.room?.finale_revealed);
        state.room = room;
        if ((room.chat_count ?? 0) > prevChatCount) {
          loadChatMessages(code, { incremental: true });
        }
        if (room.status === "lobby") {
          if (prevStatus && prevStatus !== "lobby") {
            state.chitOpen = false;
            state.scratching = false;
            state.receivedNoteOpen = false;
            state.assignment = null;
            state.finale = null;
            showView("view-room");
          }
          renderLobby(false);
        } else if (prevStatus === "lobby") {
          await loadAssignmentAndShowReveal();
        } else {
          if ((room.notes_count ?? 0) !== prevNotesCount || Boolean(room.finale_revealed) !== prevFinale) {
            try {
              state.assignment = await apiFetch(`/api/rooms/${encodeURIComponent(code)}/me/assignment`, {}, token);
              recordAssignmentSnapshot(room, state.assignment);
            } catch { /* ignore */ }
          }
          if (room.finale_revealed && (!state.finale || (room.shared_notes_count ?? 0) !== prevSharedCount)) {
            try {
              state.finale = await apiFetch(`/api/rooms/${encodeURIComponent(code)}/finale`, {}, token);
              recordFinaleSnapshot(room, state.finale);
            } catch { /* ignore */ }
          }
          renderReveal();
        }
      } catch { /* ignore transient poll failure */ }
    }, 3500);
  }

  function disconnectWs() {
    clearInterval(state.wsPingTimer);
    clearTimeout(state.wsReconnectTimer);
    stopFallbackPoll();
    state.wsPingTimer = null;
    state.wsReconnectTimer = null;
    if (state.ws) { state.ws.onclose = null; state.ws.close(); state.ws = null; }
  }

  function setWsIndicator(online) {
    const dot = $("ws-status-dot"), txt = $("ws-status-text");
    if (!dot || !txt) return;
    dot.classList.toggle("offline", !online);
    txt.textContent = online ? "Live" : "Live (Sync)";
  }

  function connectWs(code, token) {
    disconnectWs();
    if (!code || !token) return;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/rooms/${encodeURIComponent(code)}`);
    state.ws = ws;
    ws.onopen = () => {
      state.wsReconnectAttempts = 0;
      stopFallbackPoll();
      ws.send(JSON.stringify({ type: "auth", token }));
      setWsIndicator(true);
      state.wsPingTimer = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send("ping"); }, 25000);
    };
    ws.onmessage = (ev) => {
      if (ev.data === "pong") return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      handleWsMessage(msg);
    };
    ws.onclose = () => {
      clearInterval(state.wsPingTimer);
      setWsIndicator(false);
      if (state.activeRoomCode === code && state.sessionToken === token) {
        startFallbackPoll(code, token);
        if (state.wsReconnectAttempts < 4) {
          const delay = Math.min(8000, 1000 * Math.pow(1.6, state.wsReconnectAttempts++));
          state.wsReconnectTimer = setTimeout(() => connectWs(code, token), delay);
        }
      }
    };
  }

  function handleWsMessage(msg) {
    if (!state.room) return;
    switch (msg.type) {
      case "connected": setWsIndicator(true); break;
      case "participant_joined": {
        if (!(state.room.participants || []).some((p) => p.id === msg.participant.id)) {
          state.room.participants = [...(state.room.participants || []), msg.participant];
        }
        state.room.participant_count = msg.participant_count;
        state.room.target_count = msg.target_count;
        if (msg.event) state.room.activity = [msg.event, ...(state.room.activity || [])].slice(0, 30);
        renderLobby(true);
        showToast(`${msg.participant.display_name} joined the circle!`, { avatar: initialOf(msg.participant.display_name), color: msg.participant.avatar_color });
        confetti.burst({ x: 0.56, y: 0.42, count: 55, spread: 100, power: 13 });
        sound.playPartyHorn();
        setTimeout(() => sound.playChitDrop(), 160);
        break;
      }
      case "participant_removed": {
        state.room.participants = (state.room.participants || []).filter((p) => p.id !== msg.participant_id);
        state.room.participant_count = msg.participant_count;
        state.room.target_count = msg.target_count;
        if (msg.event) state.room.activity = [msg.event, ...(state.room.activity || [])].slice(0, 30);
        renderLobby(false);
        break;
      }
      case "participant_ready_changed": {
        state.room.ready_count = msg.ready_count;
        if (state.room.participants) {
          state.room.participants = state.room.participants.map((p) => p.id === msg.participant_id ? { ...p, is_ready: msg.is_ready } : p);
        }
        if (state.room.me?.participant_id === msg.participant_id) state.room.me.is_ready = msg.is_ready;
        renderLobby(false);
        break;
      }
      case "participant_chit_updated": {
        if (state.room.participants) {
          state.room.participants = state.room.participants.map((p) => p.id === msg.participant_id ? { ...p, chit_style: msg.chit_style } : p);
        }
        if (state.room.me?.participant_id === msg.participant_id) state.room.me.chit_style = msg.chit_style;
        renderLobby(false);
        break;
      }
      case "exclusions_updated": {
        state.room.exclusions = msg.exclusions;
        if (!$("modal-confirm-draw").classList.contains("hidden")) renderExclusionChips();
        break;
      }
      case "reaction":
        spawnFloatingReaction(msg.emoji, msg.sender_name);
        sound.playReaction(msg.emoji);
        break;
      case "firework":
        confetti.playRevealEffect("fireworks");
        rooftopScene?.launchFireworks?.(3);
        sound.playReaction("firework");
        spawnFloatingReaction("🎆", msg.sender_name);
        break;
      case "chat_message":
        if (msg.chat) appendChatMessage(msg.chat, { playSound: true, showBubble: true });
        if (state.room && typeof msg.chat_count === "number") state.room.chat_count = msg.chat_count;
        break;
      case "speech":
        rooftopScene?.showSpeechBubble?.(msg.participant_id, msg.text);
        sound.playSpeech(msg.text);
        break;
      case "guesses_progress":
        state.room.guesses_count = msg.guesses_count;
        if (state.assignment) state.assignment.guesses_count = msg.guesses_count;
        renderGuessCard(state.room, state.assignment, Boolean(state.room.finale_revealed || state.finale));
        break;
      case "notes_progress":
        state.room.notes_count = msg.notes_count;
        if (state.assignment) state.assignment.notes_count = msg.notes_count;
        // Refresh private assignment flag (has_received_note) without leaking sender/text!
        if (state.activeRoomCode && state.sessionToken && state.room.me?.is_participant) {
          apiFetch(`/api/rooms/${encodeURIComponent(state.activeRoomCode)}/me/assignment`)
            .then((a) => { state.assignment = a; renderReveal(); })
            .catch(() => renderReveal());
        } else {
          renderReveal();
        }
        break;
      case "finale_notes_updated":
        state.finale = msg;
        state.room.shared_notes_count = msg.shared_notes_count ?? state.room.shared_notes_count;
        renderReveal();
        if (msg.shared && msg.receiver_name && msg.receiver_id !== state.room.me?.participant_id) {
          showToast(`${msg.receiver_name} just showed their secret 2027 note! 💌`, { avatar: "💌", color: "#FFD166" });
          confetti.burst({ x: 0.5, y: 0.45, count: 32 });
        }
        break;
      case "rematch_started":
        state.chitOpen = false;
        state.scratching = false;
        state.receivedNoteOpen = false;
        state.assignment = null;
        state.finale = null;
        state.room.status = "lobby";
        state.room.round_number = msg.round_number;
        state.room.revealed_count = 0;
        state.room.ready_count = 0;
        state.room.guesses_count = 0;
        state.room.notes_count = 0;
        state.room.shared_notes_count = 0;
        state.room.finale_revealed = false;
        if (state.room.participants) {
          state.room.participants = state.room.participants.map((p) => ({ ...p, is_ready: false }));
        }
        if (state.room.me) {
          state.room.me.is_ready = false;
          state.room.me.my_guess_id = null;
        }
        if (msg.event) state.room.activity = [msg.event, ...(state.room.activity || [])].slice(0, 30);
        showView("view-room");
        renderLobby(true);
        upsertGameRecord(state.room);
        confetti.burst({ x: 0.5, y: 0.35, count: 55 });
        sound.playDrawFanfare();
        showToast(`Round ${msg.round_number} started! Same crew, fresh draw!`, { avatar: "🔁", color: "#FFD166" });
        break;
      case "room_updated":
        state.room.name = msg.name;
        state.room.target_count = msg.target_count;
        renderLobby(false);
        break;
      case "draw_countdown":
        state.room.status = "drawn";
        state.room.participant_count = msg.total_participants;
        state.room.revealed_count = 0;
        if (msg.event) state.room.activity = [msg.event, ...(state.room.activity || [])].slice(0, 30);
        playCountdown(msg.seconds || 3);
        break;
      case "reveal_progress":
        state.room.revealed_count = msg.revealed_count;
        state.room.status = msg.status || state.room.status;
        if (state.assignment) {
          state.assignment.revealed_count = msg.revealed_count;
          state.assignment.total_participants = msg.total_participants;
          state.assignment.status = state.room.status;
        }
        const rip = $("bowl-ripple-ring");
        if (rip) {
          rip.classList.remove("rippling");
          void rip.offsetWidth;
          rip.classList.add("rippling");
        }
        if (!state.scratching && !state.chitOpen) {
          showToast("Someone just pulled their chit!", { avatar: "✨", color: "#FFD166", duration: 2400 });
        }
        renderReveal();
        break;
      case "room_completed":
        state.room.status = "completed";
        state.room.revealed_count = msg.revealed_count;
        if (state.assignment) {
          state.assignment.status = "completed";
          state.assignment.revealed_count = msg.revealed_count;
        }
        renderReveal();
        confetti.celebrate();
        sound.playCelebration();
        showToast("Everyone has opened their 2027 surprise! Happy New Year!", { avatar: "🎆", color: "#FFD166", duration: 5500 });
        break;
      case "finale_revealed":
        state.room.finale_revealed = true;
        state.finale = msg;
        recordFinaleSnapshot(state.room, msg);
        if (state.activeRoomCode && state.sessionToken && state.room.me?.is_participant) {
          apiFetch(`/api/rooms/${encodeURIComponent(state.activeRoomCode)}/me/assignment`)
            .then((a) => {
              state.assignment = a;
              recordAssignmentSnapshot(state.room, a);
              renderReveal();
            })
            .catch(() => renderReveal());
        } else {
          renderReveal();
        }
        confetti.playRevealEffect("fireworks");
        sound.playCelebration();
        showToast("Grand Finale! The full 2027 circle & secret notes are unlocked!", { avatar: "✨", color: "#FFD166", duration: 5500 });
        setTimeout(() => ($("received-note-section")?.classList.contains("hidden") ? $("finale-circle-section") : $("received-note-section"))?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
        break;
    }
  }

  /* ---------------- Actions ---------------- */
  async function handleCreateSubmit(e) {
    e.preventDefault();
    const errEl = $("create-error"); errEl.classList.add("hidden");
    const submitBtn = $("btn-submit-create"); submitBtn.disabled = true;
    const participates = $("create-host-participates").checked;
    try {
      const data = await apiFetch("/api/rooms", {
        method: "POST",
        body: JSON.stringify({
          room_name: $("create-room-name").value.trim(),
          host_name: $("create-host-name").value.trim(),
          target_count: Number($("create-target-count").value || 8),
          host_participates: participates,
          host_chit_style: participates && createStudio ? createStudio.getStyle() : null,
        }),
      }, null);
      sound.unlock();
      state.room = data.room; state.sessionToken = data.session.token; state.activeRoomCode = data.room.code;
      saveSession(data.room.code, {
        token: data.session.token,
        roomName: data.room.name,
        displayName: data.session.display_name,
        isHost: true,
        recoveryPin: data.session.recovery_pin || null,
      });
      upsertGameRecord(data.room);
      closeAllModals(false);
      navigateTo(`/room/${encodeURIComponent(data.room.code)}`);
      resetChatState();
      connectWs(data.room.code, data.session.token);
      showView("view-room");
      renderLobby(true);
      confetti.burst({ x: 0.5, y: 0.35, count: 48 });
      sound.playPartyHorn();
      showToast(`Circle ${data.room.code} is live! Share the invite link.`, { avatar: "✨", color: "#FFD166" });
    } catch (err) {
      errEl.textContent = err.message; errEl.classList.remove("hidden");
    } finally { submitBtn.disabled = false; }
  }

  async function handleJoinSubmit(e) {
    e.preventDefault();
    const errEl = $("join-error"); errEl.classList.add("hidden");
    const code = $("join-room-code").value.trim().toUpperCase();
    const displayName = $("join-display-name").value.trim();
    if (!code) { errEl.textContent = "Please enter the room code."; errEl.classList.remove("hidden"); return; }
    const submitBtn = $("btn-submit-join"); submitBtn.disabled = true;
    try {
      const data = await apiFetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
        method: "POST",
        body: JSON.stringify({ display_name: displayName, chit_style: joinStudio ? joinStudio.getStyle() : null }),
      }, null);
      sound.unlock();
      state.room = data.room; state.sessionToken = data.session.token; state.activeRoomCode = data.room.code;
      saveSession(data.room.code, {
        token: data.session.token,
        roomName: data.room.name,
        displayName: data.session.display_name,
        isHost: false,
        recoveryPin: data.session.recovery_pin || null,
      });
      upsertGameRecord(data.room);
      closeAllModals(false);
      navigateTo(`/room/${encodeURIComponent(data.room.code)}`);
      resetChatState();
      connectWs(data.room.code, data.session.token);
      loadChatMessages(data.room.code, { incremental: false });
      showView("view-room");
      renderLobby(true);
      confetti.burst({ x: 0.55, y: 0.4, count: 65 });
      sound.playPartyHorn();
      setTimeout(() => sound.playChitDrop(), 150);
      showToast(`${data.session.display_name} joined the circle!`, { avatar: initialOf(data.session.display_name), color: data.session.avatar_color });
    } catch (err) {
      errEl.textContent = err.message; errEl.classList.remove("hidden");
    } finally { submitBtn.disabled = false; }
  }

  async function handleToggleReady() {
    if (!state.room?.me?.is_participant) return;
    const next = !state.room.me.is_ready;
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/me/ready`, {
        method: "POST",
        body: JSON.stringify({ is_ready: next }),
      });
      state.room.me.is_ready = res.is_ready;
      state.room.ready_count = res.ready_count;
      if (state.room.participants) {
        state.room.participants = state.room.participants.map((p) => p.id === state.room.me.participant_id ? { ...p, is_ready: res.is_ready } : p);
      }
      renderLobby(false);
      if (next) sound.playPop();
    } catch (err) {
      showToast(err.message, { variant: "error" });
    }
  }

  function renderExclusionChips() {
    const chips = $("exclusion-chips");
    if (!chips || !state.room) return;
    const ex = state.room.exclusions || [];
    chips.innerHTML = ex.map((item) => `
      <span class="ex-chip">${esc(item.name_a)} ✕ ${esc(item.name_b)}
        <button type="button" data-del-a="${esc(item.id_a)}" data-del-b="${esc(item.id_b)}" aria-label="Remove rule">×</button>
      </span>`).join("");
    chips.querySelectorAll("[data-del-a]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/exclusions`, {
            method: "DELETE",
            body: JSON.stringify({ participant_a: btn.dataset.delA, participant_b: btn.dataset.delB }),
          });
          state.room.exclusions = res.exclusions;
          renderExclusionChips();
        } catch (err) { showToast(err.message, { variant: "error" }); }
      });
    });
  }

  async function handleAddExclusion() {
    if (!state.room) return;
    const a = $("exclusion-a").value, b = $("exclusion-b").value;
    $("confirm-draw-error").classList.add("hidden");
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/exclusions`, {
        method: "POST",
        body: JSON.stringify({ participant_a: a, participant_b: b }),
      });
      state.room.exclusions = res.exclusions;
      renderExclusionChips();
    } catch (err) {
      $("confirm-draw-error").textContent = err.message;
      $("confirm-draw-error").classList.remove("hidden");
    }
  }

  async function handleRemoveParticipant(id, name) {
    if (!state.room || !window.confirm(`Remove ${name} from the 2027 bowl?`)) return;
    try {
      state.room = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/participants/${encodeURIComponent(id)}`, { method: "DELETE" });
      renderLobby(false);
    } catch (err) { showToast(err.message, { variant: "error" }); }
  }

  function openConfirmDrawModal() {
    if (!state.room) return;
    const participants = state.room.participants || [];
    $("confirm-draw-error").classList.add("hidden");
    $("confirm-roster-count").textContent = `${participants.length} participants confirmed (${state.room.ready_count || 0} marked ready):`;
    $("confirm-roster-chips").innerHTML = participants.map((p) => `<span class="confirm-chip">${esc(p.display_name)}${p.is_ready ? " ✓" : ""}</span>`).join("");

    const optsHtml = participants.map((p) => `<option value="${esc(p.id)}">${esc(p.display_name)}</option>`).join("");
    $("exclusion-a").innerHTML = optsHtml;
    $("exclusion-b").innerHTML = optsHtml;
    if (participants.length >= 2) $("exclusion-b").selectedIndex = 1;
    $("exclusion-box").classList.toggle("hidden", participants.length < 3);
    renderExclusionChips();
    openModal("modal-confirm-draw");
  }

  async function handleConfirmStartDraw() {
    if (!state.room) return;
    const btn = $("btn-confirm-start-draw"); btn.disabled = true;
    $("confirm-draw-error").classList.add("hidden");
    try {
      sound.unlock();
      state.room = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/draw`, { method: "POST" });
      closeAllModals(false);
      setTimeout(() => { if (!state.countdownActive && !$("view-room").classList.contains("hidden")) playCountdown(3); }, 280);
    } catch (err) {
      $("confirm-draw-error").textContent = err.message;
      $("confirm-draw-error").classList.remove("hidden");
    } finally { btn.disabled = false; }
  }

  async function handleRevealChit({ useScratch = false } = {}) {
    if (!state.room) return;
    const btn = $("btn-reveal-chit");
    if (btn) btn.disabled = true;
    try {
      sound.unlock();
      const wasFirstReveal = !state.assignment?.has_revealed;
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/me/reveal`, { method: "POST" });
      state.assignment = res;
      state.room.status = res.status;
      state.room.revealed_count = res.revealed_count;
      recordAssignmentSnapshot(state.room, res);
      if (useScratch && wasFirstReveal && res.recipient) {
        state.scratching = true;
        renderReveal();
        setupScratchCanvas(res.recipient);
      } else {
        state.scratching = false;
        state.chitOpen = true;
        renderReveal();
        sound.playPaperUnwrap();
        confetti.playRevealEffect(res.recipient?.chit_style?.reveal_effect || "confetti");
      }
    } catch (err) {
      showToast(err.message, { variant: "error" });
    } finally { if (btn) btn.disabled = false; }
  }

  async function handleConfirmFinale() {
    if (!state.room) return;
    const btn = $("btn-confirm-finale"); btn.disabled = true;
    $("finale-error").classList.add("hidden");
    try {
      const data = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/finale`, { method: "POST" });
      state.finale = data;
      state.room.finale_revealed = true;
      recordFinaleSnapshot(state.room, data);
      if (state.room.me?.is_participant) {
        try {
          state.assignment = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/me/assignment`);
          recordAssignmentSnapshot(state.room, state.assignment);
        } catch { /* ignore */ }
      }
      closeAllModals();
      renderReveal();
      confetti.playRevealEffect("fireworks");
      sound.playCelebration();
      setTimeout(() => ($("received-note-section")?.classList.contains("hidden") ? $("finale-circle-section") : $("received-note-section"))?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
    } catch (err) {
      $("finale-error").textContent = err.message;
      $("finale-error").classList.remove("hidden");
    } finally { btn.disabled = false; }
  }

  async function handleSaveMyChit() {
    if (!state.room || !editStudio) return;
    const errEl = $("my-chit-error"); errEl.classList.add("hidden");
    const btn = $("btn-save-my-chit"); btn.disabled = true;
    try {
      const style = editStudio.getStyle();
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/me/chit`, { method: "PATCH", body: JSON.stringify({ chit_style: style }) });
      if (state.room.me) state.room.me.chit_style = res.chit_style;
      if (state.room.participants && state.room.me?.participant_id) {
        state.room.participants = state.room.participants.map((p) => p.id === state.room.me.participant_id ? { ...p, chit_style: res.chit_style } : p);
      }
      closeAllModals();
      renderLobby(true);
      showToast("Your custom chit is updated in the bowl!", { avatar: "🎨", color: style.accent_color });
    } catch (err) {
      errEl.textContent = err.message; errEl.classList.remove("hidden");
    } finally { btn.disabled = false; }
  }

  function openQrModal() {
    if (!state.room) return;
    $("share-link-input").value = inviteUrlFor(state.room.code);
    $("qr-img").src = `/api/rooms/${encodeURIComponent(state.room.code)}/qr`;
    $("btn-native-share").classList.toggle("hidden", !navigator.share);
    openModal("modal-qr");
  }

  async function copyText(text, msg) {
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
    }
    showToast(msg, { avatar: "✓", color: "#22C55E" });
  }

  function openEditRoomModal() {
    if (!state.room) return;
    $("edit-room-error").classList.add("hidden");
    $("edit-room-name").value = state.room.name;
    $("edit-target-count").value = state.room.target_count;
    openModal("modal-edit-room");
  }

  async function handleEditRoomSubmit(e) {
    e.preventDefault();
    if (!state.room) return;
    try {
      state.room = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}`, {
        method: "PATCH",
        body: JSON.stringify({ room_name: $("edit-room-name").value.trim(), target_count: Number($("edit-target-count").value || 8) }),
      });
      closeAllModals();
      renderLobby(false);
    } catch (err) {
      $("edit-room-error").textContent = err.message;
      $("edit-room-error").classList.remove("hidden");
    }
  }

  async function handleSubmitGuess() {
    if (!state.room) return;
    const picked = $("guess-select").value;
    if (!picked) return;
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/me/guess`, {
        method: "POST",
        body: JSON.stringify({ guessed_participant_id: picked }),
      });
      if (state.assignment) {
        state.assignment.my_guess_id = res.my_guess_id;
        state.assignment.guesses_count = res.guesses_count;
      }
      if (state.room.me) state.room.me.my_guess_id = res.my_guess_id;
      state.room.guesses_count = res.guesses_count;
      recordAssignmentSnapshot(state.room, state.assignment || { my_guess_id: res.my_guess_id });
      renderGuessCard(state.room, state.assignment, Boolean(state.room.finale_revealed || state.finale));
      sound.playPop();
      showToast("Secret guess locked in! Revealed at the Grand Finale.", { avatar: "🎯", color: "#FFD166" });
    } catch (err) {
      showToast(err.message, { variant: "error" });
    }
  }

  async function handleSendSecretNote() {
    if (!state.room) return;
    const input = $("secret-note-input");
    const btn = $("btn-send-secret-note");
    const msg = (input?.value || "").trim();
    if (!msg) {
      showToast("Write a short message first before sealing your note!", { variant: "error" });
      input?.focus();
      return;
    }
    if (btn) btn.disabled = true;
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/me/note`, {
        method: "POST",
        body: JSON.stringify({ message: msg }),
      });
      if (state.assignment) {
        state.assignment.my_note = res.my_note;
        state.assignment.my_note_sent_at = res.my_note_sent_at;
        state.assignment.notes_count = res.notes_count;
      }
      state.room.notes_count = res.notes_count;
      recordAssignmentSnapshot(state.room, state.assignment);
      renderReveal();
      sound.playChitDrop();
      confetti.burst({ x: 0.5, y: 0.5, count: 28 });
      showToast("Secret note sealed! It stays hidden until Grand Finale 💌", { avatar: "💌", color: "#FFD166" });
    } catch (err) {
      showToast(err.message, { variant: "error" });
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function handleOpenReceivedNote() {
    sound.unlock();
    state.receivedNoteOpen = true;
    sound.playPaperUnwrap();
    confetti.playRevealEffect("gold_rain");
    renderReveal();
  }

  async function handleToggleShareNote() {
    if (!state.room || !state.assignment?.received_note) return;
    const btn = $("btn-share-my-note");
    if (btn) btn.disabled = true;
    const nextShared = !Boolean(state.assignment.received_note_shared);
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/me/note/share`, {
        method: "POST",
        body: JSON.stringify({ shared: nextShared }),
      });
      state.assignment.received_note_shared = Boolean(res.shared);
      if (res.finale) {
        state.finale = res.finale;
        state.room.shared_notes_count = res.finale.shared_notes_count ?? 0;
        recordFinaleSnapshot(state.room, res.finale);
      }
      renderReveal();
      if (res.shared) {
        confetti.burst({ x: 0.5, y: 0.48, count: 38 });
        sound.playPop();
        showToast("Your secret note is now shining on the Circle Wall! 📣", { avatar: "💌", color: "#FFD166" });
        setTimeout(() => $("finale-notes-wall-wrap")?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
      } else {
        showToast("Removed your note from the Circle Wall.", { duration: 2000 });
      }
    } catch (err) {
      showToast(err.message, { variant: "error" });
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function handleRematch() {
    if (!state.room || !window.confirm("Start Round 2 with this exact crew and a fresh draw?")) return;
    try {
      const updated = await apiFetch(`/api/rooms/${encodeURIComponent(state.room.code)}/rematch`, { method: "POST" });
      state.room = updated;
      upsertGameRecord(updated);
      state.assignment = null;
      state.finale = null;
      state.chitOpen = false;
      state.scratching = false;
      showView("view-room");
      renderLobby(true);
    } catch (err) {
      showToast(err.message, { variant: "error" });
    }
  }

  async function handleRecoverSubmit(e) {
    e.preventDefault();
    const errEl = $("recover-error"); errEl.classList.add("hidden");
    const code = $("join-room-code").value.trim().toUpperCase();
    const displayName = $("recover-name").value.trim();
    const recoveryPin = $("recover-pin").value.trim();
    if (!code) { errEl.textContent = "Enter the room code above first."; errEl.classList.remove("hidden"); return; }
    try {
      const data = await apiFetch(`/api/rooms/${encodeURIComponent(code)}/recover`, {
        method: "POST",
        body: JSON.stringify({ display_name: displayName, recovery_pin: recoveryPin }),
      }, null);
      state.room = data.room; state.sessionToken = data.session.token; state.activeRoomCode = data.room.code;
      saveSession(data.room.code, {
        token: data.session.token,
        roomName: data.room.name,
        displayName: data.session.display_name,
        isHost: data.session.is_host,
        recoveryPin: data.session.recovery_pin || recoveryPin,
      });
      upsertGameRecord(data.room);
      closeAllModals(false);
      navigateTo(`/room/${encodeURIComponent(data.room.code)}`);
      resetChatState();
      connectWs(data.room.code, data.session.token);
      loadChatMessages(data.room.code, { incremental: false });
      if (data.room.status === "lobby") {
        showView("view-room");
        renderLobby(false);
      } else {
        await loadAssignmentAndShowReveal();
      }
      showToast(`Welcome back, ${data.session.display_name}!`, { avatar: "🔑", color: "#22C55E" });
    } catch (err) {
      errEl.textContent = err.message; errEl.classList.remove("hidden");
    }
  }

  /* ---------------- Wire Events ---------------- */
  document.addEventListener("click", (e) => {
    const reactBtn = e.target.closest("[data-react]");
    if (reactBtn) {
      sound.unlock();
      const emoji = reactBtn.dataset.react;
      if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        sendWsEvent({ type: "reaction", emoji });
      } else {
        spawnFloatingReaction(emoji, state.room?.me?.display_name || "You");
        sound.playReaction(emoji);
      }
      return;
    }
    const sayBtn = e.target.closest("[data-say]");
    if (sayBtn) {
      sound.unlock();
      const text = sayBtn.dataset.say;
      if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        sendWsEvent({ type: "say", text });
      } else {
        rooftopScene?.showSpeechBubble?.(state.room?.me?.participant_id, text);
        sound.playSpeech(text);
      }
      return;
    }
    const tplBtn = e.target.closest("[data-note-tpl]");
    if (tplBtn) {
      const inp = $("secret-note-input");
      if (inp) {
        inp.value = tplBtn.dataset.noteTpl;
        inp.dataset.seedKey = `${state.room?.code || ""}:${state.room?.round_number || 1}`;
        const cnt = $("secret-note-char-count");
        if (cnt) cnt.textContent = `${inp.value.length} / 280`;
        inp.focus();
      }
      return;
    }
    const trigger = e.target.closest("[data-action]");
    if (!trigger) {
      if (e.target.classList.contains("modal-backdrop")) closeAllModals();
      return;
    }
    const action = trigger.dataset.action;
    if (trigger.tagName === "A") e.preventDefault();
    switch (action) {
      case "go-home": goHome(); break;
      case "open-create": openCreateModal(); break;
      case "open-join": openJoinModal(); break;
      case "close-modal": closeAllModals(); break;
      case "open-records": openRecordsModal(); break;
      case "export-records": exportRecordsJson(); break;
      case "clear-records": clearAllRecords(); break;
      case "toggle-ambience": {
        const on = sound.toggleAmbience(); syncSoundButtons(); syncAmbienceButtons();
        showToast(on ? "Soft New Year chimes playing!" : "Background music paused.", { duration: 1600 });
        break;
      }
      case "toggle-sound": {
        const enabled = sound.toggle(); syncSoundButtons(); syncAmbienceButtons();
        showToast(enabled ? "Party sounds enabled!" : "Sounds muted.", { duration: 1600 });
        if (enabled) sound.playPop();
        break;
      }
      case "download-story-invite": downloadStoryInvitePng(); break;
      case "save-finale-png": downloadFinalePng(); break;
      case "save-note-png": downloadNotePng(); break;
      case "send-secret-note": handleSendSecretNote(); break;
      case "open-received-note": handleOpenReceivedNote(); break;
      case "toggle-share-note": handleToggleShareNote(); break;
      case "submit-guess": handleSubmitGuess(); break;
      case "start-rematch": handleRematch(); break;
      case "toggle-recover": $("form-recover").classList.toggle("hidden"); break;
      case "copy-invite": if (state.room) copyText(inviteUrlFor(state.room.code), "Invite link copied!"); break;
      case "copy-code": if (state.room) copyText(state.room.code, `Room code ${state.room.code} copied!`); break;
      case "open-qr": openQrModal(); break;
      case "native-share":
        if (state.room && navigator.share) navigator.share({ title: `Join ${state.room.name} — Let's Surprise`, text: `Join our 2027 Surprise Circle (${state.room.code})!`, url: inviteUrlFor(state.room.code) }).catch(() => {});
        break;
      case "launch-firework":
        sound.unlock();
        if (state.ws && state.ws.readyState === WebSocket.OPEN) {
          sendWsEvent({ type: "firework" });
        } else {
          confetti.playRevealEffect("fireworks");
          rooftopScene?.launchFireworks?.(3);
          sound.playReaction("firework");
          spawnFloatingReaction("🎆", state.room?.me?.display_name || "You");
        }
        break;
      case "toggle-chat": toggleChatDrawer(); break;
      case "close-chat": toggleChatDrawer(false); break;
      case "toggle-ready": handleToggleReady(); break;
      case "open-confirm-draw": openConfirmDrawModal(); break;
      case "add-exclusion": handleAddExclusion(); break;
      case "confirm-start-draw": handleConfirmStartDraw(); break;
      case "reveal-chit": handleRevealChit({ useScratch: false }); break;
      case "finish-scratch": finishScratchReveal(); break;
      case "hide-chit": state.chitOpen = false; state.scratching = false; renderReveal(); break;
      case "open-confirm-finale": $("finale-error").classList.add("hidden"); openModal("modal-confirm-finale"); break;
      case "confirm-finale": handleConfirmFinale(); break;
      case "open-edit-room": openEditRoomModal(); break;
      case "open-my-chit": openMyChitModal(); break;
      case "save-my-chit": handleSaveMyChit(); break;
    }
  });

  $("create-host-name").addEventListener("input", () => createStudio?.refreshPreview());
  $("join-display-name").addEventListener("input", () => joinStudio?.refreshPreview());
  $("create-host-participates").addEventListener("change", (e) => $("create-chit-studio-wrap").classList.toggle("hidden", !e.target.checked));
  $("join-room-code").addEventListener("input", (e) => {
    e.target.value = e.target.value.toUpperCase();
    fetchJoinPreview(e.target.value);
  });
  $("secret-note-input")?.addEventListener("input", (e) => {
    e.target.dataset.seedKey = `${state.room?.code || ""}:${state.room?.round_number || 1}`;
    const cnt = $("secret-note-char-count");
    if (cnt) cnt.textContent = `${e.target.value.length} / 280`;
  });
  $("form-create").addEventListener("submit", handleCreateSubmit);
  $("form-join").addEventListener("submit", handleJoinSubmit);
  $("form-recover")?.addEventListener("submit", handleRecoverSubmit);
  $("form-edit-room").addEventListener("submit", handleEditRoomSubmit);
  $("form-chat")?.addEventListener("submit", handleChatSubmit);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.chatOpen) toggleChatDrawer(false);
      closeAllModals();
    }
  });
  window.addEventListener("popstate", () => routeFromUrl());

  function routeFromUrl() {
    const path = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    const roomMatch = path.match(/^\/room\/([A-Za-z0-9-]+)\/?$/);
    if (roomMatch) { enterRoom(roomMatch[1]); return; }
    if (params.get("room")) { enterRoom(params.get("room")); return; }
    if (path === "/create") { showView("view-landing"); openCreateModal(); return; }
    if (path === "/join") { showView("view-landing"); openJoinModal(); return; }
    disconnectWs();
    showView("view-landing");
  }

  document.addEventListener("lets-surprise:pick-avatar", (ev) => {
    const slug = ev.detail?.slug;
    if (slug) openCreateModal({ avatarStyle: slug });
  });
  document.addEventListener("lets-surprise:quick-join", (ev) => {
    const code = (ev.detail?.code || "").trim().toUpperCase();
    if (code) enterRoom(code);
    else openJoinModal();
  });

  syncSoundButtons();
  syncAmbienceButtons();
  syncRecordsBadges();
  routeFromUrl();
})();
