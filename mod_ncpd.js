(() => {
  let pollTimer = null;
  let lastRenderHash = "";
  let activeDossierUid = null;

  const PRESET_OFFENSES = [
    "Незаконный нетраннинг",
    "Взлом корпоративного узла",
    "Хранение нелегального софта",
    "Нарушение комендантского часа",
    "Угон транспортного средства",
    "Сопротивление офицерам NCPD",
    "Контрабанда киберимплантов"
  ];

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderWantedBar(level) {
    const lvl = Math.max(0, Math.min(5, Number(level) || 0));
    const filled = "#".repeat(lvl);
    const empty = "-".repeat(5 - lvl);
    const colorStyle = lvl >= 4 ? "color:#ff2a2a;" : lvl >= 2 ? "color:#eab308;" : "";
    return `<span style="font-family:monospace; font-weight:bold; ${colorStyle}">[${filled}${empty}] УР.${lvl}</span>`;
  }

  window._ncpdToggleForm = (uid) => {
    activeDossierUid = activeDossierUid === uid ? null : uid;
    Deck.beep(750, 40);
    lastRenderHash = "";
    loadDossiers();
  };

  window._ncpdAddOffense = async (uid) => {
    const presetEl = document.getElementById(`ncpd-preset-${uid}`);
    const customEl = document.getElementById(`ncpd-custom-${uid}`);
    if (!presetEl || !customEl) return;

    const reason = customEl.value.trim() || presetEl.value;
    if (!reason) return;

    const userRecord = await Deck.dbGet(`users/${uid}`);
    if (!userRecord) return;

    const currentWanted = Math.min(5, (Number(userRecord.wanted) || 0) + 1);
    const offenses = Array.isArray(userRecord.offenses) ? userRecord.offenses : [];
    const timeStr = new Date().toTimeString().slice(0, 5);

    offenses.unshift({
      reason,
      by: Deck.user.callsign,
      time: timeStr
    });

    // Храним последние 10 записей в досье
    const trimmedOffenses = offenses.slice(0, 10);

    await Deck.dbPut(`users/${uid}/wanted`, currentWanted);
    await Deck.dbPut(`users/${uid}/offenses`, trimmedOffenses);

    Deck.beep(950, 80);
    Deck.notify(`ОРДЕР ОБНОВЛЕН: ${userRecord.callsign || "ОБЪЕКТ"}`);
    activeDossierUid = null;
    lastRenderHash = "";
    loadDossiers();
  };

  window._ncpdBribeClear = async (uid) => {
    const BRIBE_COST = 100;
    if ((Number(Deck.user.balance) || 0) < BRIBE_COST) {
      Deck.notify("НЕДОСТАТОЧНО СРЕДСТВ ДЛЯ ПОДКУПА (НУЖНО 100 €\$)");
      Deck.beep(300, 120);
      return;
    }

    const userRecord = await Deck.dbGet(`users/${uid}`);
    if (!userRecord) return;

    // Списываем 100 €$ у текущего пользователя
    Deck.user.balance = Math.max(0, (Number(Deck.user.balance) || 0) - BRIBE_COST);
    const balEl = document.getElementById("ui-balance");
    if (balEl) balEl.textContent = `${Deck.user.balance} €\$`;
    localStorage.setItem("deck_user", JSON.stringify(Deck.user));
    await Deck.dbPut(`users/${Deck.user.id}/balance`, Deck.user.balance);

    // Сбрасываем розыск цели
    await Deck.dbPut(`users/${uid}/wanted`, 0);
    const offenses = Array.isArray(userRecord.offenses) ? userRecord.offenses : [];
    offenses.unshift({
      reason: "АРХИВ ОЧИЩЕН [ВЗЛОМ / ПОДКУП]",
      by: "SYSTEM",
      time: new Date().toTimeString().slice(0, 5)
    });
    await Deck.dbPut(`users/${uid}/offenses`, offenses.slice(0, 10));

    Deck.beep(1100, 90);
    Deck.notify(`РОЗЫСК СНЯТ (-${BRIBE_COST} €\$)`);
    activeDossierUid = null;
    lastRenderHash = "";
    loadDossiers();
  };

  async function loadDossiers() {
    const listEl = document.getElementById("ncpd-list");
    const searchEl = document.getElementById("ncpd-search");
    if (!listEl) return;

    const query = searchEl ? searchEl.value.trim().toLowerCase() : "";
    const data = await Deck.dbGet("users");

    if (!data) {
      if (lastRenderHash !== "empty") {
        listEl.innerHTML = `<div class="muted-text center">БАЗА ДАННЫХ ГРАЖДАН ПУСТА.</div>`;
        lastRenderHash = "empty";
      }
      return;
    }

    const users = Object.entries(data)
      .map(([id, val]) => ({ id, ...val }))
      .filter((u) => {
        if (!query) return true;
        const name = (u.callsign || "").toLowerCase();
        const role = (u.role || "").toLowerCase();
        return name.includes(query) || role.includes(query);
      })
      .sort((a, b) => (Number(b.wanted) || 0) - (Number(a.wanted) || 0));

    const hash =
      users
        .map((u) => `${u.id}:${u.wanted || 0}:${(u.offenses || []).length}`)
        .join("|") +
      `::${activeDossierUid}::${query}`;

    if (hash === lastRenderHash) return;
    lastRenderHash = hash;

    if (users.length === 0) {
      listEl.innerHTML = `<div class="muted-text center">СОВПАДЕНИЙ В РЕЕСТРЕ НЕ НАЙДЕНО.</div>`;
      return;
    }

    listEl.innerHTML = users
      .map((u) => {
        const wanted = Number(u.wanted) || 0;
        const offenses = Array.isArray(u.offenses) ? u.offenses : [];
        const isOpen = activeDossierUid === u.id;

        const offensesHtml =
          offenses.length > 0
            ? offenses
                .slice(0, 4)
                .map(
                  (o) =>
                    `<div style="font-size:11px; margin-top:3px; opacity:0.85;">[${escapeHtml(o.time || "--:--")}] ${escapeHtml(o.reason)} <span class="muted-text">(${escapeHtml(o.by || "NCPD")})</span></div>`
                )
                .join("")
            : `<div class="muted-text" style="font-size:11px; margin-top:4px;">НАРУШЕНИЙ НЕ ЗАФИКСИРОВАНО</div>`;

        const presetOptions = PRESET_OFFENSES.map(
          (p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`
        ).join("");

        const editFormHtml = isOpen
          ? `
            <div style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border);">
              <label class="input-label">ВЫБРАТЬ СТАТЬЮ:</label>
              <select id="ncpd-preset-${u.id}" style="margin-bottom:6px;">
                ${presetOptions}
              </select>
              <input type="text" id="ncpd-custom-${u.id}" maxlength="60" placeholder="Или впиши свое нарушение..." autocomplete="off">
              <div style="display:flex; gap:6px; margin-top:6px;">
                <button class="cyber-btn small primary" style="flex:1;" onclick="window._ncpdAddOffense('${u.id}')">+ НАКИНУТЬ РОЗЫСК</button>
                ${
                  wanted > 0
                    ? `<button class="cyber-btn small" style="flex:1;" onclick="window._ncpdBribeClear('${u.id}')">ОЧИСТИТЬ [100 €\$]</button>`
                    : ""
                }
              </div>
            </div>
          `
          : "";

        return `
          <div class="list-card">
            <div class="card-row">
              <strong>${escapeHtml(u.callsign || "НЕИЗВЕСТНЫЙ")} <small>[${escapeHtml(u.role || "ГРАЖДАНИН")}]</small></strong>
              ${renderWantedBar(wanted)}
            </div>
            <div style="margin-top:4px;">
              ${offensesHtml}
            </div>
            <div class="card-row" style="margin-top:8px;">
              <span class="muted-text" style="font-size:11px;">ID: ${escapeHtml(u.id.slice(-6).toUpperCase())}</span>
              <button class="cyber-btn small" onclick="window._ncpdToggleForm('${u.id}')">${isOpen ? "ЗАКРЫТЬ ДОСЬЕ" : "ИЗМЕНИТЬ СТАТУС"}</button>
            </div>
            ${editFormHtml}
          </div>
        `;
      })
      .join("");
  }

  Deck.registerModule({
    id: "ncpd",
    title: "NCPD",
    icon: "[PD]",
    render(container) {
      lastRenderHash = "";
      activeDossierUid = null;
      container.innerHTML = `
        <div class="module-header">
          <span>БАЗА ДАННЫХ // NCPD-NET</span>
          <span class="muted-text">РЕЕСТР</span>
        </div>

        <div style="margin-bottom:8px;">
          <input type="text" id="ncpd-search" placeholder="Поиск по позывному или классу..." autocomplete="off">
        </div>

        <div id="ncpd-list" class="scroll-list">
          <div class="muted-text center">ЗАГРУЗКА АРХИВОВ ПОЛИЦИИ...</div>
        </div>
      `;

      document.getElementById("ncpd-search").addEventListener("input", () => {
        lastRenderHash = "";
        loadDossiers();
      });

      loadDossiers();
      pollTimer = setInterval(loadDossiers, 4000);
    },
    onUnmount() {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }
  });
})();
