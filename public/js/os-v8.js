// HALO OS 8: boot screen, Start search, taskbar pins and quick settings.
import { APPS, icon, launch } from "/js/os.js";
const $ = (s) => document.querySelector(s);
const boot = $("#boot"), menu = $("#menu"), q = $("#q"), find = $("#find"), quick = $("#quick");

const done = () => boot.classList.add("gone");
boot.onclick = done;
setTimeout(done, matchMedia("(prefers-reduced-motion:reduce)").matches ? 600 : 3000);

const filter = (text) => { for (const b of $("#grid").children) { const t = text.trim().toLowerCase(), m = b.textContent.toLowerCase().includes(t); b.hidden = !m; b.classList.toggle("hit", !!t && m); } };
const enter = (e) => { if (e.key === "Enter") [...$("#grid").children].find((b) => !b.hidden)?.click(); };
q.oninput = () => filter(q.value);
find.onfocus = find.oninput = () => { menu.hidden = false; filter(find.value); };
q.onkeydown = find.onkeydown = enter;
$("#start").addEventListener("click", () => { q.value = ""; filter(""); });

for (const name of ["Explorer", "Browser", "YouTube", "Discord", "Spotify", "Steam", "Settings"]) {
  const b = Object.assign(document.createElement("button"), { innerHTML: icon(name, 24), title: name, onclick: () => launch(APPS.find((a) => a[0] === name)) });
  b.setAttribute("aria-label", "Open " + name);
  $("#pins").append(b);
}

$("#again").onclick = () => location.reload();
$("#off").onclick = () => {
  menu.hidden = true;
  boot.classList.remove("gone");
  boot.querySelector("p").textContent = "Powered off. Tap to start.";
  boot.querySelector(".load").hidden = true;
  boot.onclick = () => location.reload();
};

let localWall = "halo";
function render() {
  quick.replaceChildren();
  const tile = (label, on, fn) => {
    const b = Object.assign(document.createElement("button"), { textContent: label, onclick: () => { fn?.(); setTimeout(render, 100); } });
    b.setAttribute("aria-pressed", on);
    quick.append(b);
  };
  tile(navigator.onLine ? "Online" : "Offline", navigator.onLine);
  tile("Night light", !$("#night").hidden, () => { $("#night").hidden = !$("#night").hidden; });
  tile("Next wallpaper", false, () => window.haloOS.set("wallpaper", window.haloOS.walls[(window.haloOS.walls.indexOf(localWall) + 1) % window.haloOS.walls.length]) && (localWall = window.haloOS.walls[(window.haloOS.walls.indexOf(localWall) + 1) % window.haloOS.walls.length]));
  tile("Tidy windows", false, window.haloOS.tidy);
  tile("Lock", false, () => $("#lockbtn").click());
  tile("Full screen", !!document.fullscreenElement, () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()));
  const label = Object.assign(document.createElement("label"), { textContent: "Brightness" });
  const range = Object.assign(document.createElement("input"), { type: "range", min: 30, max: 100, value: 100 - $("#dim").style.opacity * 100 });
  range.oninput = () => { $("#dim").style.opacity = (100 - range.value) / 100; };
  label.append(range);
  quick.append(label);
  navigator.getBattery?.().then((bat) => quick.append(Object.assign(document.createElement("small"), { textContent: `Battery ${Math.round(bat.level * 100)}%` })));
}
$("#tray").onclick = () => { quick.hidden = !quick.hidden; if (!quick.hidden) render(); };
addEventListener("pointerdown", (e) => { if (!e.target.closest("#quick,#tray")) quick.hidden = true; }, true);

$("#all").onclick = () => $("#grid").classList.toggle("all");
for (const b of $("#rec").children) b.onclick = () => window.haloOS.open(b.dataset.app);

// First view matches the showcase layout on a big screen: Explorer top right, Start and quick settings open.
if (innerWidth >= 1200 && innerHeight >= 650) {
  if (!document.querySelector(".win")) {
    window.haloOS.open("Explorer");
    const w = document.querySelector('.win[aria-label="Explorer"]');
    Object.assign(w.style, { left: innerWidth - 710 + "px", top: "16px", width: "698px", height: "430px" });
  }
  if ($("#desk").inert !== true) { menu.hidden = false; quick.hidden = false; render(); }
}
