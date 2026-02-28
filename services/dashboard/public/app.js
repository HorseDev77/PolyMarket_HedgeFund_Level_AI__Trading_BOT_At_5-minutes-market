const POLL_INTERVAL_MS = 12000;
const TOAST_DURATION_MS = 2500;

function shortenWallet(addr) {
  if (!addr || addr.length < 12) return addr;
  return addr.slice(0, 6) + "…" + addr.slice(-4);
}

function showToast(message) {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, TOAST_DURATION_MS);
}

function copyWalletAddress(addr) {
  if (!addr) return;
  const done = () => showToast("Copied " + shortenWallet(addr) + " to clipboard");
  const fail = () => showToast("Copy failed");
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard.writeText(addr).then(done, fail);
    return;
  }
  var textarea = document.createElement("textarea");
  textarea.value = addr;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    document.execCommand("copy");
    done();
  } catch (e) {
    fail();
  }
  textarea.remove();
}

document.body.addEventListener("click", (e) => {
  const cell = e.target.closest(".wallet-addr[data-wallet]");
  if (cell) {
    e.preventDefault();
    copyWalletAddress(cell.getAttribute("data-wallet"));
  }
});

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(res.statusText);
  return res.json();
}

function renderServices(data) {
  const grid = document.getElementById("services-grid");
  const lastCheck = document.getElementById("services-last-check");
  lastCheck.textContent = data.length ? data[0].lastCheck : "—";
  grid.innerHTML = data
    .map(
      (s) => `
    <div class="service-card">
      <div class="name">${s.name}</div>
      <div class="status ${s.status}">${s.status}</div>
    </div>
  `
    )
    .join("");
}

function renderHotWallets(data) {
  const info = document.getElementById("hot-market-info");
  const tbody = document.querySelector("#hot-wallets-table tbody");
  const lastCheck = document.getElementById("hot-last-check");
  lastCheck.textContent = new Date().toISOString();

  if (data.error) {
    info.textContent = "Error: " + data.error;
    tbody.innerHTML = "";
    return;
  }

  if (!data.marketId) {
    info.textContent = "No current BTC 5m market.";
    tbody.innerHTML = "";
    return;
  }

  info.textContent = `Market: ${shortenWallet(data.marketId)} · Weighted direction score: ${data.weighted_direction_score}`;
  tbody.innerHTML = (data.hotWallets || [])
    .map(
      (r) => `
    <tr>
      <td class="wallet-addr" data-wallet="${r.wallet_address}" title="${r.wallet_address}">${shortenWallet(r.wallet_address)}</td>
      <td>${Number(r.score).toFixed(4)}</td>
      <td class="side-${r.side.toLowerCase()}">${r.side}</td>
      <td>${Number(r.size).toFixed(2)}</td>
      <td>${Number(r.direction_contribution).toFixed(4)}</td>
    </tr>
  `
    )
    .join("");
}

async function pollServices() {
  try {
    const data = await fetchJson("/api/services/status");
    renderServices(data);
  } catch (e) {
    console.error("Services status:", e);
    document.getElementById("services-last-check").textContent = "Error";
  }
}

function renderTopWallets(data) {
  const tbody = document.querySelector("#top-wallets-table tbody");
  const lastCheck = document.getElementById("top-wallets-last-check");
  lastCheck.textContent = new Date().toISOString();
  if (data.error) {
    tbody.innerHTML = "<tr><td colspan=\"6\">Error: " + data.error + "</td></tr>";
    return;
  }
  const list = data.wallets || [];
  tbody.innerHTML = list
    .map(
      (r) => `
    <tr>
      <td class="wallet-addr" data-wallet="${r.wallet_address}" title="${r.wallet_address}">${shortenWallet(r.wallet_address)}</td>
      <td>${Number(r.score).toFixed(4)}</td>
      <td>${r.cluster_id || "—"}</td>
      <td>${Number(r.historical_ev).toFixed(4)}</td>
      <td>${r.total_trades}</td>
      <td>${r.active ? "Yes" : "No"}</td>
    </tr>
  `
    )
    .join("");
}

async function pollHotWallets() {
  try {
    const data = await fetchJson("/api/wallet-engine/hot-wallets");
    renderHotWallets(data);
  } catch (e) {
    console.error("Hot wallets:", e);
    renderHotWallets({ error: e.message });
  }
}

async function pollTopWallets() {
  try {
    const data = await fetchJson("/api/wallet-engine/top-wallets?limit=100");
    renderTopWallets(data);
  } catch (e) {
    console.error("Top wallets:", e);
    renderTopWallets({ error: e.message });
  }
}

pollServices();
pollHotWallets();
pollTopWallets();
setInterval(pollServices, POLL_INTERVAL_MS);
setInterval(pollHotWallets, POLL_INTERVAL_MS);
setInterval(pollTopWallets, POLL_INTERVAL_MS);
