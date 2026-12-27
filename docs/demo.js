"use strict";
const reader = document.querySelector(".reader");
const pages = Array.from(reader.querySelectorAll("article"));
const sync = reader.querySelector(".sync");
const language = reader.querySelector(".lang");
const narrow = matchMedia("(max-width: 700px)");
const hint = document.querySelector(".hint");

// Decorative contours taper towards the text, keeping the centre clear.
const waves = document.querySelector("#waves");
const lines = Array.from({length: 32}, (_, i) => {
  const t = i / 31;
  return `<path d="M-40 ${143 + 185*t} C 144 ${-34+328*t} 195 ${365-158*t} 420 ${228+72*t} S 720 180 807 226
    M790 224 C 1080 ${328+12*t} 1110 ${391-298*t} 1342 ${176+103*t} S 1518 ${32+180*t} 1610 ${85+167*t}"/>`;
});
waves.innerHTML = `<defs><linearGradient id="mist">
  <stop stop-color="#82c9ca" stop-opacity=".65"/><stop offset=".32" stop-color="#82c9ca" stop-opacity="0"/>
  <stop offset=".66" stop-color="#64a9c3" stop-opacity="0"/><stop offset="1" stop-color="#64a9c3" stop-opacity=".55"/>
  </linearGradient></defs><g stroke="url(#mist)">${lines.join("")}</g>`;

// A single sinusoidal profile with two annotated crests one wavelength apart.
for (const [index, figure] of [...reader.querySelectorAll("figure")].entries()) {
  const label = index ? "波长" : "Wavelength";
  const profile = Array.from({length: 441}, (_, x) =>
    `${x},${(94 - 39 * Math.cos((x - 110) * Math.PI / 110)).toFixed(2)}`
  ).join(" ");
  figure.insertAdjacentHTML("afterbegin", `<svg viewBox="0 0 440 160" role="img" aria-label="${label}">
    <defs><linearGradient id="water${index}" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="#62c3c7" stop-opacity=".43"/><stop offset="1" stop-color="#8cd9dc" stop-opacity=".02"/>
    </linearGradient></defs>
    <path fill="url(#water${index})" d="M${profile} L440 160 H0Z"/>
    <path d="M0 94H440 M110 24V95 M330 24V95" stroke="#7da9b5" stroke-width="1" stroke-dasharray="3 5"/>
    <path d="M110 22h69m82 0h69m-6-4 6 4-6 4m-208-8-6 4 6 4" stroke="#457888" stroke-width="1.25"/>
    <text x="220" y="26" fill="#316477" text-anchor="middle" font-size="13" font-family="Segoe UI,Microsoft YaHei,sans-serif">${label}</text>
    <polyline points="${profile}" stroke="#11788b" stroke-width="2.5"/>
    <g stroke="white" stroke-width="2" fill="#197887"><circle cx="110" cy="55" r="5"/><circle cx="330" cy="55" r="5"/></g>
  </svg>`);
}
// The example has known pairs. Match row heights even when the fonts wrap differently.
function alignRows() {
  const rows = [...reader.querySelectorAll(".paper > *")];
  for (const row of rows) row.style.minHeight = "";
  if (narrow.matches || reader.dataset.mode === "layout") return;
  const columns = pages.map(page => Array.from(page.querySelector(".paper").children));
  const heights = columns[0].map((_, i) => Math.max(...columns.map(col => col[i].getBoundingClientRect().height)));
  columns.forEach(col => col.forEach((row, i) => row.style.minHeight = heights[i] + "px"));
}
new ResizeObserver(alignRows).observe(reader);
for (const row of reader.querySelectorAll("[data-pair]")) {
  row.tabIndex = 0;
  row.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      mark(row.dataset.pair);
    }
  });
}
function describe() {
  alignRows();
  hint.textContent = narrow.matches
    ? "选择一段，切换语言查看对应内容"
    : ({stream:"选择一段，对照原文与译文", layout:"保留栏位与图表，按页对照阅读", book:"在暖色书页上，安静读完一篇论文"})[reader.dataset.mode];
}
function mark(pair) {
  for (const el of reader.querySelectorAll("[data-pair]")) {
    el.classList.toggle("marked", el.dataset.pair === pair);
  }
}
reader.addEventListener("click", event => {
  const row = event.target.closest("[data-pair]");
  if (row && !window.getSelection()?.toString()) mark(row.dataset.pair);
  const button = event.target.closest("[data-view]");
  if (!button) return;
  reader.dataset.mode = button.dataset.view;
  for (const tab of reader.querySelectorAll("[data-view]")) {
    tab.setAttribute("aria-pressed", String(tab === button));
  }
  pages.forEach(page => page.scrollTop = 0);
  describe();
});
language.addEventListener("click", () => {
  const showSource = reader.dataset.side === "zh";
  const progress = fraction(pages[showSource ? 1 : 0]);
  reader.dataset.side = showSource ? "en" : "zh";
  language.textContent = showSource ? "看译文" : "看原文";
  move(pages[showSource ? 0 : 1], progress);
});
sync.addEventListener("click", () => {
  const enabled = sync.getAttribute("aria-pressed") !== "true";
  sync.setAttribute("aria-pressed", String(enabled));
  if (enabled) move(pages[1], fraction(pages[0]));
});
const pending = new WeakMap();
function fraction(page) {
  return page.scrollTop / Math.max(1, page.scrollHeight - page.clientHeight);
}
function move(page, progress) {
  page.scrollTop = progress * (page.scrollHeight - page.clientHeight);
  pending.set(page, page.scrollTop);
}
pages.forEach((page, i) => {
  page.addEventListener("scroll", () => {
    const expected = pending.get(page);
    pending.delete(page);
    if (expected === page.scrollTop || narrow.matches || sync.getAttribute("aria-pressed") !== "true") return;
    move(pages[1 - i], fraction(page));
  }, {passive:true});
});
narrow.addEventListener("change", describe);
describe();
