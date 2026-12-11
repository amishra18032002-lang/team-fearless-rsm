// NoiseMap | Team Fearless - dashboard
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, query, orderBy, limit, onSnapshot }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { rooms } from "./rooms.js";
import { staffCall, hasPin, setPin, clearPin } from "./staff.js";

const $ = (id) => document.getElementById(id);
const ONLINE_MS = 45000;          // a device is online if it reported in the last 45 s
const MAX_READINGS = 300;
const HIDDEN = new Set(["NM-TEST"]);
const VIEWS = ["overview", "live", "locations", "alerts", "devices", "history", "tracker", "display", "about"];
const PALETTE = {
  light: ["#1f2937", "#0369a1", "#7c3aed", "#be185d", "#0f766e", "#6b7280"],
  dark: ["#f3f4f6", "#7dd3fc", "#c4b5fd", "#f9a8d4", "#5eead4", "#9ca3af"]
};
const LEVEL_VAR = { Quiet: "--q", Low: "--l", Moderate: "--m", High: "--h" };
const SVGNS = "http://www.w3.org/2000/svg";

let rows = [];      // readings, newest first
let devices = [];   // device documents
let hourly = [];    // hourly summaries
let hourlyError = "";

// ---------- small helpers ----------
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const theme = () => document.documentElement.dataset.theme === "dark" ? "dark" : "light";
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}
const badge = (level) => h("span", { class: "badge b-" + (level || "none") }, level || "No data");
const dateOf = (ts) => (ts && ts.toDate ? ts.toDate() : new Date(ts));
const fmtTime = (d) => d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const fmtFull = (d) => d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const istDay = (d) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const levelOf = (ai) => (ai < 20 ? "Quiet" : ai < 50 ? "Low" : ai < 75 ? "Moderate" : "High");
function ago(d) {
  const s = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  return s < 60 ? s + " s ago" : s < 3600 ? Math.round(s / 60) + " min ago" : Math.round(s / 3600) + " h ago";
}
const isOnline = (dev) => dev.lastSeen && Date.now() - dateOf(dev.lastSeen).getTime() <= ONLINE_MS;
const roomName = (id) => (rooms.find((r) => r.id === id) || {}).name || id;
function empty(node, text) { node.replaceChildren(h("p", { class: "muted" }, text)); }
function showError(msg) { const e = $("error"); e.textContent = msg || ""; e.hidden = !msg; }
function allLocations() {
  const ids = new Set(rooms.map((r) => r.id));
  rows.forEach((r) => ids.add(r.locationId));
  devices.forEach((d) => d.locationId && ids.add(d.locationId));
  return [...ids];
}
function deviceFor(locId) {
  return devices.filter((d) => d.locationId === locId)
    .sort((a, b) => dateOf(b.lastSeen || 0) - dateOf(a.lastSeen || 0))[0];
}
function primaryDevice() {      // the most recently seen device, preferring online ones
  return [...devices].sort((a, b) => (isOnline(b) - isOnline(a)) || (dateOf(b.lastSeen || 0) - dateOf(a.lastSeen || 0)))[0];
}

// ---------- sparkline (inline SVG) ----------
function sparkline(values, color) {
  const w = 420, hh = 56, pad = 4;
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", "0 0 " + w + " " + hh);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "spark");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Activity Index over the last " + values.length + " readings");
  if (values.length < 2) return svg;
  const pts = values.map((v, i) => [
    pad + (i * (w - 2 * pad)) / (values.length - 1),
    hh - pad - (Math.min(100, Math.max(0, v)) / 100) * (hh - 2 * pad)
  ]);
  const line = document.createElementNS(SVGNS, "polyline");
  line.setAttribute("points", pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" "));
  line.setAttribute("fill", "none");
  line.setAttribute("stroke", color);
  line.setAttribute("stroke-width", "2.5");
  line.setAttribute("stroke-linejoin", "round");
  line.setAttribute("vector-effect", "non-scaling-stroke");
  svg.append(line);
  return svg;
}
function recentValues(deviceId, n) {
  return rows.filter((r) => r.deviceId === deviceId).slice(0, n).map((r) => r.activityIndex).reverse();
}

