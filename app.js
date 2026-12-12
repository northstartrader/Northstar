const Northstar = (() => {
  const INITIAL_CASH = 100000;
  const STORAGE_KEY = "northstar_app_v2";

  const defaultAssets = [
    { symbol: "NVDA", name: "NVIDIA", market: "Stocks", price: 875.28, change: 2.41, icon: "N", unit: "shares", color: "#78b944" },
    { symbol: "AAPL", name: "Apple Inc.", market: "Stocks", price: 189.84, change: 0.82, icon: "A", unit: "shares", color: "#a9b3c3" },
    { symbol: "TSLA", name: "Tesla, Inc.", market: "Stocks", price: 172.63, change: -1.36, icon: "T", unit: "shares", color: "#e65b5b" },
    { symbol: "MSFT", name: "Microsoft", market: "Stocks", price: 425.22, change: 1.14, icon: "M", unit: "shares", color: "#51a5e8" },
    { symbol: "AMZN", name: "Amazon.com", market: "Stocks", price: 186.40, change: 0.95, icon: "Z", unit: "shares", color: "#f59e0b" },
    { symbol: "BTC", name: "Bitcoin", market: "Crypto", price: 67420.50, change: 3.18, icon: "₿", unit: "BTC", color: "#f2a93b" },
    { symbol: "ETH", name: "Ethereum", market: "Crypto", price: 3528.16, change: 1.75, icon: "◆", unit: "ETH", color: "#687de0" },
    { symbol: "SOL", name: "Solana", market: "Crypto", price: 143.72, change: -2.08, icon: "S", unit: "SOL", color: "#8b72ef" },
    { symbol: "EUR/USD", name: "Euro / US Dollar", market: "Forex", price: 1.0842, change: 0.24, icon: "€", unit: "EUR", color: "#567ddd" },
    { symbol: "GBP/USD", name: "British Pound / US Dollar", market: "Forex", price: 1.2718, change: -0.11, icon: "£", unit: "GBP", color: "#a678db" },
    { symbol: "USD/JPY", name: "US Dollar / Japanese Yen", market: "Forex", price: 156.72, change: 0.39, icon: "¥", unit: "USD", color: "#df6874" }
  ];

  const marketSingular = { Stocks: "Stock", Crypto: "Crypto", Forex: "Forex" };

  function generateSeries(basePrice, count = 48) {
    const arr = [];
    let p = basePrice * (0.97 + Math.random() * 0.04);
    for (let i = 0; i < count - 1; i++) {
      p *= 1 + (Math.random() - 0.495) * 0.008;
      arr.push(p);
    }
    arr.push(basePrice);
    return arr;
  }

  function loadState() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (_) {}

    const savedPrices = saved.prices || {};
    const assets = defaultAssets.map(a => {
      const live = savedPrices[a.symbol];
      const price = live ? live.price : a.price;
      const change = live ? live.change : a.change;
      return { ...a, price, change, series: generateSeries(price, 48) };
    });

    return {
      user: saved.user || null,
      cash: typeof saved.cash === "number" ? saved.cash : INITIAL_CASH,
      positions: saved.positions || {},
      history: Array.isArray(saved.history) ? saved.history : [],
      tickSpeed: Number(saved.tickSpeed) || 2000,
      isSimRunning: saved.isSimRunning !== false,
      assets
    };
  }

  const state = loadState();
  let timer = null;
  const listeners = new Set();

  function saveState() {
    const prices = {};
    state.assets.forEach(a => { prices[a.symbol] = { price: a.price, change: a.change }; });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        user: state.user,
        cash: state.cash,
        positions: state.positions,
        history: state.history,
        tickSpeed: state.tickSpeed,
        isSimRunning: state.isSimRunning,
        prices
      }));
    } catch (_) {}
  }

  function requireAuth() {
    if (!state.user) {
      window.location.href = "index.html";
      return false;
    }
    return true;
  }

  function login(name, email) {
    state.user = {
      name: name.trim() || "Alex Morgan",
      email: email.trim() || "alex@northstar.demo"
    };
    saveState();
  }

  function logout() {
    state.user = null;
    saveState();
    window.location.href = "index.html";
  }

  const money = val => new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", maximumFractionDigits: 2
  }).format(val);

  const formatPrice = asset => asset.market === "Forex" ? asset.price.toFixed(4) : money(asset.price);
  const roundQty = q => Math.round(q * 1e8) / 1e8;

  function getMetrics() {
    let invested = 0;
    let totalCost = 0;
    let openCount = 0;

    Object.entries(state.positions).forEach(([symbol, pos]) => {
      const asset = state.assets.find(a => a.symbol === symbol);
      if (asset && pos.qty > 0) {
        invested += asset.price * pos.qty;
        totalCost += pos.avgCost * pos.qty;
        openCount++;
      }
    });

    const totalAccount = state.cash + invested;
    const allTimeDiff = totalAccount - INITIAL_CASH;
    const allTimePct = (allTimeDiff / INITIAL_CASH) * 100;
    const unrealized = invested - totalCost;

    return { invested, totalCost, openCount, totalAccount, allTimeDiff, allTimePct, unrealized };
  }

  function executeTrade(symbol, side, rawQty) {
    const asset = state.assets.find(a => a.symbol === symbol);
    const quantity = roundQty(Number(rawQty));
    if (!asset) return { ok: false, msg: "Asset not found." };
    if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, msg: "Enter a quantity greater than zero." };

    const total = quantity * asset.price;
    const existing = state.positions[symbol] || { qty: 0, avgCost: 0 };

    if (side === "buy") {
      if (total > state.cash + 1e-6) return { ok: false, msg: "Not enough virtual cash for this trade." };
      const newQty = roundQty(existing.qty + quantity);
      const newAvgCost = ((existing.qty * existing.avgCost) + total) / newQty;
      state.cash = Math.max(0, state.cash - total);
      state.positions[symbol] = { qty: newQty, avgCost: newAvgCost };
    } else {
      if (quantity > existing.qty + 1e-8) return { ok: false, msg: `You only hold ${existing.qty} ${asset.unit}.` };
      const sellQty = Math.min(quantity, existing.qty);
      state.cash += sellQty * asset.price;
      const remaining = roundQty(existing.qty - sellQty);
      if (remaining <= 1e-8) delete state.positions[symbol];
      else state.positions[symbol] = { qty: remaining, avgCost: existing.avgCost };
    }

    state.history.unshift({
      side,
      symbol,
      market: asset.market,
      quantity,
      unit: asset.unit,
      execPrice: formatPrice(asset),
      total,
      date: new Date().toLocaleDateString(),
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    });

    saveState();
    notify();
    return { ok: true, msg: `Practice ${side} of ${quantity} ${symbol} completed.` };
  }

  function renderShell(activePage, pageTitle, pageSubtitle) {
    const navItems = [
      { id: "dashboard", href: "dashboard.html", icon: "▦", label: "Overview" },
      { id: "markets", href: "markets.html", icon: "◉", label: "Markets" },
      { id: "portfolio", href: "portfolio.html", icon: "▤", label: "Portfolio" },
      { id: "activity", href: "activity.html", icon: "◷", label: "Activity" },
      { section: "Workspace" },
      { id: "settings", href: "settings.html", icon: "⚙", label: "Settings" }
    ];

    const firstName = state.user.name.split(" ")[0] || "Trader";
    const resolvedTitle = pageTitle || `Good morning, ${firstName}`;

    const asideEl = document.getElementById("sidebar");
    if (asideEl) {
      asideEl.innerHTML = `
        <a href="dashboard.html" class="brand">
          <span class="brand-mark">↗</span>
          <span class="brand-name">northstar</span>
        </a>
        ${navItems.map(item => item.section
          ? `<div class="section-label">${item.section}</div>`
          : `<a href="${item.href}" class="nav-item ${activePage === item.id ? "active" : ""}">
               <span class="nav-icon">${item.icon}</span>
               <span class="nav-text">${item.label}</span>
             </a>`
        ).join("")}
        <div class="side-note">
          <div id="liveStatusPill" class="live-pill ${state.isSimRunning ? "" : "paused"}">
            <span class="live-dot"></span>
            <span>${state.isSimRunning ? "Live feed active" : "Feed paused"}</span>
          </div>
          Practice mode<br>Simulated balances saved locally.
        </div>`;
    }

    const headerEl = document.getElementById("topbar");
    if (headerEl) {
      headerEl.innerHTML = `
        <div>
          <h1>${resolvedTitle}</h1>
          <div class="subtitle">${pageSubtitle}</div>
        </div>
        <div class="topbar-right">
          <button id="toggleSimBtn" class="sim-toggle">${state.isSimRunning ? "⏸ Pause ticks" : "▶ Resume ticks"}</button>
          <div class="profile">
            <span class="avatar">${firstName[0].toUpperCase()}</span>
            <span class="profile-name">${state.user.name}</span>
          </div>
          <button id="logoutBtn" class="btn-outline" title="Sign out">Sign out</button>
        </div>`;

      document.getElementById("toggleSimBtn").addEventListener("click", () => {
        state.isSimRunning = !state.isSimRunning;
        saveState();
        document.getElementById("toggleSimBtn").textContent = state.isSimRunning ? "⏸ Pause ticks" : "▶ Resume ticks";
        const pill = document.getElementById("liveStatusPill");
        if (pill) {
          pill.classList.toggle("paused", !state.isSimRunning);
          pill.querySelector("span:last-child").textContent = state.isSimRunning ? "Live feed active" : "Feed paused";
        }
      });

      document.getElementById("logoutBtn").addEventListener("click", logout);
    }
  }

  function renderSummaryCards(containerId = "summaryGrid") {
    const el = document.getElementById(containerId);
    if (!el) return;
    const m = getMetrics();
    const retCls = m.allTimePct >= 0 ? "positive" : "negative";
    const pnlCls = m.unrealized > 0 ? "positive" : m.unrealized < 0 ? "negative" : "";

    el.innerHTML = `
      <div class="card">
        <div class="card-label">Total account value</div>
        <div class="card-value">${money(m.totalAccount)}</div>
        <div class="card-foot ${retCls}">${m.allTimePct >= 0 ? "+" : ""}${m.allTimePct.toFixed(2)}% all-time return</div>
      </div>
      <div class="card">
        <div class="card-label">Available to trade</div>
        <div class="card-value">${money(state.cash)}</div>
        <div class="card-foot">Simulated cash</div>
      </div>
      <div class="card">
        <div class="card-label">Unrealized P&amp;L</div>
        <div class="card-value ${pnlCls}">${m.unrealized >= 0 ? "+" : ""}${money(m.unrealized)}</div>
        <div class="card-foot">Across open holdings</div>
      </div>
      <div class="card">
        <div class="card-label">Open positions</div>
        <div class="card-value">${m.openCount}</div>
        <div class="card-foot">Stocks, crypto &amp; forex</div>
      </div>`;
  }

  function tick() {
    if (!state.isSimRunning) return;
    state.assets.forEach(asset => {
      const vol = asset.market === "Crypto" ? 0.0045 : asset.market === "Forex" ? 0.0006 : 0.0022;
      const deltaPct = (Math.random() - 0.495) * vol;
      asset.price = Math.max(0.0001, asset.price * (1 + deltaPct));
      asset.change = Number((asset.change + deltaPct * 100).toFixed(2));
      asset.series.push(asset.price);
      if (asset.series.length > 48) asset.series.shift();
    });
    saveState();
    notify();
  }

  function startEngine() {
    if (timer) clearInterval(timer);
    timer = setInterval(tick, state.tickSpeed);
  }

  function onUpdate(fn) { listeners.add(fn); }
  function notify() { listeners.forEach(fn => fn()); }

  function resetAccount() {
    state.cash = INITIAL_CASH;
    state.positions = {};
    state.history = [];
    saveState();
    notify();
  }

  return {
    INITIAL_CASH,
    state,
    marketSingular,
    generateSeries,
    requireAuth,
    login,
    logout,
    money,
    formatPrice,
    getMetrics,
    executeTrade,
    renderShell,
    renderSummaryCards,
    startEngine,
    onUpdate,
    saveState,
    resetAccount
  };
})();
