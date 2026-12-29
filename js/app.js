import { equipment, icon, markerLayer } from './equipment.js?v=17';
import { ISO_W, ISO_H } from './iso.js?v=17';
import { T, SPRITES } from './sprites.js?v=17';
import { MAP, ROOMS, LAYOUT, defaultObjects, fmtDate, restoreObject } from './house.js?v=17';
import { weather, refreshWeather, currentEnv } from './env.js';
import { createScene } from './scene.js?v=17';
import { getCode, setCode, takeCodeFromUrl, pull, push } from './sync.js';

const KEY = `casa-pixel:v${LAYOUT}`;
const W = MAP[0].length * T, H = MAP.length * T; // logical ("art") size; drawn at S real pixels per unit

const $ = id => document.getElementById(id);
const canvas = $('house');

// ---------- state ----------
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(saved) && saved.length) return saved.filter(o => SPRITES[o.type]).map(restoreObject);
  } catch { /* storage unavailable or corrupt: fall back to the default house */ }
  return defaultObjects();
}
function saveLocal() {
  try { localStorage.setItem(KEY, JSON.stringify(objects)); } catch { /* ignore */ }
}
function save() { saveLocal(); queuePush(); }

let objects = load();
let sel = { obj: null, plant: null }; // selected object, and (optionally) one plant inside it
let editMode = false;
const override = { time: 'auto', sky: 'auto' };
const view = { z: 1, ox: 0, oy: 0 }; // zoom and the logical point at the top-left corner

// ---------- plants ----------
const today = () => fmtDate(new Date());
const utc = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const daysSince = s => Math.round((utc(today()) - utc(s)) / 864e5);
const remaining = p => p.intervalDays - daysSince(p.lastWatered);
const statusText = p => {
  const n = remaining(p);
  if (n < 0) return `Atrasada ${-n} d`;
  if (n === 0) return 'Regar hoje';
  return `Daqui a ${n} d`;
};
const prettyDate = s => new Date(utc(s)).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const isGroup = o => Array.isArray(o.plants);
const plantsOf = o => (isGroup(o) ? o.plants : o.plant ? [o.plant] : []);
const keyOf = (o, p) => p.id || o.id;
const thirstyIn = o => plantsOf(o).filter(p => remaining(p) <= 0).length;
const entries = () => objects.flatMap(o => plantsOf(o).map(p => ({ o, p, key: keyOf(o, p) })))
  .sort((a, b) => remaining(a.p) - remaining(b.p));
const water = p => { p.lastWatered = today(); if (p.history[0] !== today()) p.history.unshift(today()); };
const newPlant = (name, species, interval) => ({
  name, species, intervalDays: Math.max(1, Math.round(Number(interval)) || 7), lastWatered: today(), history: [today()],
});

function roomOf(o) {
  const s = SPRITES[o.type];
  const cx = o.x + s.w / T / 2, cy = o.y + s.h / T - 0.25;
  // things hung on a back wall belong to the room below it (the wall is two tiles tall)
  const room = [0, 1, 2].map(dy => ROOMS.find(r => cx >= r.x && cx < r.x + r.w && cy + dy >= r.y && cy + dy < r.y + r.h)).find(Boolean);
  return room ? room.name : 'Fora de casa';
}

const { render: draw, iso, drawOrder, updateCat, cat } = createScene(canvas, $('house3d'), {
  view, getObjects: () => objects, getEnv: () => currentEnv(override),
  getSelection: () => sel, plantsOf, thirstyIn, roomOf, isEditing: () => editMode,
});
window.casaCat = cat;

// Navigation only. HA state and controls stay in the authenticated, locally served panel.
const homeLink = document.querySelector('.ha-link').href;
const panelUrl = item => homeLink + '?obj=' + encodeURIComponent(item.key);
const pins = [...document.querySelectorAll('.pins')];
const [place2d, place3d] = pins.map(layer => markerLayer(layer, item => {
  window.open(panelUrl(item), '_blank', 'noopener,noreferrer');
}));
const smartLinks = $('smart-links');
for (const item of equipment) {
  const a = document.createElement('a');
  a.href = panelUrl(item);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.innerHTML = icon(item.icon);
  a.append(item.name);
  smartLinks.querySelector('.actions').append(a);
}
function showEquipment(show) {
  $('equipment').setAttribute('aria-pressed', String(show));
  smartLinks.hidden = !show;
  for (const layer of pins) layer.hidden = !show;
  render();
}
$('equipment').addEventListener('click', () => {
  if (editMode) setEdit(false);
  showEquipment(smartLinks.hidden);
});
function render(t) {
  draw(t);
  if (smartLinks.hidden) return;
  place2d(objects, view, o => [o.x*T, o.y*T, SPRITES[o.type].w, SPRITES[o.type].h], W, H);
  place3d(objects, iso.view, o => iso.bounds(o.id), ISO_W, ISO_H);
}

