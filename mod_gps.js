(() => {
  let watchId = null;
  let pollTimer = null;
  let myCoords = null;
  let isBroadcasting = false;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Расчёт дистанции в метрах (формула гаверсинусов)
  function calcDistance(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Расчёт азимута от точки 1 к точке 2 (0..360 градусов)
  function calcBearing(lat1, lon1, lat2, lon2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const toDeg = (rad) => (rad * 180) / Math.PI;
    const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
    const x =
      Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
      Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  function formatDist(meters) {
    if (meters < 1000) return `${Math.round(meters)} м`;
    return `${(meters / 1000).toFixed(2)} км`;
  }

  function formatAgo(ts) {
    const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (sec < 60) return `${sec}с назад`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}м назад`;
    return `${Math.floor(min / 60)}ч назад`;
  }

  async function publishPosition(lat, lon) {
    myCoords = { lat, lon };
    const statusEl = document.getElementById("gps-my-coords");
    if (statusEl) {
      statusEl.textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    }
    await Deck.dbPut(`locations/${Deck.user.id}`, {
      uid: Deck.user.id,
      callsign: Deck.user.callsign,
      role: Deck.user.role,
      lat,
      lon,
      ts: Date.now()
    });
  }

  function toggleBeacon() {
    const btn = document.getElementById("gps-toggle-btn");
    if (!navigator.geolocation) {
      Deck.notify("GPS НЕ ПОДДЕРЖИВАЕТСЯ");
      return;
    }

    if (isBroadcasting) {
      isBroadcasting = false;
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      if (btn) {
        btn.textContent = "ВКЛЮЧИТЬ МАЯК";
        btn.classList.remove("primary");
      }
      Deck.beep(400, 80);
      Deck.notify("ТРАНСЛЯЦИЯ КООРДИНАТ ОСТАНОВЛЕНА");
    } else {
      isBroadcasting = true;
      if (btn) {
        btn.textContent = "МАЯК АКТИВЕН [ВЫКЛ]";
        btn.classList.add("primary");
      }
      Deck.beep(900, 80);
      Deck.notify("ПОИСК СПУТНИКОВ...");

      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          publishPosition(pos.coords.latitude, pos.coords.longitude);
          refreshRadar();
        },
        () => Deck.notify("НЕТ ДОСТУПА К ГЕОЛОКАЦИИ"),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
      );
    }
  }

  function drawRadar(targets) {
    const svg = document.getElementById("gps-radar-svg");
    if (!svg) return;

    const MAX_RANGE = 2000; // Радиус радара 2 км
    let blipsHtml = "";

    targets.forEach((t) => {
      if (t.uid === Deck.user.id || t.dist === null) return;
      const ratio = Math.min(1, t.dist / MAX_RANGE);
      const r = ratio * 82;
      const rad = ((t.bearing - 90) * Math.PI) / 180;
      const bx = 100 + r * Math.cos(rad);
      const by = 100 + r * Math.sin(rad);

      blipsHtml += `
        <circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="4.5" class="radar-blip" />
        <text x="${bx.toFixed(1)}" y="${(by - 7).toFixed(1)}" class="radar-label">${escapeHtml(t.callsign)}</text>
      `;
    });

    svg.innerHTML = `
      <circle cx="100" cy="100" r="88" class="radar-ring" />
      <circle cx="100" cy="100" r="58" class="radar-ring" />
      <circle cx="100" cy="100" r="28" class="radar-ring" />
      <line x1="100" y1="8" x2="100" y2="192" class="radar-axis" />
      <line x1="8" y1="100" x2="192" y2="100" class="radar-axis" />
      <text x="100" y="18" class="radar-dir">N</text>
      <circle cx="100" cy="100" r="4" class="radar-self" />
      ${blipsHtml}
    `;
  }

  async function refreshRadar() {
    const listEl = document.getElementById("gps-nodes-list");
    if (!listEl) return;

    const data = await Deck.dbGet("locations");
    if (!data) {
      listEl.innerHTML = `<div class="muted-text center">НЕТ АКТИВНЫХ МАЯКОВ В СЕТИ</div>`;
      drawRadar([]);
      return;
    }

    const now = Date.now();
    // Показываем метки, обновлявшиеся за последние 2 часа
    const nodes = Object.values(data)
      .filter((n) => n && n.lat && n.lon && now - (n.ts || 0) < 7200000)
      .map((n) => {
        let dist = null;
        let bearing = null;
        if (myCoords && n.uid !== Deck.user.id) {
          dist = calcDistance(myCoords.lat, myCoords.lon, n.lat, n.lon);
          bearing = calcBearing(myCoords.lat, myCoords.lon, n.lat, n.lon);
        }
        return { ...n, dist, bearing };
      })
      .sort((a, b) => (a.dist ?? 9999999) - (b.dist ?? 9999999));

    drawRadar(nodes);

    if (nodes.length === 0) {
      listEl.innerHTML = `<div class="muted-text center">НЕТ АКТИВНЫХ МАЯКОВ В СЕТИ</div>`;
      return;
    }

    listEl.innerHTML = nodes
      .map((n) => {
        const isMe = n.uid === Deck.user.id;
        const distInfo = isMe
          ? `<span class="accent-text">[ЭТО ВЫ]</span>`
          : n.dist !== null
          ? `<span class="accent-text">${formatDist(n.dist)} • ${Math.round(n.bearing)}°</span>`
          : `<span class="muted-text">Вкл. свой маяк для расчёта</span>`;

        return `
          <div class="list-card">
            <div class="card-row">
              <strong>${escapeHtml(n.callsign || "ANON")} <small>[${escapeHtml(n.role || "NET")}]</small></strong>
              <span class="muted-text">${formatAgo(n.ts)}</span>
            </div>
            <div class="card-row" style="margin-top:6px;">
              ${distInfo}
              <a href="https://google.com{n.lat},${n.lon}" target="_blank" class="mini-link">[ОТКРЫТЬ КАРТУ]</a>
            </div>
          </div>
        `;
      })
      .join("");
  }

  Deck.registerModule({
    id: "gps",
    title: "ТРЕКЕР",
    icon: "🛰️",
    render(container) {
      container.innerHTML = `
        <div class="module-header">
          <span>СПУТНИКОВЫЙ ТРЕКЕР // GPS</span>
          <span id="gps-my-coords" class="muted-text">НЕТ СИГНАЛА</span>
        </div>

        <div class="radar-wrap" style="display:flex; flex-direction:column; align-items:center; margin:8px 0;">
          <svg id="gps-radar-svg" viewBox="0 0 200 200" style="width:190px; height:190px; background:rgba(0,0,0,0.35); border:1px solid var(--border); border-radius:50%;"></svg>
          <button id="gps-toggle-btn" class="cyber-btn ${isBroadcasting ? "primary" : ""}" style="width:100%; margin-top:10px;">
            ${isBroadcasting ? "МАЯК АКТИВЕН [ВЫКЛ]" : "ВКЛЮЧИТЬ МАЯК"}
          </button>
        </div>

        <div class="input-label" style="margin-top:10px;">АКТИВНЫЕ СИГНАЛЫ В СЕТИ:</div>
        <div id="gps-nodes-list" class="scroll-list">
          <div class="muted-text center">СКАНИРОВАНИЕ ЧАСТОТ...</div>
        </div>
      `;

      document.getElementById("gps-toggle-btn").onclick = toggleBeacon;
      refreshRadar();
      pollTimer = setInterval(refreshRadar, 4000);
    },
    onUnmount() {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }
  });
})();
