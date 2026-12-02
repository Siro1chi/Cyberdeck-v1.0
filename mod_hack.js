(() => {
  const HEX_POOL = ["1C", "55", "BD", "E9", "7A", "FF"];
  let gameTimer = null;
  let gameState = null;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function encodePacket(text, diff) {
    const raw = JSON.stringify({ t: text, d: diff, ts: Date.now() });
    const bytes = new TextEncoder().encode(raw);
    let bin = "";
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin);
  }

  function decodePacket(b64) {
    try {
      const bin = atob(b64.trim());
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const raw = new TextDecoder().decode(bytes);
      const obj = JSON.parse(raw);
      if (obj && typeof obj.t === "string") return obj;
    } catch (e) {}
    return null;
  }

  function generateMatrix(size, seqLen) {
    const grid = [];
    for (let r = 0; r < size; r++) {
      const row = [];
      for (let c = 0; c < size; c++) {
        row.push(HEX_POOL[Math.floor(Math.random() * HEX_POOL.length)]);
      }
      grid.push(row);
    }

    // Генерируем гарантированно проходимую последовательность по правилам матрицы (строка -> столбец -> строка...)
    const visited = new Set();
    const sequence = [];
    let r = 0;
    let c = Math.floor(Math.random() * size);
    let pickRow = false;

    for (let step = 0; step < seqLen; step++) {
      visited.add(`${r},${c}`);
      sequence.push(grid[r][c]);
      if (step === seqLen - 1) break;

      const candidates = [];
      if (pickRow) {
        for (let nc = 0; nc < size; nc++) {
          if (!visited.has(`${r},${nc}`)) candidates.push([r, nc]);
        }
      } else {
        for (let nr = 0; nr < size; nr++) {
          if (!visited.has(`${nr},${c}`)) candidates.push([nr, c]);
        }
      }

      if (candidates.length === 0) break;
      const next = candidates[Math.floor(Math.random() * candidates.length)];
      r = next[0];
      c = next[1];
      pickRow = !pickRow;
    }

    return { grid, sequence };
  }

  function stopGameTimer() {
    if (gameTimer) {
      clearInterval(gameTimer);
      gameTimer = null;
    }
  }

  function startBreachGame(mode, payloadObj, rawB64) {
    stopGameTimer();
    const diff = payloadObj?.d || "4x4";
    const size = diff === "5x5" ? 5 : 4;
    const seqLen = diff === "5x5" ? 4 : 3;
    const maxBuffer = seqLen + 2;
    const timeLimit = diff === "5x5" ? 25 : 20;

    const { grid, sequence } = generateMatrix(size, seqLen);

    gameState = {
      mode, // "decrypt" или "mine"
      payloadObj,
      rawB64,
      size,
      grid,
      sequence,
      buffer: [],
      usedCells: new Set(),
      activeAxis: "row", // "row" или "col"
      activeIndex: 0,
      timeLeft: timeLimit,
      maxBuffer,
      finished: false
    };

    renderBreachUI();

    gameTimer = setInterval(() => {
      if (!gameState || gameState.finished) return;
      gameState.timeLeft -= 1;
      const timerEl = document.getElementById("breach-timer");
      if (timerEl) timerEl.textContent = `${gameState.timeLeft} СЕК`;

      if (gameState.timeLeft <= 0) {
        finishBreach(false, "ВРЕМЯ ВЫШЛО // СОЕДИНЕНИЕ РАЗОРВАНО");
      }
    }, 1000);
  }

  function checkSubsequence(buffer, target) {
    if (buffer.length < target.length) return false;
    for (let i = 0; i <= buffer.length - target.length; i++) {
      let match = true;
      for (let j = 0; j < target.length; j++) {
        if (buffer[i + j] !== target[j]) {
          match = false;
          break;
        }
      }
      if (match) return true;
    }
    return false;
  }

  async function finishBreach(success, message) {
    if (!gameState || gameState.finished) return;
    gameState.finished = true;
    stopGameTimer();

    const statusEl = document.getElementById("breach-status");
    const resultBox = document.getElementById("breach-result");

    if (success) {
      Deck.beep(1050, 120);
      if (statusEl) {
        statusEl.textContent = message;
        statusEl.className = "accent-text";
      }
      if (gameState.mode === "decrypt" && gameState.payloadObj) {
        if (resultBox) {
          resultBox.innerHTML = `
            <div class="terminal-box" style="margin-top:10px; border-color:var(--accent);">
              <div class="input-label">РАСШИФРОВАННЫЕ ДАННЫЕ:</div>
              <div style="font-size:14px; word-break:break-word; margin-top:6px;">${escapeHtml(gameState.payloadObj.t)}</div>
            </div>
          `;
        }
      } else if (gameState.mode === "mine") {
        const reward = Math.floor(Math.random() * 71) + 50; // 50..120 €$
        localStorage.setItem("last_mine_ts", String(Date.now()));
        Deck.user.balance = (Number(Deck.user.balance) || 0) + reward;
        localStorage.setItem("deck_user", JSON.stringify(Deck.user));
        const balEl = document.getElementById("ui-balance");
        if (balEl) balEl.textContent = `${Deck.user.balance} €$`;
        await Deck.dbPut(`users/${Deck.user.id}/balance`, Deck.user.balance);

        if (resultBox) {
          resultBox.innerHTML = `
            <div class="terminal-box" style="margin-top:10px; border-color:var(--accent);">
              <div class="accent-text">ИЗВЛЕЧЕНО ИЗ УЗЛА: +${reward} €$</div>
              <div class="muted-text" style="font-size:11px; margin-top:4px;">Следующий взлом узла доступен через 30 минут.</div>
            </div>
          `;
        }
      }
    } else {
      Deck.beep(260, 180);
      if (statusEl) {
        statusEl.textContent = message;
        statusEl.style.color = "#ef4444";
      }
      if (resultBox) {
        resultBox.innerHTML = `
          <button class="cyber-btn small" style="margin-top:10px; width:100%;" id="breach-retry-btn">ПОВТОРИТЬ ПОПЫТКУ</button>
        `;
        const retryBtn = document.getElementById("breach-retry-btn");
        if (retryBtn) {
          retryBtn.onclick = () => startBreachGame(gameState.mode, gameState.payloadObj, gameState.rawB64);
        }
      }
    }
  }

  window._hackCellClick = (r, c) => {
    if (!gameState || gameState.finished) return;
    const key = `${r},${c}`;
    if (gameState.usedCells.has(key)) return;

    const validAxis =
      (gameState.activeAxis === "row" && r === gameState.activeIndex) ||
      (gameState.activeAxis === "col" && c === gameState.activeIndex);

    if (!validAxis) {
      Deck.beep(280, 40);
      return;
    }

    Deck.beep(820, 45);
    gameState.usedCells.add(key);
    gameState.buffer.push(gameState.grid[r][c]);

    if (gameState.activeAxis === "row") {
      gameState.activeAxis = "col";
      gameState.activeIndex = c;
    } else {
      gameState.activeAxis = "row";
      gameState.activeIndex = r;
    }

    if (checkSubsequence(gameState.buffer, gameState.sequence)) {
      renderBreachUI();
      finishBreach(true, "ДОСТУП РАЗРЕШЁН // ПРОТОКОЛ ВЗЛОМАН");
      return;
    }

    if (gameState.buffer.length >= gameState.maxBuffer) {
      renderBreachUI();
      finishBreach(false, "БУФЕР ПЕРЕПОЛНЕН // СБОЙ ВЗЛОМА");
      return;
    }

    renderBreachUI();
  };

  function renderBreachUI() {
    const area = document.getElementById("hack-game-area");
    if (!area || !gameState) return;

    const seqHtml = gameState.sequence
      .map((byte) => `<span style="padding:3px 7px; border:1px solid var(--accent); margin-right:4px; font-weight:bold;">${byte}</span>`)
      .join("");

    const bufSlots = [];
    for (let i = 0; i < gameState.maxBuffer; i++) {
      const val = gameState.buffer[i] || "__";
      bufSlots.push(`<span style="padding:3px 6px; border:1px solid var(--border); margin-right:4px; opacity:${gameState.buffer[i] ? "1" : "0.4"};">${val}</span>`);
    }

    let gridHtml = `<div style="display:grid; grid-template-columns:repeat(${gameState.size}, 1fr); gap:6px; margin-top:10px;">`;
    for (let r = 0; r < gameState.size; r++) {
      for (let c = 0; c < gameState.size; c++) {
        const used = gameState.usedCells.has(`${r},${c}`);
        const isAvailable =
          !used &&
          !gameState.finished &&
          ((gameState.activeAxis === "row" && r === gameState.activeIndex) ||
            (gameState.activeAxis === "col" && c === gameState.activeIndex));

        const bg = used
          ? "rgba(255,255,255,0.03)"
          : isAvailable
          ? "rgba(255,255,255,0.12)"
          : "transparent";
        const border = isAvailable ? "var(--accent)" : "var(--border)";
        const color = used ? "var(--muted)" : isAvailable ? "var(--accent)" : "var(--text)";

        gridHtml += `
          <button
            onclick="window._hackCellClick(${r}, ${c})"
            style="padding:10px 4px; background:${bg}; border:1px solid ${border}; color:${color}; font-family:inherit; font-size:14px; font-weight:bold; cursor:${isAvailable ? "pointer" : "default"};"
          >${used ? "--" : gameState.grid[r][c]}</button>
        `;
      }
    }
    gridHtml += `</div>`;

    area.innerHTML = `
      <div class="terminal-box" style="padding:10px; margin-top:10px;">
        <div class="card-row">
          <span id="breach-status" class="muted-text">ВЫБЕРИ БАЙТ В ПОДСВЕЧЕННОЙ ЛИНИИ</span>
          <span id="breach-timer" class="balance">${gameState.timeLeft} СЕК</span>
        </div>
        <div style="margin-top:8px; font-size:12px;">
          <div class="muted-text" style="margin-bottom:4px;">ТРЕБУЕМАЯ ПОСЛЕДОВАТЕЛЬНОСТЬ:</div>
          <div>${seqHtml}</div>
        </div>
        <div style="margin-top:8px; font-size:12px;">
          <div class="muted-text" style="margin-bottom:4px;">БУФЕР ПАМЯТИ (${gameState.buffer.length}/${gameState.maxBuffer}):</div>
          <div>${bufSlots.join("")}</div>
        </div>
        ${gridHtml}
        <div id="breach-result"></div>
      </div>
    `;
  }

  function handleEncrypt(sendToChat) {
    const textEl = document.getElementById("hack-plain-input");
    const diffEl = document.getElementById("hack-diff-select");
    const outEl = document.getElementById("hack-encoded-output");

    const text = textEl.value.trim();
    if (!text) {
      Deck.notify("ВВЕДИ ТЕКСТ ДЛЯ ШИФРОВАНИЯ");
      return;
    }
    const diff = diffEl.value;
    const packet = encodePacket(text, diff);
    outEl.value = packet;
    Deck.beep(900, 60);

    if (sendToChat) {
      Deck.dbPost("chat", {
        uid: Deck.user.id,
        callsign: Deck.user.callsign,
        role: Deck.user.role,
        type: "crypt",
        difficulty: diff,
        payload: packet,
        ts: Date.now()
      }).then(() => {
        textEl.value = "";
        Deck.notify("КРИПТО-ПАКЕТ ОТПРАВЛЕН В ОБЩИЙ ЭФИР");
        Deck.switchTab("net");
      });
    } else {
      Deck.notify("ПАКЕТ ЗАПЕЧАТАН");
    }
  }

  function handleDecryptStart() {
    const raw = document.getElementById("hack-cipher-input").value.trim();
    if (!raw) {
      Deck.notify("ВСТАВЬ ЗАШИФРОВАННЫЙ КОД ПАКЕТА");
      return;
    }
    const parsed = decodePacket(raw);
    if (!parsed) {
      Deck.notify("ОШИБКА: ПОВРЕЖДЁННЫЙ КРИПТО-ПАКЕТ");
      Deck.beep(280, 120);
      return;
    }
    startBreachGame("decrypt", parsed, raw);
  }

  function handleMiningStart() {
    const lastTs = Number(localStorage.getItem("last_mine_ts") || 0);
    const cooldown = 30 * 60 * 1000; // 30 минут
    const left = cooldown - (Date.now() - lastTs);

    if (left > 0) {
      const mins = Math.ceil(left / 60000);
      Deck.notify(`УЗЕЛ ПЕРЕГРЕТ // ОЖИДАНИЕ ${mins} МИН.`);
      Deck.beep(300, 100);
      return;
    }
    startBreachGame("mine", { d: "5x5" }, null);
  }

  Deck.registerModule({
    id: "hack",
    title: "ШИФРАТОР",
    icon: "[#]",
    render(container) {
      stopGameTimer();
      const pending = sessionStorage.getItem("pending_crypt") || "";
      if (pending) sessionStorage.removeItem("pending_crypt");

      container.innerHTML = `
        <div class="module-header">
          <span>КРИПТОГРАФИЯ // BREACH-PROTOCOL</span>
          <button id="hack-mine-btn" class="cyber-btn small">ДАТА-МАЙНИНГ [+$]</button>
        </div>

        <div class="scroll-list">
          <div class="terminal-box" style="padding:10px; margin-bottom:10px;">
            <div class="input-label">1. ЗАПЕЧАТАТЬ СООБЩЕНИЕ:</div>
            <input type="text" id="hack-plain-input" maxlength="200" placeholder="Секретный текст..." autocomplete="off">
            <div style="display:flex; gap:8px; margin-top:8px;">
              <select id="hack-diff-select" style="flex:1;">
                <option value="4x4">ЗАЩИТА: 4x4 (БАЗОВАЯ)</option>
                <option value="5x5">ЗАЩИТА: 5x5 (СЛОЖНАЯ)</option>
              </select>
              <button id="hack-enc-btn" class="cyber-btn small">КОД</button>
              <button id="hack-send-btn" class="cyber-btn small primary">В ЧАТ</button>
            </div>
            <input type="text" id="hack-encoded-output" readonly placeholder="Здесь появится крипто-пакет..." style="margin-top:8px; font-size:11px;">
          </div>

          <div class="terminal-box" style="padding:10px;">
            <div class="input-label">2. РАСШИФРОВКА ПАКЕТА (ВЗЛОМ):</div>
            <input type="text" id="hack-cipher-input" value="${escapeHtml(pending)}" placeholder="Вставь крипто-пакет из чата..." autocomplete="off">
            <button id="hack-dec-btn" class="cyber-btn primary" style="width:100%; margin-top:8px;">ЗАПУСТИТЬ ВЗЛОМ ПРОТОКОЛА</button>
          </div>

          <div id="hack-game-area"></div>
        </div>
      `;

      document.getElementById("hack-enc-btn").onclick = () => handleEncrypt(false);
      document.getElementById("hack-send-btn").onclick = () => handleEncrypt(true);
      document.getElementById("hack-dec-btn").onclick = handleDecryptStart;
      document.getElementById("hack-mine-btn").onclick = handleMiningStart;

      if (pending) {
        handleDecryptStart();
      }
    },
    onUnmount() {
      stopGameTimer();
      gameState = null;
    }
  });
})();
