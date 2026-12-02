(() => {
  let pollTimer = null;
  let lastScreenTs = 0;
  let lastClipTs = 0;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getSavedPin() {
    return localStorage.getItem("deck_pc_pin") || "";
  }

  async function sendPcCommand(action, payload = "") {
    const pin = getSavedPin();
    if (!pin) {
      Deck.notify("СНАЧАЛА ВВЕДИ PIN-КОД УЗЛА");
      return;
    }
    Deck.beep(850, 50);
    await Deck.dbPut(`pc_nodes/${pin}/command`, {
      action,
      payload,
      ts: Date.now()
    });
    Deck.notify(`КОМАНДА ОТПРАВЛЕНА: ${action.toUpperCase()}`);
    setTimeout(pollNodeData, 1600);
  }

  async function pollNodeData() {
    const pin = getSavedPin();
    if (!pin) return;

    const status = await Deck.dbGet(`pc_nodes/${pin}/status`);
    const statusBadge = document.getElementById("pc-online-badge");
    const nameEl = document.getElementById("pc-name");
    const cpuEl = document.getElementById("pc-cpu");
    const gpuEl = document.getElementById("pc-gpu");
    const ramEl = document.getElementById("pc-ram");
    const uptimeEl = document.getElementById("pc-uptime");
    const respEl = document.getElementById("pc-last-resp");

    if (!status) {
      if (statusBadge) {
        statusBadge.textContent = "[OFFLINE]";
        statusBadge.style.color = "var(--muted)";
      }
      return;
    }

    const isOnline = Date.now() - (status.last_seen || 0) < 25000;
    if (statusBadge) {
      statusBadge.textContent = isOnline ? "[ONLINE]" : "[OFFLINE]";
      statusBadge.style.color = isOnline ? "var(--accent)" : "var(--muted)";
    }
    if (nameEl) nameEl.textContent = status.name || "MAINFRAME";
    if (cpuEl) cpuEl.textContent = status.cpu_load || "--";
    if (gpuEl) gpuEl.textContent = status.gpu_load || "N/A";
    if (ramEl) ramEl.textContent = status.ram_used || "--";
    if (uptimeEl) uptimeEl.textContent = status.uptime || "--";
    if (respEl && status.last_response) {
      respEl.textContent = `> ${status.last_response}`;
    }

    // Проверка нового скриншота
    const screenData = await Deck.dbGet(`pc_nodes/${pin}/screenshot`);
    if (screenData && screenData.image && screenData.ts && screenData.ts !== lastScreenTs) {
      lastScreenTs = screenData.ts;
      const box = document.getElementById("pc-screen-box");
      const img = document.getElementById("pc-screen-img");
      if (box && img) {
        img.src = screenData.image;
        box.classList.remove("hidden");
      }
    }

    // Проверка буфера обмена ПК
    const clipData = await Deck.dbGet(`pc_nodes/${pin}/clipboard`);
    if (clipData && typeof clipData.text === "string" && clipData.ts && clipData.ts !== lastClipTs) {
      lastClipTs = clipData.ts;
      const clipInput = document.getElementById("pc-clip-text");
      if (clipInput) {
        clipInput.value = clipData.text;
        Deck.notify("БУФЕР ОБМЕНА ПК ПОЛУЧЕН");
      }
    }
  }

  function renderAuthView(container) {
    container.innerHTML = `
      <div class="module-header">
        <span>УПРАВЛЕНИЕ ПК // ДОСТУП ЗАКРЫТ</span>
        <span class="muted-text">[LOCKED]</span>
      </div>
      <div class="terminal-box" style="margin-top:12px;">
        <div class="box-header">АВТОРИЗАЦИЯ УЗЛА</div>
        <p class="muted-text">Введи секретный PIN-код, указанный при настройке агента на компьютере.</p>
        <label class="input-label">PIN-КОД УЗЛА:</label>
        <input type="password" id="pc-pin-input" maxlength="24" placeholder="Например: 7742" autocomplete="off">
        <button id="pc-pin-save" class="cyber-btn primary" style="width:100%; margin-top:12px;">ПОДКЛЮЧИТЬСЯ К УЗЛУ</button>
      </div>
    `;

    document.getElementById("pc-pin-save").onclick = () => {
      const val = document.getElementById("pc-pin-input").value.trim();
      if (!val) {
        Deck.notify("ВВЕДИ PIN-КОД");
        return;
      }
      localStorage.setItem("deck_pc_pin", val);
      Deck.beep(950, 70);
      renderControlView(container);
    };
  }

  function renderControlView(container) {
    lastScreenTs = 0;
    lastClipTs = 0;

    container.innerHTML = `
      <div class="module-header">
        <span>УЗЕЛ: <span id="pc-name">MAINFRAME</span></span>
        <div style="display:flex; align-items:center; gap:8px;">
          <span id="pc-online-badge" style="font-weight:bold;">[SCAN...]</span>
          <button id="pc-reset-pin" class="cyber-btn small">СБРОС PIN</button>
        </div>
      </div>

      <!-- Телеметрия железа -->
      <div class="list-card" style="margin-bottom:10px;">
        <div class="card-row">
          <span class="muted-text">CPU: <strong id="pc-cpu" class="accent-text">--</strong></span>
          <span class="muted-text">GPU: <strong id="pc-gpu" class="accent-text">--</strong></span>
        </div>
        <div class="card-row" style="margin-top:4px;">
          <span class="muted-text">RAM: <strong id="pc-ram" style="color:var(--text);">--</strong></span>
          <span class="muted-text">UP: <strong id="pc-uptime" style="color:var(--text);">--</strong></span>
        </div>
        <div id="pc-last-resp" class="muted-text" style="margin-top:6px; border-top:1px dashed var(--border); padding-top:4px;">
          > ОЖИДАНИЕ ТЕЛЕМЕТРИИ...
        </div>
      </div>

      <!-- Скриншот экрана -->
      <div id="pc-screen-box" class="list-card hidden" style="margin-bottom:10px;">
        <div class="card-row" style="margin-bottom:6px;">
          <span class="accent-text" style="font-size:11px;">[ПЕРЕХВАТ ВИДЕОПОТОКА]</span>
          <button id="pc-screen-close" class="cyber-btn small">СКРЫТЬ</button>
        </div>
        <img id="pc-screen-img" src="" alt="Screenshot" style="width:100%; border:1px solid var(--border); display:block;">
      </div>

      <!-- Питание и система -->
      <div class="input-label">СИСТЕМА И БЕЗОПАСНОСТЬ:</div>
      <div class="quickhack-grid">
        <button class="cyber-btn small primary" data-cmd="stealth">СТЕЛС [WIN+D / MUTE]</button>
        <button class="cyber-btn small" data-cmd="lock">БЛОКИРОВКА ЭКРАНА</button>
        <button class="cyber-btn small" data-cmd="screenshot">СКРИНШОТ ЭКРАНА</button>
        <button class="cyber-btn small" data-cmd="kill_active">УБИТЬ АКТИВНОЕ ОКНО</button>
        <button class="cyber-btn small" data-cmd="sleep">СПЯЩИЙ РЕЖИМ</button>
        <button class="cyber-btn small" data-cmd="shutdown">ВЫКЛЮЧИТЬ ПК [5С]</button>
        <button class="cyber-btn small" data-cmd="cancel_shutdown" style="grid-column: span 2;">ОТМЕНИТЬ ВЫКЛЮЧЕНИЕ</button>
      </div>

      <!-- Мультимедиа и звук -->
      <div class="input-label" style="margin-top:12px;">ЗВУК И МУЛЬТИМЕДИА:</div>
      <div class="quickhack-grid" style="grid-template-columns: repeat(3, 1fr);">
        <button class="cyber-btn small" data-cmd="media_prev">ПРЕД. ТРЕК</button>
        <button class="cyber-btn small primary" data-cmd="media_play_pause">PLAY / PAUSE</button>
        <button class="cyber-btn small" data-cmd="media_next">СЛЕД. ТРЕК</button>
        <button class="cyber-btn small" data-cmd="vol_down">ЗВУК -10%</button>
        <button class="cyber-btn small" data-cmd="vol_mute">MUTE</button>
        <button class="cyber-btn small" data-cmd="vol_up">ЗВУК +10%</button>
      </div>

      <!-- Быстрый запуск -->
      <div class="input-label" style="margin-top:12px;">ЗАПУСК ПРОГРАММ:</div>
      <div class="quickhack-grid">
        <button class="cyber-btn small" data-app="steam">STEAM</button>
        <button class="cyber-btn small" data-app="discord">DISCORD</button>
        <button class="cyber-btn small" data-app="browser">БРАУЗЕР</button>
        <button class="cyber-btn small" data-app="taskmgr">ДИСПЕТЧЕР ЗАДАЧ</button>
      </div>

      <!-- Буфер обмена -->
      <div class="input-label" style="margin-top:12px;">ОБЛАЧНЫЙ БУФЕР ОБМЕНА:</div>
      <textarea id="pc-clip-text" rows="2" placeholder="Текст для отправки на ПК или полученный из буфера компьютера..."></textarea>
      <div style="display:flex; gap:6px; margin-top:6px;">
        <button id="pc-clip-send" class="cyber-btn small primary" style="flex:1;">В БУФЕР ПК</button>
        <button id="pc-clip-get" class="cyber-btn small" style="flex:1;">ЗАБРАТЬ С ПК</button>
        <button id="pc-clip-copy" class="cyber-btn small">КОПИРОВАТЬ</button>
      </div>

      <!-- Ссылка или всплывающее окно -->
      <div class="input-label" style="margin-top:12px;">ПЕРЕДАЧА ССЫЛКИ ИЛИ ОКНА НА ЭКРАН:</div>
      <input type="text" id="pc-payload-input" placeholder="https://... или текст сообщения на экран" autocomplete="off">
      <div style="display:flex; gap:6px; margin-top:6px; margin-bottom:10px;">
        <button id="pc-open-url" class="cyber-btn small" style="flex:1;">ОТКРЫТЬ ССЫЛКУ</button>
        <button id="pc-send-popup" class="cyber-btn small primary" style="flex:1;">ОКНО НА ЭКРАН</button>
      </div>
    `;

    document.getElementById("pc-reset-pin").onclick = () => {
      localStorage.removeItem("deck_pc_pin");
      if (pollTimer) clearInterval(pollTimer);
      renderAuthView(container);
    };

    document.getElementById("pc-screen-close").onclick = () => {
      document.getElementById("pc-screen-box").classList.add("hidden");
    };

    container.querySelectorAll("[data-cmd]").forEach((btn) => {
      btn.onclick = () => sendPcCommand(btn.getAttribute("data-cmd"));
    });

    container.querySelectorAll("[data-app]").forEach((btn) => {
      btn.onclick = () => sendPcCommand("launch_app", btn.getAttribute("data-app"));
    });

    document.getElementById("pc-clip-send").onclick = () => {
      const txt = document.getElementById("pc-clip-text").value;
      if (!txt.trim()) {
        Deck.notify("ВВЕДИ ТЕКСТ ДЛЯ БУФЕРА");
        return;
      }
      sendPcCommand("set_clipboard", txt);
    };

    document.getElementById("pc-clip-get").onclick = () => {
sendPcCommand("get_clipboard");
};
document.getElementById("pc-clip-copy").onclick = async () => {
const txt = document.getElementById("pc-clip-text").value;
if (!txt) return;
try {
await navigator.clipboard.writeText(txt);
Deck.notify("СКОПИРОВАНО В БУФЕР ТЕЛЕФОНА");
} catch (e) {
Deck.notify("НЕТ ДОСТУПА К БУФЕРУ ТЕЛЕФОНА");
}
};
document.getElementById("pc-open-url").onclick = () => {
const val = document.getElementById("pc-payload-input").value.trim();
if (!val.startsWith("http")) {
Deck.notify("ССЫЛКА ДОЛЖНА НАЧИНАТЬСЯ С HTTP/HTTPS");
return;
}
sendPcCommand("open_url", val);
};
document.getElementById("pc-send-popup").onclick = () => {
const val = document.getElementById("pc-payload-input").value.trim();
if (!val) {
Deck.notify("ВВЕДИ ТЕКСТ СООБЩЕНИЯ");
return;
}
sendPcCommand("popup", val);
};
pollNodeData();
pollTimer = setInterval(pollNodeData, 3000);
}
Deck.registerModule({
id: "pc",
title: "ПК",
icon: "PC",
render(container) {
if (!getSavedPin()) {
renderAuthView(container);
} else {
renderControlView(container);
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