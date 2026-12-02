(() => {
  let pollTimer = null;
  let lastRenderHash = "";
  let attachedCoords = null;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function adjustUserBalance(uid, delta) {
    if (uid === Deck.user.id) {
      Deck.user.balance = Math.max(0, (Number(Deck.user.balance) || 0) + delta);
      const balEl = document.getElementById("ui-balance");
      if (balEl) balEl.textContent = `${Deck.user.balance} €$`;
      localStorage.setItem("deck_user", JSON.stringify(Deck.user));
      await Deck.dbPut(`users/${uid}/balance`, Deck.user.balance);
    } else {
      const current = await Deck.dbGet(`users/${uid}/balance`);
      const nextVal = Math.max(0, (Number(current) || 0) + delta);
      await Deck.dbPut(`users/${uid}/balance`, nextVal);
    }
  }

  function toggleCreateForm() {
    const form = document.getElementById("jobs-create-form");
    if (!form) return;
    form.classList.toggle("hidden");
    Deck.beep(750, 40);
  }

  function attachMyGps() {
    const btn = document.getElementById("job-gps-btn");
    if (!navigator.geolocation) {
      Deck.notify("GPS НЕ ПОДДЕРЖИВАЕТСЯ");
      return;
    }
    if (attachedCoords) {
      attachedCoords = null;
      if (btn) btn.textContent = "[GPS] ПРИКРЕПИТЬ ТОЧКУ";
      return;
    }
    if (btn) btn.textContent = "[...] ПОИСК КООРДИНАТ";
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        attachedCoords = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude
        };
        if (btn) {
          btn.textContent = `[GPS] ТОЧКА (${attachedCoords.lat.toFixed(4)}, ${attachedCoords.lon.toFixed(4)})`;
        }
        Deck.beep(900, 60);
      },
      () => {
        if (btn) btn.textContent = "[GPS] ПРИКРЕПИТЬ ТОЧКУ";
        Deck.notify("НЕ УДАЛОСЬ ПОЛУЧИТЬ GPS");
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  async function createContract() {
    const titleEl = document.getElementById("job-title");
    const descEl = document.getElementById("job-desc");
    const rewardEl = document.getElementById("job-reward");

    const title = titleEl.value.trim();
    const desc = descEl.value.trim();
    const reward = Math.floor(Number(rewardEl.value));

    if (!title || !desc) {
      Deck.notify("ЗАПОЛНИ НАЗВАНИЕ И ОПИСАНИЕ КОНТРАКТА");
      return;
    }
    if (!reward || reward < 10) {
      Deck.notify("МИНИМАЛЬНАЯ НАГРАДА — 10 €$");
      return;
    }
    if (reward > (Number(Deck.user.balance) || 0)) {
      Deck.notify("НЕДОСТАТОЧНО СРЕДСТВ НА СЧЁТЕ");
      Deck.beep(300, 120);
      return;
    }

    await adjustUserBalance(Deck.user.id, -reward);

    await Deck.dbPost("jobs", {
      title,
      desc,
      reward,
      status: "OPEN",
      authorId: Deck.user.id,
      authorName: Deck.user.callsign,
      workerId: null,
      workerName: null,
      coords: attachedCoords,
      ts: Date.now()
    });

    titleEl.value = "";
    descEl.value = "";
    rewardEl.value = "";
    attachedCoords = null;
    const gpsBtn = document.getElementById("job-gps-btn");
    if (gpsBtn) gpsBtn.textContent = "[GPS] ПРИКРЕПИТЬ ТОЧКУ";

    document.getElementById("jobs-create-form").classList.add("hidden");
    Deck.beep(1000, 80);
    Deck.notify(`КОНТРАКТ ОПУБЛИКОВАН (-${reward} €$)`);
    lastRenderHash = "";
    loadContracts();
  }

  window._jobAction = async (jobId, action) => {
    const job = await Deck.dbGet(`jobs/${jobId}`);
    if (!job) return;

    if (action === "take" && job.status === "OPEN") {
      if (job.authorId === Deck.user.id) {
        Deck.notify("НЕЛЬЗЯ ВЗЯТЬ СОБСТВЕННЫЙ ЗАКАЗ");
        return;
      }
      job.status = "IN_PROGRESS";
      job.workerId = Deck.user.id;
      job.workerName = Deck.user.callsign;
      await Deck.dbPut(`jobs/${jobId}`, job);
      Deck.beep(850, 70);
      Deck.notify("КОНТРАКТ ПРИНЯТ В РАБОТУ");
    }

    if (action === "submit" && job.status === "IN_PROGRESS" && job.workerId === Deck.user.id) {
      job.status = "REVIEW";
      await Deck.dbPut(`jobs/${jobId}`, job);
      Deck.beep(950, 70);
      Deck.notify("ОТЧЁТ ОТПРАВЛЕН ЗАКАЗЧИКУ НА ПРОВЕРКУ");
    }

    if (action === "drop" && (job.status === "IN_PROGRESS" || job.status === "REVIEW") && job.workerId === Deck.user.id) {
      job.status = "OPEN";
      job.workerId = null;
      job.workerName = null;
      await Deck.dbPut(`jobs/${jobId}`, job);
      Deck.beep(450, 70);
      Deck.notify("ВЫ ОТКАЗАЛИСЬ ОТ КОНТРАКТА");
    }

    if (action === "reject" && job.status === "REVIEW" && job.authorId === Deck.user.id) {
      job.status = "IN_PROGRESS";
      await Deck.dbPut(`jobs/${jobId}`, job);
      Deck.beep(400, 80);
      Deck.notify("ОТЧЁТ ОТКЛОНЁН, ВОЗВРАЩЕНО НА ДОРАБОТКУ");
    }

    if (action === "cancel" && job.status === "OPEN" && job.authorId === Deck.user.id) {
      await adjustUserBalance(Deck.user.id, Number(job.reward) || 0);
      job.status = "CANCELLED";
      await Deck.dbPut(`jobs/${jobId}`, job);
      Deck.beep(500, 70);
      Deck.notify(`КОНТРАКТ ОТМЕНЁН (+${job.reward} €$)`);
    }

    if (action === "complete" && (job.status === "IN_PROGRESS" || job.status === "REVIEW") && job.authorId === Deck.user.id) {
      job.status = "COMPLETED";
      job.completedAt = Date.now();
      await Deck.dbPut(`jobs/${jobId}`, job);
      if (job.workerId) {
        await adjustUserBalance(job.workerId, Number(job.reward) || 0);
      }
      Deck.beep(1100, 100);
      Deck.notify(`ОПЛАТА ПОДТВЕРЖДЕНА: ПЕРЕВЕДЕНО ${job.reward} €$`);
    }

    lastRenderHash = "";
    loadContracts();
  };

  async function loadContracts() {
    const listEl = document.getElementById("jobs-list");
    if (!listEl) return;

    const data = await Deck.dbGet("jobs");
    if (!data) {
      if (lastRenderHash !== "empty") {
        listEl.innerHTML = `<div class="muted-text center">АКТИВНЫХ КОНТРАКТОВ НЕТ. СТАНЬ ПЕРВЫМ ФИКСЕРОМ.</div>`;
        lastRenderHash = "empty";
      }
      return;
    }

    const orderWeight = { REVIEW: 1, IN_PROGRESS: 2, OPEN: 3, COMPLETED: 4 };
    const jobs = Object.entries(data)
      .map(([id, val]) => ({ id, ...val }))
      .filter((j) => j.status !== "CANCELLED")
      .sort((a, b) => {
        const wA = orderWeight[a.status] || 9;
        const wB = orderWeight[b.status] || 9;
        if (wA !== wB) return wA - wB;
        return (b.ts || 0) - (a.ts || 0);
      })
      .slice(0, 30);

    const hash = jobs.map((j) => `${j.id}:${j.status}:${j.workerId}`).join("|");
    if (hash === lastRenderHash) return;
    lastRenderHash = hash;

    if (jobs.length === 0) {
      listEl.innerHTML = `<div class="muted-text center">АКТИВНЫХ КОНТРАКТОВ НЕТ.</div>`;
      return;
    }

    listEl.innerHTML = jobs
      .map((j) => {
        const isAuthor = j.authorId === Deck.user.id;
        const isWorker = j.workerId === Deck.user.id;

        let badge = `<span class="accent-text">[ОТКРЫТ]</span>`;
        if (j.status === "IN_PROGRESS") badge = `<span style="color:#eab308;">[В РАБОТЕ: ${escapeHtml(j.workerName || "...")}]</span>`;
        if (j.status === "REVIEW") badge = `<span style="color:#38bdf8;">[ОЖИДАЕТ ПОДТВЕРЖДЕНИЯ: ${escapeHtml(j.workerName || "...")}]</span>`;
        if (j.status === "COMPLETED") badge = `<span class="muted-text">[ВЫПОЛНЕН: ${escapeHtml(j.workerName || "...")}]</span>`;

        const gpsLink =
          j.coords && j.coords.lat && j.coords.lon
            ? `<a href="https://maps.google.com/?q=${j.coords.lat},${j.coords.lon}" target="_blank" class="mini-link">[ТОЧКА НА КАРТЕ]</a>`
            : "";

        let actionButtons = "";
        if (j.status === "OPEN") {
          if (isAuthor) {
            actionButtons = `<button class="cyber-btn small" onclick="window._jobAction('${j.id}', 'cancel')">ОТМЕНИТЬ [ВОЗВРАТ €\$]</button>`;
          } else {
            actionButtons = `<button class="cyber-btn small primary" onclick="window._jobAction('${j.id}', 'take')">ВЗЯТЬ КОНТРАКТ</button>`;
          }
        } else if (j.status === "IN_PROGRESS") {
          if (isAuthor) {
            actionButtons = `<button class="cyber-btn small primary" onclick="window._jobAction('${j.id}', 'complete')">ПОДТВЕРДИТЬ И ОПЛАТИТЬ</button>`;
          } else if (isWorker) {
            actionButtons = `
              <button class="cyber-btn small primary" onclick="window._jobAction('${j.id}', 'submit')">СДАТЬ РАБОТУ</button>
              <button class="cyber-btn small" onclick="window._jobAction('${j.id}', 'drop')">СБРОСИТЬ</button>
            `;
          }
        } else if (j.status === "REVIEW") {
          if (isAuthor) {
            actionButtons = `
              <button class="cyber-btn small primary" onclick="window._jobAction('${j.id}', 'complete')">ПОДТВЕРДИТЬ ОПЛАТУ</button>
              <button class="cyber-btn small" onclick="window._jobAction('${j.id}', 'reject')">ОТКЛОНИТЬ</button>
            `;
          } else if (isWorker) {
            actionButtons = `<span class="muted-text" style="font-size:11px;">ЖДЁМ ПРОВЕРКУ ЗАКАЗЧИКА</span>`;
          }
        }

        return `
          <div class="list-card" style="${j.status === "COMPLETED" ? "opacity:0.65;" : ""}">
            <div class="card-row">
              <strong>${escapeHtml(j.title)}</strong>
              <span class="balance">${Number(j.reward) || 0} €$</span>
            </div>
            <div class="card-row" style="margin-top:4px; font-size:12px;">
              <span class="muted-text">Фиксер: ${escapeHtml(j.authorName || "ANON")}</span>
              ${badge}
            </div>
            <p style="margin:8px 0; font-size:13px; line-height:1.35;">${escapeHtml(j.desc)}</p>
            <div class="card-row" style="margin-top:6px; gap:6px; flex-wrap:wrap;">
              <div>${gpsLink}</div>
              <div style="display:flex; gap:6px;">${actionButtons}</div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  Deck.registerModule({
    id: "jobs",
    title: "КОНТРАКТЫ",
    icon: "[JOB]",
    render(container) {
      lastRenderHash = "";
      attachedCoords = null;
      container.innerHTML = `
        <div class="module-header">
          <span>БИРЖА ЗАКАЗОВ // FIXER-NET</span>
          <button id="jobs-new-toggle" class="cyber-btn small primary">+ СОЗДАТЬ</button>
        </div>

        <div id="jobs-create-form" class="terminal-box hidden" style="margin-bottom:10px; padding:10px;">
          <label class="input-label">ЗАГОЛОВОК ЗАДАНИЯ:</label>
          <input type="text" id="job-title" maxlength="48" placeholder="Например: Доставить чип на точку" autocomplete="off">
          
          <label class="input-label">УСЛОВИЯ КОНТРАКТА:</label>
          <input type="text" id="job-desc" maxlength="200" placeholder="Подробности задачи..." autocomplete="off">
          
          <label class="input-label">НАГРАДА (€\$):</label>
          <input type="number" id="job-reward" min="10" max="99999" placeholder="Например: 300">

          <div style="display:flex; gap:8px; margin-top:8px; flex-wrap:wrap;">
            <button id="job-gps-btn" class="cyber-btn small" style="flex:1;">[GPS] ПРИКРЕПИТЬ ТОЧКУ</button>
            <button id="job-submit-btn" class="cyber-btn small primary" style="flex:1;">ОПУБЛИКОВАТЬ</button>
          </div>
        </div>

        <div id="jobs-list" class="scroll-list">
          <div class="muted-text center">ЗАГРУЗКА КОНТРАКТОВ...</div>
        </div>
      `;

      document.getElementById("jobs-new-toggle").onclick = toggleCreateForm;
      document.getElementById("job-gps-btn").onclick = attachMyGps;
      document.getElementById("job-submit-btn").onclick = createContract;

      loadContracts();
      pollTimer = setInterval(loadContracts, 3500);
    },
    onUnmount() {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }
  });
})();