// ---------- view: size, zoom, pan ----------
function fit() {
  const cssW = canvas.parentElement.clientWidth, cssH = Math.round(cssW * H / W);
  canvas.style.height = `${cssH}px`;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  iso.fit();
  render();
}

function clampView() {
  view.z = Math.min(8, Math.max(1, view.z));
  view.ox = Math.min(W - W / view.z, Math.max(0, view.ox));
  view.oy = Math.min(H - H / view.z, Math.max(0, view.oy));
  // at 1× let the page scroll under the finger; once zoomed (or editing) the canvas takes every gesture
  canvas.style.touchAction = view.z > 1 || editMode ? 'none' : 'pan-y';
  $('z-level').textContent = `${Math.round(view.z * 100)}%`;
}

// Zoom by `factor`, keeping the point at canvas fraction (fx, fy) where it is.
function zoomAt(fx, fy, factor) {
  const lx = view.ox + fx * W / view.z, ly = view.oy + fy * H / view.z;
  view.z = Math.min(8, Math.max(1, view.z * factor));
  view.ox = lx - fx * W / view.z; view.oy = ly - fy * H / view.z;
  clampView(); render();
}

const frac = e => {
  const b = canvas.getBoundingClientRect();
  return { fx: (e.clientX - b.left) / b.width, fy: (e.clientY - b.top) / b.height, b };
};
const toLogical = ({ fx, fy }) => ({ x: view.ox + fx * W / view.z, y: view.oy + fy * H / view.z });

function hit(p, any) {
  return drawOrder().reverse().find(o => {
    if (!any && !plantsOf(o).length && !isGroup(o)) return false;
    const s = SPRITES[o.type], x = o.x * T, y = o.y * T;
    return p.x >= x - 2 && p.x < x + s.w + 2 && p.y >= y - 2 && p.y < y + s.h + 2;
  });
}

function select(o) {
  if (!o) sel = { obj: null, plant: null };
  else if (isGroup(o)) sel = { obj: o.id, plant: null };
  else if (o.plant) sel = { obj: o.id, plant: keyOf(o, o.plant) };
  else if (!editMode) sel = { obj: null, plant: null };
}

const pointers = new Map(); // pointerId -> last event
let gesture = null;         // { type: 'tap' | 'drag' | 'pinch', ... }

canvas.addEventListener('pointerdown', e => {
  pointers.set(e.pointerId, e);
  canvas.setPointerCapture(e.pointerId);
  if (pointers.size === 2) { // pinch: remember the logical point under the midpoint
    const [a, b] = [...pointers.values()];
    const mid = frac({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
    gesture = { type: 'pinch', dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: view.z, anchor: toLogical(mid) };
    return;
  }
  if (pointers.size > 2) return;
  const f = frac(e), p = toLogical(f);
  const o = editMode ? hit(p, true) : null;
  if (o) {
    select(o);
    gesture = { type: 'drag', o, dx: p.x - o.x * T, dy: p.y - o.y * T };
    refresh();
  } else {
    gesture = { type: 'tap', sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy, moved: false };
  }
});

canvas.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, e);
  if (!gesture) return;
  if (gesture.type === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const mid = frac({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
    const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    view.z = Math.min(8, Math.max(1, gesture.z * dist / gesture.dist));
    view.ox = gesture.anchor.x - mid.fx * W / view.z;
    view.oy = gesture.anchor.y - mid.fy * H / view.z;
    clampView(); render();
  } else if (gesture.type === 'drag') {
    const p = toLogical(frac(e)), s = SPRITES[gesture.o.type];
    const snap = v => Math.round(v / (T / 2)) / 2;
    gesture.o.x = Math.min(W / T - s.w / T, Math.max(0, snap(p.x - gesture.dx)));
    gesture.o.y = Math.min(H / T - s.h / T, Math.max(0, snap(p.y - gesture.dy)));
    render();
  } else if (gesture.type === 'tap') {
    const dx = e.clientX - gesture.sx, dy = e.clientY - gesture.sy;
    if (Math.abs(dx) + Math.abs(dy) > 6) gesture.moved = true;
    if (gesture.moved && view.z > 1) { // drag the view around
      const b = canvas.getBoundingClientRect();
      view.ox = gesture.ox - dx / b.width * W / view.z;
      view.oy = gesture.oy - dy / b.height * H / view.z;
      clampView(); render();
    }
  }
});

function pointerEnd(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  const g = gesture;
  if (!g) return;
  if (g.type === 'pinch') { if (pointers.size < 2) gesture = null; return; }
  gesture = null;
  if (g.type === 'drag') { save(); refresh(); }
  else if (g.type === 'tap' && !g.moved && e.type === 'pointerup') {
    select(hit(toLogical(frac(e)), false));
    refresh();
  }
}
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', pointerEnd);

canvas.addEventListener('wheel', e => {
  if (view.z === 1 && e.deltaY > 0) return; // nothing left to zoom out: let the page scroll
  e.preventDefault();
  const f = frac(e);
  zoomAt(f.fx, f.fy, Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0018)));
}, { passive: false });