// ---------- gauge (inline SVG ring) ----------
function gauge(value, color) {
  const R = 42, C = 2 * Math.PI * R;
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("class", "gauge-svg");
  svg.setAttribute("aria-hidden", "true");
  const ring = (stroke, dash) => {
    const c = document.createElementNS(SVGNS, "circle");
    c.setAttribute("cx", "50"); c.setAttribute("cy", "50"); c.setAttribute("r", String(R));
    c.setAttribute("fill", "none"); c.setAttribute("stroke", stroke); c.setAttribute("stroke-width", "9");
    c.setAttribute("stroke-linecap", "round"); c.setAttribute("transform", "rotate(-90 50 50)");
    if (dash != null) c.setAttribute("stroke-dasharray", dash.toFixed(1) + " " + C.toFixed(1));
    return c;
  };
  svg.append(ring(cssVar("--line"), null));
  if (value != null) svg.append(ring(color, Math.max(0.5, (Math.min(100, value) / 100) * C)));
  const t = document.createElementNS(SVGNS, "text");
  t.setAttribute("x", "50"); t.setAttribute("y", "57"); t.setAttribute("text-anchor", "middle"); t.setAttribute("class", "g-num");
  t.textContent = value == null ? "–" : String(value);
  svg.append(t);
  return svg;
}

