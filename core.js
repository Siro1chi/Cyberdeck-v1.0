window.Deck = (() => {
  const DB_URL = "https://netrunner-deck-default-rtdb.europe-west1.firebasedatabase.app/";
  const DAILY_COOLDOWN = 24 * 60 * 60 * 1000;
  const DAILY_REWARD = 250;

  let audioCtx = null;
  let notifyTimer = null;

  const state = {
    user: null,
    modules: [],
    activeTab: null
  };

  function beep(freq = 700, duration = 50) {
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration / 1000);
    } catch (e) {}
  }

  function notify(text) {
    let toast = document.getElementById("deck-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "deck-toast";
      toast.className = "deck-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = `> ${text}`;
    toast.classList.add("visible");
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => {
      toast.classList.remove("visible");
    }, 3200);
  }

  async function dbGet(path) {
    try {
      const res = await fetch(`${DB_URL}/${path}.json`);
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  async function dbPut(path, data) {
    try {
      const res = await fetch(`${DB_URL}/${path}.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      return res.ok ? await res.json() : null;
    } catch (e) {
      return null;
    }
  }

  async function dbPost(path, data) {
    try {
      const res = await fetch(`${DB_URL}/${path}.json`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      return res.ok ? await res.json() : null;
    } catch (e) {
      return null;
    }
  }

  async function dbPatch(path, data) {
    try {
      const res = await fetch(`${DB_URL}/${path}.json`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      return res.ok ? await res.json() : null;
    } catch (e) {
      return null;
    }
  }

  async function dbDelete(path) {
    try {
      await fetch(`${DB_URL}/${path}.json`, { method: "DELETE" });
    } catch (e) {}
  }

  function updateHeaderUI() {
    if (!state.user) return;
    const csEl = document.getElementById("ui-callsign");
    const balEl = document.getElementById("ui-balance");
    const dailyBtn = document.getElementById("btn-daily");

    if (csEl) csEl.textContent = state.user.callsign;
    if (balEl) balEl.textContent = `${state.user.balance} €$`;

    if (dailyBtn) {
      const last = Number(state.user.lastDaily) || 0;
      const ready = Date.now() - last >= DAILY_COOLDOWN;
      dailyBtn.classList.toggle("hidden", !ready);
    }
  }

  async function syncUserFromCloud() {
    if (!state.user) return;
    const remote = await dbGet(`users/${state.user.id}`);
    if (remote && typeof remote === "object") {
      state.user = { ...state.user, ...remote };
      localStorage.setItem("deck_user", JSON.stringify(state.user));
      updateHeaderUI();
    } else {
      await dbPut(`users/${state.user.id}`, state.user);
    }
  }

  async function claimDailyBonus() {
    if (!state.user) return;
    const last = Number(state.user.lastDaily) || 0;
    if (Date.now() - last < DAILY_COOLDOWN) return;

    state.user.balance = (Number(state.user.balance) || 0) + DAILY_REWARD;
    state.user.lastDaily = Date.now();
    localStorage.setItem("deck_user", JSON.stringify(state.user));
    updateHeaderUI();
    beep(1050, 90);
    notify(`НАЧИСЛЕН БАЗОВЫЙ ДОХОД: +${DAILY_REWARD} €$`);

    await dbPatch(`users/${state.user.id}`, {
      balance: state.user.balance,
      lastDaily: state.user.lastDaily
    });
  }

  function initTheme() {
    const saved = localStorage.getItem("deck_theme") || "arasaka";
    document.documentElement.setAttribute("data-theme", saved);
    const sel = document.getElementById("theme-selector");
    if (sel) {
      sel.value = saved;
      sel.addEventListener("change", (e) => {
        const val = e.target.value;
        document.documentElement.setAttribute("data-theme", val);
        localStorage.setItem("deck_theme", val);
        beep(650, 40);
        notify(`ПРОШИВКА ИЗМЕНЕНА: ${val.toUpperCase()}`);
      });
    }
  }

  function initBattery() {
    const batEl = document.getElementById("ui-battery");
    if (!batEl) return;
    if ("getBattery" in navigator) {
      navigator.getBattery().then((bat) => {
        const update = () => {
          const pct = Math.round(bat.level * 100);
          batEl.textContent = `BAT ${pct}%${bat.charging ? "+" : ""}`;
        };
        update();
        bat.addEventListener("levelchange", update);
        bat.addEventListener("chargingchange", update);
      }).catch(() => {
        batEl.textContent = "SYS OK";
      });
    } else {
      batEl.textContent = "SYS OK";
    }
  }

  function setupRegistration() {
    const overlay = document.getElementById("auth-overlay");
    const btn = document.getElementById("btn-register");
    if (!overlay || !btn) return;

    overlay.classList.remove("hidden");
    btn.onclick = async () => {
      const nameInput = document.getElementById("reg-callsign");
      const roleSelect = document.getElementById("reg-role");
      const callsign = (nameInput.value || "").trim().toUpperCase();

      if (callsign.length < 2) {
        notify("МИНИМУМ 2 СИМВОЛА ДЛЯ ПОЗЫВНОГО");
        beep(300, 100);
        return;
      }

      const uid = "nr_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const newUser = {
        id: uid,
        callsign: callsign,
        role: roleSelect.value || "Нетраннер",
        balance: 1000,
        lastDaily: Date.now(),
        wantedLevel: 0,
        crimes: [],
        createdAt: Date.now()
      };

      state.user = newUser;
      localStorage.setItem("deck_user", JSON.stringify(newUser));
      await dbPut(`users/${uid}`, newUser);

      overlay.classList.add("hidden");
      updateHeaderUI();
      beep(950, 90);
      notify(`ДОБРО ПОЖАЛОВАТЬ В СЕТЬ, ${callsign}`);
      if (state.modules.length > 0) {
        switchTab(state.modules[0].id);
      }
    };
  }

  function registerModule(mod) {
    state.modules.push(mod);
  }

  function renderDock() {
    const dock = document.getElementById("module-dock");
    if (!dock) return;
    dock.innerHTML = state.modules
      .map(
        (m) => `
        <button class="dock-btn ${state.activeTab === m.id ? "active" : ""}" data-tab="${m.id}">
          <span class="dock-tag">[${m.title.slice(0, 3)}]</span>
          <span class="dock-label">${m.title}</span>
        </button>
      `
      )
      .join("");

    dock.querySelectorAll(".dock-btn").forEach((btn) => {
      btn.onclick = () => {
        beep(720, 35);
        switchTab(btn.getAttribute("data-tab"));
      };
    });
  }

  function switchTab(id) {
    const target = state.modules.find((m) => m.id === id);
    if (!target) return;

    if (state.activeTab) {
      const prev = state.modules.find((m) => m.id === state.activeTab);
      if (prev && typeof prev.onUnmount === "function") {
        prev.onUnmount();
      }
    }

    state.activeTab = id;
    renderDock();

    const container = document.getElementById("module-container");
    if (container) {
      container.innerHTML = "";
      target.render(container);
    }
  }

  async function init() {
    initTheme();
    initBattery();

    const dailyBtn = document.getElementById("btn-daily");
    if (dailyBtn) dailyBtn.onclick = claimDailyBonus;

    const savedUser = localStorage.getItem("deck_user");
    if (savedUser) {
      try {
        state.user = JSON.parse(savedUser);
      } catch (e) {
        state.user = null;
      }
    }

    if (!state.user || !state.user.id) {
      setupRegistration();
    } else {
      updateHeaderUI();
      syncUserFromCloud();
      if (state.modules.length > 0) {
        switchTab(state.modules[0].id);
      }
    }
  }

  return {
    get user() {
      return state.user;
    },
    init,
    registerModule,
    switchTab,
    dbGet,
    dbPut,
    dbPost,
    dbPatch,
    dbDelete,
    beep,
    notify,
    updateHeaderUI
  };
})();