$('z-in').addEventListener('click', () => zoomAt(0.5, 0.5, 1.5));
$('z-out').addEventListener('click', () => zoomAt(0.5, 0.5, 1 / 1.5));
$('z-reset').addEventListener('click', () => { view.z = 1; clampView(); render(); });

// ---------- 2.5D view: same gestures as the top-down view, on the same data ----------
// Tap selects; wheel, pinch or the buttons zoom; drag pans when zoomed; in "Mover objetos" drag moves furniture.
{
  const c3 = $('house3d'), pts = new Map();
  let g = null; // { type: 'tap' | 'pan' | 'drag' | 'pinch', ... }
  const frac3 = ev => { const r = c3.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height]; };
  const sync3 = () => {
    $('z3-level').textContent = `${Math.round(iso.view.z * 100)}%`;
    c3.style.touchAction = iso.view.z > 1 || editMode ? 'none' : 'pan-y';
    render();
  };
  c3.addEventListener('pointerdown', ev => {
    pts.set(ev.pointerId, ev);
    c3.setPointerCapture(ev.pointerId);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      g = { type: 'pinch', dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
      return;
    }
    const o = editMode ? iso.pick(ev, true, plantsOf) : null;
    if (o) {
      const [fx, fy] = iso.floorAt(ev);
      g = { type: 'drag', o, dx: fx - o.x, dy: fy - o.y, moved: false };
      select(o); refresh();
    } else g = { type: 'tap', sx: ev.clientX, sy: ev.clientY, last: frac3(ev) };
  });
  c3.addEventListener('pointermove', ev => {
    if (!g || !pts.has(ev.pointerId)) return;
    pts.set(ev.pointerId, ev);
    if (g.type === 'pinch' && pts.size === 2) {
      const [a, b] = [...pts.values()], dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const [fx, fy] = frac3({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
      iso.zoomAt(fx, fy, dist / g.dist); g.dist = dist; sync3();
    } else if (g.type === 'drag') {
      const [fx, fy] = iso.floorAt(ev);
      g.o.x = Math.round((fx - g.dx) * T) / T; g.o.y = Math.round((fy - g.dy) * T) / T;
      g.moved = true; render();
    } else if (g.type === 'tap' || g.type === 'pan') {
      if (g.type === 'tap' && Math.hypot(ev.clientX - g.sx, ev.clientY - g.sy) < 6) return;
      g.type = 'pan';
      const f = frac3(ev);
      iso.panBy(f[0] - g.last[0], f[1] - g.last[1]); g.last = f; render();
    }
  });
  const end = ev => {
    pts.delete(ev.pointerId);
    if (!g) return;
    if (g.type === 'tap' && ev.type === 'pointerup') { select(iso.pick(ev, false, plantsOf)); refresh(); }
    if (g.type === 'drag' && g.moved) { save(); refresh(); }
    if (g.type !== 'pinch' || pts.size < 2) g = null;
  };
  c3.addEventListener('pointerup', end); c3.addEventListener('pointercancel', end);
  c3.addEventListener('wheel', ev => {
    if (iso.view.z === 1 && ev.deltaY > 0) return; // nothing to zoom out of: let the page scroll
    ev.preventDefault();
    iso.zoomAt(...frac3(ev), Math.exp(-ev.deltaY * (ev.ctrlKey ? .01 : .0015))); sync3();
  }, { passive: false });
  $('z3-in').addEventListener('click', () => { iso.zoomAt(.5, .5, 1.5); sync3(); });
  $('z3-out').addEventListener('click', () => { iso.zoomAt(.5, .5, 1 / 1.5); sync3(); });
  $('z3-reset').addEventListener('click', () => { iso.reset(); sync3(); });
}

// ---------- side panel ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const chip = p => { const n = remaining(p); return `<span class="chip ${n < 0 ? 'late' : n === 0 ? 'due' : 'ok'}">${statusText(p)}</span>`; };
const typeOptions = (flag, current) => Object.entries(SPRITES).filter(([, s]) => s[flag])
  .map(([key, s]) => `<option value="${key}" ${key === current ? 'selected' : ''}>${s.label}</option>`).join('');

function renderList() {
  const list = entries();
  const thirsty = list.filter(x => remaining(x.p) <= 0).length;
  $('summary').textContent = !list.length ? 'Ainda não há plantas.'
    : thirsty ? `${thirsty} ${thirsty === 1 ? 'planta precisa' : 'plantas precisam'} de água`
    : 'Todas as plantas estão regadas';
  $('summary').classList.toggle('alert', thirsty > 0);
  $('plants').innerHTML = list.map(({ o, p, key }) => `<li>
    <button type="button" data-obj="${esc(o.id)}" data-key="${esc(key)}" class="${key === sel.plant ? 'sel' : ''}">
      <span class="name">${esc(p.name)}</span>
      <span class="room">${esc(roomOf(o))}${isGroup(o) ? ` · ${esc(o.name)}` : ''}</span>
      ${chip(p)}
    </button></li>`).join('');
}

function renderDetail() {
  const o = objects.find(x => x.id === sel.obj);
  const p = o && sel.plant ? plantsOf(o).find(q => keyOf(o, q) === sel.plant) : null;
  if (!o || (!p && !isGroup(o))) {
    $('detail').innerHTML = '<p class="muted">Escolhe uma planta ou um grupo na casa, ou uma planta na lista.</p>';
    return;
  }
  if (p) {
    $('detail').innerHTML = `
      ${isGroup(o) ? `<button type="button" data-act="back">← ${esc(o.name)}</button>` : ''}
      <h3>${esc(p.name)}</h3>
      <button type="button" class="primary" data-act="water">Reguei hoje</button>
      <label>Nome <input data-f="name" value="${esc(p.name)}"></label>
      <label>Espécie <input data-f="species" value="${esc(p.species)}"></label>
      ${isGroup(o) ? '' : `<label>Desenho <select data-f="type">${typeOptions('plant', o.type)}</select></label>`}
      <label>Regar a cada (dias) <input data-f="intervalDays" type="number" min="1" max="365" value="${p.intervalDays}"></label>
      <label>Última rega <input data-f="lastWatered" type="date" max="${today()}" value="${p.lastWatered}"></label>
      <p class="muted">Regas anteriores: ${p.history.length ? p.history.slice(0, 6).map(prettyDate).join(' · ') : 'nenhuma'}</p>
      <button type="button" class="danger" data-act="delete">Remover planta</button>`;
    return;
  }
  const n = thirstyIn(o);
  $('detail').innerHTML = `
    <h3>${esc(o.name)}</h3>
    <p class="muted">${esc(roomOf(o))} · ${o.plants.length} ${o.plants.length === 1 ? 'planta' : 'plantas'}</p>
    ${n ? `<button type="button" class="primary" data-act="water-thirsty">Reguei as ${n} com sede</button>` : ''}
    ${o.plants.length ? '<button type="button" data-act="water-all">Reguei todas</button>' : ''}
    <ul class="members">${[...o.plants].sort((a, b) => remaining(a) - remaining(b)).map(q => `<li>
      <button type="button" data-key="${esc(keyOf(o, q))}"><span class="name">${esc(q.name)}</span>${chip(q)}</button></li>`).join('')}</ul>
    <button type="button" data-act="add-member">+ Planta neste grupo</button>
    <label>Nome do grupo <input data-f="groupName" value="${esc(o.name)}"></label>
    <label>Desenho <select data-f="type">${typeOptions('group', o.type)}</select></label>
    <button type="button" class="danger" data-act="delete-group">Remover grupo</button>`;
}

function refresh() { render(); renderList(); renderDetail(); }

$('plants').addEventListener('click', e => {
  const b = e.target.closest('button[data-key]');
  if (!b) return;
  sel = { obj: b.dataset.obj, plant: b.dataset.key };
  refresh();
});

$('detail').addEventListener('change', e => {
  const f = e.target.dataset.f, o = objects.find(x => x.id === sel.obj);
  if (!f || !o) return;
  const v = e.target.value, p = sel.plant ? plantsOf(o).find(q => keyOf(o, q) === sel.plant) : null;
  if (f === 'type') o.type = v;
  else if (f === 'groupName') o.name = v.trim() || o.name;
  else if (!p) return;
  else if (f === 'intervalDays') p.intervalDays = Math.max(1, Math.round(Number(v)) || 1);
  else if (f === 'lastWatered') { if (v && v <= today()) p.lastWatered = v; }
  else p[f] = v.trim() || p[f];
  save(); refresh();
});

$('detail').addEventListener('click', e => {
  const b = e.target.closest('button');
  const o = objects.find(x => x.id === sel.obj);
  if (!b || !o) return;
  if (b.dataset.key) { sel = { obj: o.id, plant: b.dataset.key }; refresh(); return; }
  const act = b.dataset.act, p = sel.plant ? plantsOf(o).find(q => keyOf(o, q) === sel.plant) : null;
  if (act === 'back') sel = { obj: o.id, plant: null };
  else if (act === 'water' && p) water(p);
  else if (act === 'water-all') o.plants.forEach(water);
  else if (act === 'water-thirsty') o.plants.filter(q => remaining(q) <= 0).forEach(water);
  else if (act === 'add-member') { openDialog({ kind: 'member', group: o.id }); return; }
  else if (act === 'delete' && p) {
    if (!confirm(`Remover "${p.name}"?`)) return;
    if (isGroup(o)) { o.plants = o.plants.filter(q => q !== p); sel = { obj: o.id, plant: null }; }
    else { objects = objects.filter(x => x !== o); sel = { obj: null, plant: null }; }
  } else if (act === 'delete-group') {
    if (!confirm(`Remover o grupo "${o.name}" e as ${o.plants.length} plantas que lá estão?`)) return;
    objects = objects.filter(x => x !== o); sel = { obj: null, plant: null };
  } else return;
  save(); refresh();
});

// ---------- header actions ----------
function setEdit(on) {
  editMode = on;
  if (on && !smartLinks.hidden) showEquipment(false);
  $('edit').setAttribute('aria-pressed', String(on));
  $('edit').textContent = on ? 'Concluir' : 'Mover objetos';
  canvas.classList.toggle('editing', on);
  $('hint').textContent = on
    ? 'Arrasta móveis e plantas para os mudar de sítio.'
    : 'Toca numa planta ou num grupo para ver e registar regas. Roda do rato ou dois dedos para aproximar.';
  clampView();
}
$('edit').addEventListener('click', () => setEdit(!editMode));

const dlg = $('dlg');
let dlgMode = { kind: 'single' };
function openDialog(mode) {
  dlgMode = mode;
  const g = mode.kind === 'group', m = mode.kind === 'member';
  $('dlg-title').textContent = g ? 'Novo grupo de plantas' : m ? 'Nova planta no grupo' : 'Nova planta';
  dlg.querySelector('form').reset();
  $('new-type').innerHTML = typeOptions(g ? 'group' : 'plant');
  $('l-species').hidden = g; $('l-interval').hidden = g; $('l-type').hidden = m;
  dlg.showModal();
}
$('add').addEventListener('click', () => openDialog({ kind: 'single' }));
$('add-group').addEventListener('click', () => openDialog({ kind: 'group' }));
$('cancel').addEventListener('click', () => dlg.close());
dlg.querySelector('form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('new-name').value.trim();
  if (!name) return;
  const id = `n${Date.now()}`;
  if (dlgMode.kind === 'member') {
    const g = objects.find(x => x.id === dlgMode.group);
    if (!g) return;
    g.plants.push({ id, ...newPlant(name, $('new-species').value.trim(), $('new-interval').value) });
    sel = { obj: g.id, plant: id };
  } else {
    // drop it in the middle of what is on screen
    const s = SPRITES[$('new-type').value];
    const o = {
      id, type: $('new-type').value,
      x: Math.round((view.ox + W / view.z / 2 - s.w / 2) / T * 2) / 2,
      y: Math.round((view.oy + H / view.z / 2 - s.h / 2) / T * 2) / 2,
    };
    if (dlgMode.kind === 'group') { o.name = name; o.plants = []; }
    else o.plant = newPlant(name, $('new-species').value.trim(), $('new-interval').value);
    objects.push(o);
    select(o);
    setEdit(true);
  }
  dlg.close();
  save(); refresh();
});