// ---------- routing ----------
function currentView() {
  const id = (location.hash || "#overview").slice(1);
  return VIEWS.includes(id) ? id : "overview";
}
function route() {
  const v = currentView();
  VIEWS.forEach((n) => { $("v-" + n).hidden = n !== v; });
  document.body.classList.toggle("display-mode", v === "display");
  document.querySelectorAll("#nav a").forEach((a) => {
    const on = a.dataset.v === v;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  if (v === "live") { renderLive(); lineChart.resize(); barChart.resize(); }
  if (v === "overview") loadStrip();
  if (v === "display") renderDisplay();
  if (v === "alerts") loadAlerts();
  if (v === "tracker") loadConcerns();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

// ---------- theme ----------
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("nm_theme", t); } catch (e) { /* ignore */ }
  $("theme").textContent = t === "dark" ? "Light mode" : "Dark mode";
  renderLive();
  renderNow(); renderDisplay();
}
$("theme").addEventListener("click", () => applyTheme(theme() === "dark" ? "light" : "dark"));

// ---------- overview ----------
function renderNow() {
  const dev = primaryDevice(), card = $("now");
  if (!dev) {
    card.className = "card now r-none";
    $("now-num").replaceChildren(gauge(null)); $("now-num").setAttribute("aria-label", "Current Activity Index: no data");
    $("now-room").textContent = "Waiting for the first reading…";
    const lv = $("now-level"); lv.textContent = "No data"; lv.className = "badge b-none";
    $("now-spark").replaceChildren();
    return;
  }
  const on = isOnline(dev);
  card.className = "card now r-" + (on ? dev.lastLevel : "none");
  $("now-num").replaceChildren(gauge(on ? dev.lastIndex : null, on ? cssVar(LEVEL_VAR[dev.lastLevel]) : cssVar("--muted")));
  $("now-num").setAttribute("aria-label", "Current Activity Index: " + (on ? dev.lastIndex + " out of 100, " + dev.lastLevel : "sensor offline"));
  $("now-room").textContent = roomName(dev.locationId);
  const lv = $("now-level"); lv.textContent = on ? dev.lastLevel : "Offline"; lv.className = "badge b-" + (on ? dev.lastLevel : "none");
  $("now-meta").textContent = (on ? "Live · " : "Last seen ") + ago(dateOf(dev.lastSeen)) + " · Activity Index (0–100)";
  $("now-spark").replaceChildren(sparkline(recentValues(dev.deviceId, 30), on ? cssVar(LEVEL_VAR[dev.lastLevel]) : cssVar("--muted")));
}

function renderOverview() {
  const online = devices.filter(isOnline);
  $("o-devs").textContent = devices.length;
  $("o-on").textContent = online.length;
  $("o-locs").textContent = new Set(online.map((d) => d.locationId)).size;

  const latest = $("o-latest");
  if (!devices.length) { empty(latest, "Waiting for sensor data."); }
  else {
    latest.replaceChildren(...devices.map((d) => h("div", { class: "item" },
      h("div", null, h("strong", null, d.deviceId), h("div", { class: "meta" }, roomName(d.locationId) + " · " + (d.lastSeen ? ago(dateOf(d.lastSeen)) : "no data"))),
      h("div", null, badge(isOnline(d) ? d.lastLevel : null), " ", isOnline(d) ? "Index " + d.lastIndex : "Offline"))));
  }
  $("o-rooms").replaceChildren(...rooms.map((r) => {
    const dev = deviceFor(r.id);
    return h("div", { class: "item" }, h("strong", null, r.name),
      dev ? (isOnline(dev) ? badge(dev.lastLevel) : h("span", { class: "badge b-none" }, "Offline")) : h("span", { class: "meta" }, "No device"));
  }));
}

async function loadStrip() {
  const txt = $("strip-text");
  if (!hasPin()) { txt.textContent = "Sign in as the team to see alerts."; return; }
  try {
    const items = (await staffCall("alerts")).items;
    const today = istDay(new Date());
    const todays = items.filter((a) => istDay(dateOf(a.createdAt)) === today);
    const open = items.filter((a) => a.status === "open").length;
    txt.textContent = todays.length
      ? todays.length + " today · last: " + roomName(todays[0].locationId) + " at " + fmtTime(dateOf(todays[0].createdAt)) + (open ? " · " + open + " open" : "")
      : "No alerts today." + (open ? " " + open + " older alert" + (open > 1 ? "s" : "") + " still open." : "");
  } catch (e) { txt.textContent = e.message; }
}
setInterval(() => { if (currentView() === "overview" && hasPin()) loadStrip(); }, 30000);

// ---------- live monitoring ----------
const bandsPlugin = {
  id: "bands",
  beforeDatasetsDraw(chart) {
    const y = chart.scales.y; if (!y) return;
    const { ctx, chartArea: { left, right } } = chart;
    const bands = [[0, 20, "--q-bg", "Quiet"], [20, 50, "--l-bg", "Low"], [50, 75, "--m-bg", "Moderate"], [75, 100, "--h-bg", "High"]];
    ctx.save();
    ctx.font = "11px system-ui, sans-serif"; ctx.textAlign = "right";
    bands.forEach(([a, b, v, name]) => {
      const y1 = y.getPixelForValue(b), y2 = y.getPixelForValue(a);
      ctx.fillStyle = cssVar(v); ctx.fillRect(left, y1, right - left, y2 - y1);
      ctx.fillStyle = cssVar("--muted"); ctx.fillText(name, right - 6, y1 + 13);
    });
    ctx.restore();
  }
};
Chart.defaults.color = cssVar("--muted");
Chart.defaults.borderColor = cssVar("--line");
const mutedC = () => cssVar("--muted");
const lineC = () => cssVar("--line");
const lineChart = new Chart($("c-line"), {
  type: "line", data: { datasets: [] }, plugins: [bandsPlugin],
  options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
    scales: {
      y: { min: 0, max: 100, grid: { color: lineC }, ticks: { color: mutedC }, title: { display: true, text: "Activity Index (uncalibrated)", color: mutedC } },
      x: { type: "linear", grid: { color: lineC }, ticks: { color: mutedC, maxTicksLimit: 7, callback: (v) => fmtTime(new Date(v)) } }
    },
    plugins: { legend: { display: true, labels: { color: mutedC } }, tooltip: { callbacks: { title: (items) => fmtTime(new Date(items[0].parsed.x)) } } } }
});
const barChart = new Chart($("c-bar"), {
  type: "bar", data: { labels: [], datasets: [{ label: "Average Activity Index", data: [], backgroundColor: "#e75d0a" }] },
  options: { responsive: true, maintainAspectRatio: false, animation: false,
    scales: { y: { min: 0, max: 100, grid: { color: lineC }, ticks: { color: mutedC } }, x: { grid: { display: false }, ticks: { color: mutedC } } },
    plugins: { legend: { display: false } } }
});

function inRange(r, minutes) { return !minutes || Date.now() - dateOf(r.timestamp).getTime() <= minutes * 60000; }

