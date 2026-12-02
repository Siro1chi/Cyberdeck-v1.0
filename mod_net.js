(() => {
  let pollTimer = null;
  let lastRenderHash = "";

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatTime(ts) {
    const d = new Date(ts || Date.now());
    return d.toTimeString().slice(0, 5);
  }

  function renderMessageBody(msg) {
    const text = escapeHtml(msg.text || "");
    if (msg.type === "gps" && msg.lat && msg.lon) {
      return `
        <div class="msg-gps">
          <span>📍 КООРДИНАТЫ: ${Number(msg.lat).toFixed(5)}, ${Number(msg.lon).toFixed(5)}</span>
          <a href="https://google.com{msg.lat},${msg.lon}" target="_blank" class="mini-link">[КАРТА]</a>
        </div>
      `;
    }
    if (msg.type === "crypt" && msg.payload) {
      return `
        <div class="msg-crypt">
          <div class="crypt-tag">🔒 ЗАШИФРОВАННЫЙ ПАКЕТ [${escapeHtml(msg.difficulty || "4x4")}]</div>
          <div class="crypt-code">${escapeHtml(msg.payload.slice(0, 36))}...</div>
          <button class="cyber-btn small" onclick="window._netOpenCrypt('${escapeHtml(msg.payload)}')">ВЗЛОМАТЬ ПРОТОКОЛ</button>
        </div>
      `;
    }
    return `<div class="msg-text">${text}</div>`;
  }

  window._netOpenCrypt = (payload) => {
    Deck.beep(700, 60);
    sessionStorage.setItem("pending_crypt", payload);
    Deck.switchTab("hack");
  };

  async function loadMessages() {
    const feed = document.getElementById("net-feed");
    if (!feed) return;

    const data = await Deck.dbGet("chat");
    if (!data) {
      if (lastRenderHash !== "empty") {
        feed.innerHTML = `<div class="muted-text center">ЭФИР ПУСТ. БУДЬ ПЕРВЫМ В СЕТИ.</div>`;
        lastRenderHash = "empty";
      }
      return;
    }

    const list = Object.entries(data)
      .map(([id, val]) => ({ id, ...val }))
      .sort((a, b) => (a.ts || 0) - (b.ts || 0))
      .slice(-45);

    const hash = list.map(m => m.id).join(",");
    if (hash === lastRenderHash) return;
    lastRenderHash = hash;

    const wasAtBottom = feed.scrollHeight - feed.scrollTop <= feed.clientHeight + 60;

    feed.innerHTML = list.map(m => {
      const isMe = m.uid === Deck.user.id;
      return `
        <div class="chat-msg ${isMe ? "mine" : ""}">
          <div class="msg-meta">
            <span class="msg-author">${escapeHtml(m.callsign || "ANON")} <small>[${escapeHtml(m.role || "NET")}]</small></span>
            <span class="msg-time">${formatTime(m.ts)}</span>
          </div>
          ${renderMessageBody(m)}
        </div>
      `;
    }).join("");

    if (wasAtBottom) {
      feed.scrollTop = feed.scrollHeight;
    }
  }

  async function sendTextMessage() {
    const input = document.getElementById("net-input");
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;

    input.value = "";
    Deck.beep(850, 40);

    await Deck.dbPost("chat", {
      uid: Deck.user.id,
      callsign: Deck.user.callsign,
      role: Deck.user.role,
      type: "text",
      text: text,
      ts: Date.now()
    });
    loadMessages();
  }

  async function sendGpsPing() {
    if (!navigator.geolocation) {
      Deck.notify("GPS НЕ ПОДДЕРЖИВАЕТСЯ УСТРОЙСТВОМ");
      return;
    }
    Deck.notify("ЗАПРОС СПУТНИКОВЫХ КООРДИНАТ...");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        Deck.beep(950, 70);
        await Deck.dbPost("chat", {
          uid: Deck.user.id,
          callsign: Deck.user.callsign,
          role: Deck.user.role,
          type: "gps",
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          ts: Date.now()
        });
        loadMessages();
      },
      () => Deck.notify("ОШИБКА ДОСТУПА К GPS"),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  Deck.registerModule({
    id: "net",
    title: "СЕТЬ",
    icon: "📡",
    render(container) {
      lastRenderHash = "";
      container.innerHTML = `
        <div class="module-header">
          <span>ОБЩИЙ КАНАЛ // NIGHT-NET</span>
          <span class="pulse-dot">LIVE</span>
        </div>
        <div id="net-feed" class="chat-feed">
          <div class="muted-text center">СИНХРОНИЗАЦИЯ ПОТОКА...</div>
        </div>
        <div class="chat-controls">
          <button id="net-btn-gps" class="cyber-btn icon-only" title="Скинуть свои координаты в чат">📍</button>
          <input type="text" id="net-input" maxlength="240" placeholder="Передать сообщение в сеть..." autocomplete="off">
          <button id="net-btn-send" class="cyber-btn primary">TX</button>
        </div>
      `;

      document.getElementById("net-btn-send").onclick = sendTextMessage;
      document.getElementById("net-btn-gps").onclick = sendGpsPing;
      document.getElementById("net-input").addEventListener("keydown", (e) => {
        if (e.key === "Enter") sendTextMessage();
      });

      loadMessages();
      pollTimer = setInterval(loadMessages, 2500);
    },
    onUnmount() {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }
  });
})();