// ---------- weather + time of day ----------
function showWeather() {
  $('weather').textContent = weather.ok ? `${weather.place} · ${weather.temp}° · ${weather.label}` : weather.label;
}
async function updateWeather() { await refreshWeather(); showWeather(); render(); }
for (const [id, key] of [['ov-time', 'time'], ['ov-sky', 'sky']]) {
  $(id).addEventListener('change', e => { override[key] = e.target.value; render(); });
}

// ---------- cloud sync ----------
// The server copy wins on load and whenever it changes (e.g. Siri registered a watering);
// local edits are pushed a moment after they happen. Without a house code the page stays local-only.
const cloud = { code: getCode(), at: 0, dirty: false, timer: 0, busy: false };

function showCloud(text, state = '') {
  const b = $('sync');
  b.textContent = text; b.dataset.state = state;
}
function queuePush() {
  if (!cloud.code) return;
  cloud.dirty = true;
  clearTimeout(cloud.timer);
  cloud.timer = setTimeout(pushNow, 800);
}
async function pushNow() {
  if (!cloud.code || cloud.busy) return;
  cloud.busy = true; cloud.dirty = false;
  try {
    // `room` is stored so that Siri can water "a sala" without knowing the map
    const at = await push(cloud.code, [...objects.map(o => ({ ...o, room: roomOf(o) })), { id: '_meta', type: '_meta', layout: LAYOUT }]);
    if (at) { cloud.at = at; showCloud('Nuvem: ligada', 'ok'); } else showCloud('Nuvem: código inválido', 'err');
  } catch { cloud.dirty = true; showCloud('Nuvem: sem ligação', 'err'); }
  cloud.busy = false;
  if (cloud.dirty) queuePush();
}
async function pullNow() {
  if (!cloud.code || cloud.busy || cloud.dirty || editMode || gesture) return;
  cloud.busy = true;
  try {
    const remote = await pull(cloud.code);
    if (!remote) showCloud('Nuvem: código inválido', 'err');
    else if (!remote.objects.length) { cloud.busy = false; return pushNow(); } // first device: upload this house
    else {
      if (remote.at !== cloud.at && !cloud.dirty) {
        const theirs = remote.objects.filter(o => SPRITES[o.type]);
        const stale = (remote.objects.find(o => o.id === '_meta')?.layout || 0) < LAYOUT;
        // The cloud copy was saved with an older house layout: keep its plants, take the furniture from this version.
        if (stale) {
          const furniture = defaultObjects().filter(o => !o.plant && !isGroup(o));
          const taken = new Set(furniture.map(o => o.id));
          objects = [...furniture, ...theirs.filter(o => o.plant || isGroup(o)).map(o => (taken.has(o.id) ? { ...o, id: `c${o.id}` } : o))];
        } else objects = theirs.map(restoreObject);
        if (!objects.some(o => o.id === sel.obj)) sel = { obj: null, plant: null };
        cloud.at = remote.at; saveLocal(); refresh();
        if (stale) queuePush();
      }
      showCloud('Nuvem: ligada', 'ok');
    }
  } catch { showCloud('Nuvem: sem ligação', 'err'); }
  cloud.busy = false;
}
$('sync').addEventListener('click', () => {
  const code = prompt(cloud.code
    ? 'Esta página está ligada à nuvem. Para desligar, apaga o código e confirma.'
    : 'Código da casa (está no ficheiro .house-code do projeto):', cloud.code);
  if (code === null) return;
  cloud.code = code.trim(); cloud.at = 0; setCode(cloud.code);
  if (cloud.code) { showCloud('Nuvem: a ligar…'); pullNow(); } else showCloud('Nuvem: desligada');
});
if (takeCodeFromUrl()) cloud.code = getCode();
showCloud(cloud.code ? 'Nuvem: a ligar…' : 'Nuvem: desligada');
pullNow();
setInterval(pullNow, 30 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) pullNow(); });

// ---------- go ----------
window.addEventListener('resize', fit);
let last = 0;
function loop(t) {
  if (t - last > 30 && !(gesture && gesture.type !== 'tap')) { last = t; updateCat(t); render(t); }
  requestAnimationFrame(loop);
}
setEdit(false); fit(); refresh(); showWeather();
updateWeather();
setInterval(updateWeather, 15 * 60 * 1000);
requestAnimationFrame(loop);