function renderLive() {
  const minutes = Number($("l-range").value);
  const loc = $("l-loc").value;
  const inTime = rows.filter((r) => inRange(r, minutes));
  const filtered = inTime.filter((r) => !loc || r.locationId === loc);
  const colours = PALETTE[theme()];

  const byLoc = {};
  filtered.forEach((r) => { (byLoc[r.locationId] = byLoc[r.locationId] || []).push(r); });
  lineChart.data.datasets = Object.keys(byLoc).sort().map((id, i) => ({
    label: roomName(id), borderColor: colours[i % colours.length], backgroundColor: colours[i % colours.length],
    tension: 0.25, pointRadius: 2, borderWidth: 2,
    data: byLoc[id].slice().reverse().map((r) => ({ x: dateOf(r.timestamp).getTime(), y: r.activityIndex }))
  }));
  lineChart.update();

  const groups = {};
  inTime.forEach((r) => { (groups[r.locationId] = groups[r.locationId] || []).push(r.activityIndex); });
  const ids = Object.keys(groups).sort();
  barChart.data.labels = ids.map(roomName);
  barChart.data.datasets[0].backgroundColor = cssVar("--accent") || "#e75d0a";
  barChart.data.datasets[0].data = ids.map((id) => Math.round(groups[id].reduce((a, b) => a + b, 0) / groups[id].length));
  barChart.update();

  const list = $("l-list");
  if (!filtered.length) empty(list, "No readings in this range.");
  else list.replaceChildren(...filtered.slice(0, 10).map((r) => h("div", { class: "item" },
    h("div", null, h("strong", null, fmtTime(dateOf(r.timestamp))), h("div", { class: "meta" }, roomName(r.locationId))),
    h("div", null, badge(r.level), " Index ", r.activityIndex))));

  const heart = $("l-heart");
  const live = devices.filter(isOnline).length;
  heart.textContent = devices.length ? "Heartbeat: " + live + " of " + devices.length + " online" : "Heartbeat: waiting";
  heart.className = "chip " + (devices.length ? (live ? "ok" : "bad") : "");
}

// ---------- locations (floorplan) ----------
function renderLocations() {
  const known = new Set(rooms.map((r) => r.id));
  const extra = allLocations().filter((id) => !known.has(id) && !HIDDEN_LOC(id)).map((id) => ({ id, name: id }));
  $("floor").replaceChildren(...[...rooms, ...extra].map((r) => {
    const dev = deviceFor(r.id);
    const on = dev && isOnline(dev);
    const style = r.x ? "--x:" + r.x + ";--y:" + r.y + ";--w:" + r.w + ";--h:" + r.h : null;
    return h("div", { class: "room " + (on ? "r-" + dev.lastLevel : "r-off"), style },
      h("h3", null, r.name), h("span", { class: "id" }, r.id),
      dev ? (on ? [h("span", { class: "idx" }, dev.lastIndex), badge(dev.lastLevel), h("span", { class: "muted small" }, ago(dateOf(dev.lastSeen)))]
                : [h("span", { class: "badge b-none" }, "Offline"), h("span", { class: "muted small" }, "Last seen " + ago(dateOf(dev.lastSeen)))])
          : h("span", { class: "muted" }, "No device"));
  }));
}
function HIDDEN_LOC(id) { return id === "LOC-TEST"; }

// ---------- devices ----------
function renderDevices() {
  const box = $("dev-box");
  if (!devices.length) { empty(box, "No device records yet."); return; }
  box.replaceChildren(h("table", null,
    h("thead", null, h("tr", null, ...["Device", "Location", "Status", "Last seen", "Index", "Wi-Fi (dBm)", "Uptime"].map((t) => h("th", null, t)))),
    h("tbody", null, ...devices.map((d) => h("tr", null,
      h("td", null, d.deviceId), h("td", null, roomName(d.locationId)),
      h("td", null, isOnline(d) ? "Online" : "Offline"),
      h("td", null, d.lastSeen ? fmtFull(dateOf(d.lastSeen)) : "-"),
      h("td", null, d.lastIndex ?? "-"), h("td", null, d.rssi ?? "-"),
      h("td", null, d.uptimeSec != null ? Math.round(d.uptimeSec / 60) + " min" : "-"))))));
}

