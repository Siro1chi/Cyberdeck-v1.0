(() => {
  let pollTimer = null;
  let savedPin = localStorage.getItem("deck_pc_pin") || "";

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function savePin() {
    const input = document.getElementById("pc-pin-input");
    if (!input) return;
    const val = input.value.trim();
    if (!val) {
      Deck.notify("ВВЕДИ СЕКРЕТНЫЙ PIN-КОД УЗЛА");
      return;
    }
    savedPin = val;
    localStorage.setItem("deck_pc_pin", savedPin);
    Deck.beep(900, 70);
    Deck.notify("PIN-КОД СОХРАНЕН. ПОДКЛЮЧЕНИЕ...");
    const container = document.getElementById("module-container");
    if (container) renderMain(container);
  }

  function resetPin() {
    savedPin = "";
    localStorage.removeItem("deck_pc_pin");
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    Deck.beep(450, 60);
    const container = document.getElementById("module-container");
    if (container) renderAuth(container);
  }

  async function sendCommand(action, payload = "") {
    if (!savedPin) return;
    Deck.beep(850, 50);
    Deck.notify("ОТПРАВКА СКРИПТА НА УЗЕЛ...");
    await Deck.dbPut(`pc_nodes/${savedPin}/command`, {
      action,
      payload,
      ts: Date.now()
    });
    setTimeout(pollStatus, 1200);
  }

  async function pollStatus() {
    if (!savedPin) return;
    const statusBox = document.getElementById("pc-status-card");
    if (!statusBox) return;

    const st = await Deck.dbGet(`pc_nodes/${savedPin}/status`);
    if (!st) {
      statusBox.innerHTML = `
        <div class="card-row">
          <strong>УЗЕЛ НЕ ОБНАРУЖЕН</strong>
          <span class="muted-text">[OFFLINE]</span>
        </div>
        <p class="muted-text" style="margin:6px 0 0; font-size:12px;">
          Запусти cyberdeck_agent.py на ПК и введи этот же PIN-код.
        </p>
      `;
      return;
    }

    const isOnline = st.last_seen && (Date.now() - Number(st.last_seen) < 25000);
    const stateBadge = isOnline
      ? `<span class="accent-text">[ONLINE]</span>`
      : `<span class="muted-text">[OFFLINE]</span>`;

    const lastResp = st.last_response
      ? `<div style="margin-top:6px; font-size:12px; border-top:1px solid var(--border); padding-top:6px;">
           <span class="muted-text">ОТВЕТ АГЕНТА:</span> <span class="accent-text">${escapeHtml(st.last_response)}</span>
         </div>`
      : "";

    statusBox.innerHTML = `
      <div class="card-row">
        <strong>${escapeHtml(st.name || "WORKSTATION")}</strong>
        ${stateBadge}
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-top:8px; font-size:12px;">
        <div><span class="muted-text">CPU:</span> <strong>${escapeHtml(st.cpu_load || "--")}</strong></div>
        <div><span class="muted-text">UPTIME:</span> <strong>${escapeHtml(st.uptime || "--")}</strong></div>
        <div style="grid-column:1 / -1;"><span class="muted-text">RAM:</span> <strong>${escapeHtml(st.ram_used || "--")}</strong></div>
      </div>
      ${lastResp}
    `;
  }

  function renderAuth(container) {
    container.innerHTML = `
      <div class="module-header">
        <span>УПРАВЛЕНИЕ УЗЛОМ // PC-LINK</span>
        <span class="muted-text">[LOCKED]</span>
      </div>
      <div class="terminal-box" style="margin-top:12px;">
        <div class="box-header">ДОСТУП К РАБОЧЕЙ СТАНЦИИ</div>
        <p class="muted-text" style="font-size:12px; margin:8px 0;">
          Введи секретный PIN-код, указанный при настройке cyberdeck_agent.py на твоём компьютере.
        </p>
        <label class="input-label">PIN-КОД УЗЛА:</label>
        <input type="password" id="pc-pin-input" maxlength="24" placeholder="Например: 7742" autocomplete="off">
        <button id="pc-pin-save" class="cyber-btn primary" style="width:100%; margin-top:10px;">УСТАНОВИТЬ КАНАЛ СВЯЗИ</button>
      </div>
    `;
    document.getElementById("pc-pin-save").onclick = savePin;
    document.getElementById("pc-pin-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") savePin();
    });
  }

  function renderMain(container) {
    container.innerHTML = `
      <div class="module-header">
        <span>УПРАВЛЕНИЕ УЗЛОМ // PC-LINK</span>
        <button id="pc-pin-reset" class="cyber-btn small">СМЕНИТЬ PIN</button>
      </div>

      <div id="pc-status-card" class="list-card" style="margin-bottom:10px;">
        <div class="muted-text center">ОПРОС ТЕЛЕМЕТРИИ УЗЛА...</div>
      </div>

      <div class="input-label">БЫСТРЫЕ СКРИПТЫ (QUICKHACKS):</div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px;">
        <button class="cyber-btn small" onclick="window._pcCmd('lock')">БЛОКИРОВКА [WIN+L]</button>
        <button class="cyber-btn small" onclick="window._pcCmd('media_play_pause')">МЕДИА: PLAY / PAUSE</button>
        <button class="cyber-btn small" onclick="window._pcCmd('vol_mute')">ЗВУК: MUTE / UNMUTE</button>
        <button class="cyber-btn small" onclick="window._pcCmd('sleep')">СПЯЩИЙ РЕЖИМ</button>
        <button class="cyber-btn small" style="border-color:#ef4444; color:#ef4444;" onclick="window._pcCmd('shutdown')">ВЫКЛЮЧИТЬ ПК [5С]</button>
        <button class="cyber-btn small" onclick="window._pcCmd('cancel_shutdown')">ОТМЕНА ВЫКЛЮЧЕНИЯ</button>
      </div>

      <div class="terminal-box" style="padding:10px;">
        <label class="input-label">УДАЛЁННЫЙ ЗАПУСК ССЫЛКИ В БРАУЗЕРЕ ПК:</label>
        <div style="display:flex; gap:8px; margin-top:6px;">
          <input type="url" id="pc-url-input" placeholder="https://..." autocomplete="off" style="flex:1; margin:0;">
          <button id="pc-url-send" class="cyber-btn small primary">ОТКРЫТЬ</button>
        </div>
      </div>
    `;

    window._pcCmd = (act) => sendCommand(act);
    document.getElementById("pc-pin-reset").onclick = resetPin;
    document.getElementById("pc-url-send").onclick = () => {
      const urlInput = document.getElementById("pc-url-input");
      const url = urlInput ? urlInput.value.trim() : "";
      if (!url || !url.startsWith("http")) {
        Deck.notify("ВВЕДИ КОРРЕКТНУЮ ССЫЛКУ (HTTP/HTTPS)");
        return;
      }
      sendCommand("open_url", url);
      urlInput.value = "";
    };

    pollStatus();
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(pollStatus, 3000);
  }

  Deck.registerModule({
    id: "pc",
    title: "УЗЕЛ ПК",
    icon: "[PC]",
    render(container) {
      if (!savedPin) {
        renderAuth(container);
      } else {
        renderMain(container);
      }
    },
    onUnmount() {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }
  });
})();
