import {
  parseCidr,
  ipToInt,
  intToIp,
  cidrInfo,
  subdivide,
  formatCidr,
  formatCount,
} from "./cidr.js";

const els = {
  cidr: document.getElementById("cidr"),
  examplesBtn: document.getElementById("examples-btn"),
  samples: document.getElementById("samples"),
  error: document.getElementById("error"),
  infoBody: document.getElementById("info-body"),
  infoSection: document.getElementById("info-section"),
  newPrefix: document.getElementById("new-prefix"),
  subdivideBtn: document.getElementById("subdivide-btn"),
  subdivideMeta: document.getElementById("subdivide-meta"),
  subdivideList: document.getElementById("subdivide-list"),
};

let renderTimer = null;

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function renderInfo(info, cidrText) {
  const rows = [
    ["CIDR", `<span class="num">${escapeHtml(cidrText)}</span>`],
    ["network", `${escapeHtml(intToIp(info.network))} <span class="note">最小アドレス</span>`],
    ["broadcast", `${escapeHtml(intToIp(info.broadcast))} <span class="note">最大アドレス</span>`],
    ["first usable", info.usable === 0 ? `<span class="dim">なし</span>` : escapeHtml(intToIp(info.firstUsable))],
    ["last usable", info.usable === 0 ? `<span class="dim">なし</span>` : escapeHtml(intToIp(info.lastUsable))],
    ["total addresses", `<span class="num">${formatCount(info.total)}</span>`],
    ["usable hosts", `<span class="num">${formatCount(info.usable)}</span>${noteForPrefix(info.prefix)}`],
    ["subnet mask", `${escapeHtml(intToIp(info.mask))} <span class="note">/${info.prefix}</span>`],
    ["wildcard mask", escapeHtml(intToIp(info.wildcard))],
  ];
  els.infoBody.innerHTML = rows
    .map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${v}</td></tr>`)
    .join("");
}

function noteForPrefix(prefix) {
  if (prefix === 32) return ` <span class="note">/32: ホスト 1 個</span>`;
  if (prefix === 31) return ` <span class="note">/31: RFC 3021 point-to-point (network/broadcast 予約なし)</span>`;
  return "";
}

function renderError(text) {
  els.error.hidden = false;
  els.error.textContent = text;
  els.infoBody.innerHTML = "";
  els.subdivideList.innerHTML = "";
  els.subdivideMeta.textContent = "";
}

function clearError() {
  els.error.hidden = true;
}

function compute() {
  const parsed = parseCidr(els.cidr.value);
  if (!parsed) {
    renderError("入力が正しくありません (例: 10.0.0.0/16)");
    return null;
  }
  const info = cidrInfo(parsed.ip, parsed.prefix);
  if (!info) {
    renderError("計算に失敗しました");
    return null;
  }
  clearError();
  renderInfo(info, formatCidr(info.network, parsed.prefix));
  return { parsed, info };
}

function renderSubdivide(parsed, info) {
  const target = Number(els.newPrefix.value);
  if (!Number.isInteger(target) || target <= parsed.prefix || target > 32) {
    els.subdivideMeta.className = "subdivide-meta truncated";
    els.subdivideMeta.textContent = `分割先 prefix は ${parsed.prefix + 1}–32 の範囲で指定してください`;
    els.subdivideList.innerHTML = "";
    return;
  }
  try {
    const { subnets, total, truncated } = subdivide(info.network, parsed.prefix, target, 1024);
    els.subdivideMeta.className = "subdivide-meta" + (truncated ? " truncated" : "");
    els.subdivideMeta.textContent = truncated
      ? `${formatCount(total)} 個の /${target} に分割 (最初の ${subnets.length} 件のみ表示)`
      : `${formatCount(total)} 個の /${target} に分割`;
    els.subdivideList.innerHTML = subnets
      .map((s) => `<div class="subnet">${escapeHtml(intToIp(s.ip))}/${s.prefix}</div>`)
      .join("");
  } catch (err) {
    els.subdivideMeta.className = "subdivide-meta truncated";
    els.subdivideMeta.textContent = err.message ?? String(err);
    els.subdivideList.innerHTML = "";
  }
}

function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    const result = compute();
    if (result) renderSubdivide(result.parsed, result.info);
  }, 80);
}

function bindSamples() {
  for (const btn of els.samples.querySelectorAll(".sample")) {
    btn.addEventListener("click", () => {
      els.cidr.value = btn.dataset.cidr;
      scheduleRender();
    });
  }
}

els.cidr.addEventListener("input", scheduleRender);
els.examplesBtn.addEventListener("click", () => {
  els.samples.hidden = !els.samples.hidden;
});
els.newPrefix.addEventListener("input", scheduleRender);
els.subdivideBtn.addEventListener("click", scheduleRender);
bindSamples();
scheduleRender();