// ---------- history ----------
function historyRows() {
  const loc = $("h-loc").value, lvl = $("h-level").value, minutes = Number($("h-range").value);
  return rows.filter((r) => (!loc || r.locationId === loc) && (!lvl || r.level === lvl) && inRange(r, minutes));
}
function renderHistory() {
  const data = historyRows();
  $("h-count").textContent = "Showing " + Math.min(100, data.length) + " of " + data.length + " matching readings (the latest " + MAX_READINGS + " are loaded).";
  const body = $("h-rows");
  if (!data.length) { body.replaceChildren(h("tr", null, h("td", { colspan: 7, class: "muted" }, "No readings match."))); return; }
  body.replaceChildren(...data.slice(0, 100).map((r) => h("tr", null,
    h("td", null, fmtFull(dateOf(r.timestamp))), h("td", null, roomName(r.locationId)), h("td", null, badge(r.level)),
    h("td", null, r.activityIndex), h("td", null, r.p2p), h("td", null, Number(r.rms).toFixed(2)), h("td", null, r.rssi))));
}
function csvCell(v) {
  let s = String(v ?? "");
  if (typeof v === "string" && /^[=+\-@]/.test(s)) s = "'" + s;      // stop spreadsheet formula injection
  return '"' + s.replace(/"/g, '""') + '"';
}
$("csv").addEventListener("click", () => {
  const head = ["time", "device", "location", "level", "activity_index", "peak_to_peak", "rms", "mean", "max", "min", "wifi_dbm"];
  const lines = [head.join(",")].concat(historyRows().map((r) => [
    dateOf(r.timestamp).toISOString(), r.deviceId, r.locationId, r.level, r.activityIndex, r.p2p, r.rms, r.mean, r.max, r.min, r.rssi
  ].map(csvCell).join(",")));
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
  const a = h("a", { href: url, download: "noisemap-readings.csv" });
  document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
});

// ---------- busiest-times heatmap ----------
function lastDays(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    out.push({
      key: istDay(d).replace(/-/g, ""),
      label: d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" })
    });
  }
  return out;
}
const hourLabel = (hr) => (hr % 12 || 12) + (hr < 12 ? " am" : " pm");
function renderHeat() {
  const box = $("heat-box");
  if (hourlyError) { empty(box, hourlyError); return; }
  const loc = $("h-loc").value;
  const cells = {};
  hourly.filter((d) => d.hourKey && (!loc || d.locationId === loc)).forEach((d) => {
    const k = d.hourKey.slice(0, 8) + "|" + Number(d.hourKey.slice(8, 10));
    const c = cells[k] || (cells[k] = { sum: 0, count: 0 });
    c.sum += d.sum || 0; c.count += d.count || 0;
  });
  if (!Object.keys(cells).length) { empty(box, "No hourly data yet. It builds up as the sensor keeps sending readings."); return; }
  const hours = Array.from({ length: 24 }, (_, i) => i);
  box.replaceChildren(h("table", { class: "heat", "aria-label": "Average Activity Index by day and hour" },
    h("thead", null, h("tr", null, h("th", null), ...hours.map((hr) => h("th", { scope: "col" }, hr % 3 === 0 ? hourLabel(hr).replace(" ", "") : "")))),
    h("tbody", null, ...lastDays(7).map((day) => h("tr", null, h("th", { class: "day", scope: "row" }, day.label),
      ...hours.map((hr) => {
        const c = cells[day.key + "|" + hr];
        if (!c || !c.count) return h("td", { "aria-label": day.label + ", " + hourLabel(hr) + ": no data", title: "No data" });
        const avg = Math.round(c.sum / c.count);
        const pct = Math.round(Math.sqrt(Math.min(100, avg) / 100) * 100);     // sqrt scale keeps low values visible
        const text = day.label + ", " + hourLabel(hr) + ": average index " + avg + " (" + levelOf(avg) + "), " + c.count + " readings";
        return h("td", { title: text, "aria-label": text, style: "background: color-mix(in srgb, var(--heat-hi) " + pct + "%, var(--heat-lo))" });
      }))))));
}

// ---------- filters ----------
function fillSelect(sel, first, ids) {
  const keep = sel.value;
  sel.replaceChildren(h("option", { value: "" }, first), ...ids.map((id) => h("option", { value: id }, roomName(id))));
  sel.value = ids.includes(keep) ? keep : "";
}
let lastLocKey = "";
function refreshFilters() {
  const ids = allLocations().filter((id) => !HIDDEN_LOC(id));
  const key = ids.join("|");
  if (key === lastLocKey) return;
  lastLocKey = key;
  fillSelect($("l-loc"), "All locations", ids);
  fillSelect($("h-loc"), "All locations", ids);
}
["l-range", "l-loc"].forEach((id) => $(id).addEventListener("change", renderLive));
["h-loc", "h-level", "h-range"].forEach((id) => $(id).addEventListener("change", () => { renderHistory(); renderHeat(); }));

// ---------- display mode ----------
function renderDisplay() {
  const dev = primaryDevice(), board = $("board");
  if (!dev) { board.className = "board r-none"; return; }
  const on = isOnline(dev);
  board.className = "board r-" + (on ? dev.lastLevel : "none");
  $("b-room").textContent = roomName(dev.locationId);
  $("b-num").textContent = on ? dev.lastIndex : "–";
  $("b-level").textContent = on ? dev.lastLevel : "Sensor offline";
  $("b-meta").textContent = (on ? "Live · " : "Last seen ") + ago(dateOf(dev.lastSeen)) + " · Raw sensor activity, not decibels";
  $("b-spark").replaceChildren(sparkline(recentValues(dev.deviceId, 40), on ? cssVar(LEVEL_VAR[dev.lastLevel]) : cssVar("--muted")));
}
$("fs").addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
});

// ---------- team sign in ----------
function updateAuth() {
  const chip = $("auth-chip");
  chip.textContent = hasPin() ? "Team signed in" : "Public view";
  chip.className = "chip" + (hasPin() ? " team" : "");
  $("signout").hidden = !hasPin();
}
$("signout").addEventListener("click", () => { clearPin(); updateAuth(); route(); });

function showGate(key, on) { $("gate-" + key).hidden = !on; $("content-" + key).hidden = on; }
function staffError(key, e) {
  if (/passcode|Too many/i.test(e.message)) {
    clearPin(); updateAuth(); showGate(key, true); $("pinmsg-" + key).textContent = e.message;
  } else { $("err-" + key).textContent = e.message; }
}
["alerts", "tracker"].forEach((key) => {
  async function unlock() {
    const input = $("pin-" + key), msg = $("pinmsg-" + key);
    setPin(input.value); msg.textContent = "Checking…";
    try { await staffCall("check"); input.value = ""; msg.textContent = ""; updateAuth(); route(); }
    catch (e) { clearPin(); updateAuth(); msg.textContent = e.message; }
  }
  $("unlock-" + key).addEventListener("click", unlock);
  $("pin-" + key).addEventListener("keydown", (e) => { if (e.key === "Enter") unlock(); });
});

// ---------- staffroom alerts ----------
async function loadAlerts() {
  if (!hasPin()) { showGate("alerts", true); return; }
  showGate("alerts", false); $("err-alerts").textContent = "";
  try { renderAlerts((await staffCall("alerts")).items); } catch (e) { staffError("alerts", e); }
}
function renderAlerts(items) {
  const box = $("alerts-box");
  if (!items.length) { empty(box, "No classroom alerts."); return; }
  const act = (id, status, label) => h("button", { class: "btn ghost", onclick: async () => {
    try { await staffCall("ackAlert", { id, status }); loadAlerts(); } catch (e) { staffError("alerts", e); } } }, label);
  box.replaceChildren(h("table", null,
    h("thead", null, h("tr", null, ...["Time", "Location", "Peak index", "Warnings", "Status", ""].map((t) => h("th", null, t)))),
    h("tbody", null, ...items.map((a) => h("tr", null,
      h("td", null, fmtFull(dateOf(a.createdAt))), h("td", null, roomName(a.locationId)), h("td", null, a.peakIndex),
      h("td", null, a.warningCount), h("td", null, a.status),
      h("td", null, a.status === "open" ? act(a.id, "acknowledged", "Acknowledge") : null, " ",
        a.status !== "resolved" ? act(a.id, "resolved", "Mark resolved") : null))))));
}
setInterval(() => { if (currentView() === "alerts" && hasPin()) loadAlerts(); }, 20000);

// ---------- action tracker ----------
$("f-loc").replaceChildren(...rooms.map((r) => h("option", { value: r.id }, r.name)));
$("concern-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("err-tracker").textContent = "";
  try {
    await staffCall("addConcern", { locationId: $("f-loc").value, category: $("f-cat").value, description: $("f-desc").value });
    $("f-desc").value = "";
    loadConcerns();
  } catch (err) { staffError("tracker", err); }
});

async function loadConcerns() {
  if (!hasPin()) { showGate("tracker", true); return; }
  showGate("tracker", false);
  try { const d = await staffCall("concerns"); renderConcerns(d.items, d.stages); } catch (e) { staffError("tracker", e); }
}
function renderConcerns(items, stages) {
  const box = $("concerns");
  if (!items.length) { empty(box, "No concerns logged yet."); return; }
  box.replaceChildren(...items.map((c) => {
    const note = h("input", { type: "text", maxlength: 300, "aria-label": "Note",
      placeholder: c.stage === 5 ? "Evidence note (required to close)" : "Note (optional)" });
    return h("article", { class: "card concern" },
      h("div", { class: "top" }, h("div", null, h("h3", null, roomName(c.locationId) + " · " + c.category),
        h("span", { class: "muted small" }, fmtFull(dateOf(c.createdAt)))),
        h("span", { class: "chip" }, c.stage === 6 ? "Closed" : "Stage " + c.stage + " of 6")),
      h("p", null, c.description),
      h("ol", { class: "steps" }, ...stages.map((s, i) => h("li", { class: i + 1 < c.stage ? "done" : i + 1 === c.stage ? "now" : "" }, s))),
      h("ul", { class: "log" }, ...(c.stageLog || []).map((l) => h("li", null, stages[l.stage - 1] + " · " + fmtFull(dateOf(l.at)) + (l.note ? " · " + l.note : "")))),
      c.stage < 6 ? h("div", { class: "row" }, note, h("button", { class: "btn ghost", onclick: async () => {
        try { await staffCall("advanceConcern", { id: c.id, note: note.value }); loadConcerns(); } catch (e) { staffError("tracker", e); } } },
        "Move to: " + stages[c.stage])) : null);
  }));
}

// ---------- render loop ----------
function renderAll() {
  refreshFilters();
  renderNow(); renderOverview(); renderLocations(); renderDevices(); renderHistory(); renderHeat();
  if (currentView() === "live") renderLive();
  if (currentView() === "display") renderDisplay();
}
setInterval(() => {
  renderNow(); renderOverview(); renderLocations(); renderDevices();
  if (currentView() === "live") renderLive();
  if (currentView() === "display") renderDisplay();
}, 5000);

// ---------- data ----------
function explain(err) {
  return err && err.code === "permission-denied"
    ? "The site is not allowed to read the database. Publish the Firestore rules (readings, devices and hourly: allow read)."
    : "Could not load data: " + (err && err.message ? err.message : err);
}
function startData() {
  const db = getFirestore(initializeApp(firebaseConfig));
  onSnapshot(query(collection(db, "readings"), orderBy("timestamp", "desc"), limit(MAX_READINGS)), (snap) => {
    showError("");
    rows = snap.docs.map((d) => d.data()).filter((r) => r.timestamp && !HIDDEN.has(r.deviceId));
    renderAll();
  }, (err) => showError(explain(err)));
  onSnapshot(collection(db, "devices"), (snap) => {
    devices = snap.docs.map((d) => d.data()).filter((d) => !HIDDEN.has(d.deviceId));
    renderAll();
  }, (err) => showError(explain(err)));
  onSnapshot(query(collection(db, "hourly"), orderBy("hourKey", "desc"), limit(400)), (snap) => {
    hourlyError = "";
    hourly = snap.docs.map((d) => d.data()).filter((d) => !/TEST/.test(d.locationId || ""));
    renderHeat();
  }, (err) => {
    hourlyError = err && err.code === "permission-denied"
      ? "Busiest times need one more Firestore rule: allow read on the hourly collection."
      : "Could not load hourly data.";
    renderHeat();
  });
}

$("theme").textContent = theme() === "dark" ? "Light mode" : "Dark mode";
updateAuth();
route();
startData();