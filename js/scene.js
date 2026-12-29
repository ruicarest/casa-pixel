// One renderer for the standalone plant tracker and the private Home Assistant panel.
// Device readings never need to be written to the public app's storage.
import { T, S, SPRITES, spriteCanvas, drawMap, drawBubble, drawSelection } from './sprites.js?v=17';
import { MAP } from './house.js?v=17';
import { createIso } from './iso.js?v=17';

const W = MAP[0].length * T, H = MAP.length * T;
const isGroup = o => Array.isArray(o.plants);

export function createScene(canvas, canvas3d, {
  view, getObjects, getEnv, getSelection, plantsOf, thirstyIn, roomOf, isEditing = () => false,
}) {
  const ctx = canvas.getContext('2d');
  const bg = document.createElement('canvas');
  bg.width = W * S; bg.height = H * S;
  const bgc = bg.getContext('2d');
  bgc.scale(S, S);
  const outdoor = drawMap(bgc, MAP); // tiles open to the sky (balcony + outside)
  const iso = createIso(canvas3d, bg); // the experimental 2.5D view of the same data

  // ---------- drawing ----------
  // ---------- the cat ----------
  // She sleeps on her bed (the `cat` object's saved position), then wanders: walks to a random reachable floor
  // tile, sits for a while, and after a few stops goes back to bed. None of this is saved or synced.
  const FLOOR = 'pSgvtwk';
  const cat = { mode: 'sleep', x: 0, y: 0, path: [], until: 8000, dir: 1, stops: 0, last: 0 }; // x / y: her feet, in tiles
  const awake = o => o.type === 'cat' && cat.mode !== 'sleep';
  const rnd = (a, b) => a + Math.random() * (b - a);

  function freeTiles() { // floor tiles not under a piece of furniture
    const free = MAP.map(row => [...row].map(ch => FLOOR.includes(ch)));
    for (const o of getObjects()) {
      const s = SPRITES[o.type];
      if (s.flat || s.wall || s.top || o.type === 'cat') continue;
      // only its base blocks the way: one tile, or the real depth when the sprite says how much of it is front
      const bottom = o.y + s.h / T, top = Math.max(o.y, bottom - (s.front ? (s.h - s.front) / T : 1));
      for (let y = Math.floor(top + .3); y <= Math.floor(bottom - .2); y++) {
        for (let x = Math.floor(o.x + .2); x <= Math.floor(o.x + s.w / T - .2); x++) if (free[y]?.[x]) free[y][x] = false;
      }
    }
    return free;
  }
  // Breadth-first search from (sx, sy); returns the tiles it can reach, each with the tile it was reached from.
  function reach(free, sx, sy) {
    const from = new Map([[`${sx},${sy}`, null]]), queue = [[sx, sy]];
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i];
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (free[ny]?.[nx] && !from.has(`${nx},${ny}`)) { from.set(`${nx},${ny}`, [x, y]); queue.push([nx, ny]); }
      }
    }
    return { from, tiles: queue };
  }
  const feet = ([x, y]) => [x + .5, y + .75];
  function planWalk(home) {
    const bed = getObjects().find(o => o.type === 'cat');
    if (!bed) return false;
    const free = freeTiles();
    const bx = bed.x + .4, by = bed.y + .6;
    // where she is now: her own tile, or the free tile nearest to the bed when she is just getting up
    let sx = Math.floor(cat.x), sy = Math.floor(cat.y);
    let doorstep = null, best = 1e9;
    for (let y = 0; y < free.length; y++) for (let x = 0; x < free[y].length; x++) {
      const d = Math.hypot(x + .5 - bx, y + .5 - by);
      if (free[y][x] && d < best) { best = d; doorstep = [x, y]; }
    }
    if (!doorstep) return false;
    if (cat.mode === 'sleep' || !free[sy]?.[sx]) { [sx, sy] = doorstep; if (cat.mode === 'sleep') { cat.x = bx; cat.y = by; } }
    const { from, tiles } = reach(free, sx, sy);
    const goal = home ? doorstep : tiles[Math.floor(Math.random() * tiles.length)];
    if (!from.has(`${goal[0]},${goal[1]}`)) return false;
    const path = [];
    for (let p = goal; p; p = from.get(`${p[0]},${p[1]}`)) path.unshift(feet(p));
    if (home) path.push([bx, by]);
    cat.path = path; cat.mode = home ? 'home' : 'walk';
    return true;
  }
  function updateCat(t) {
    const dt = Math.min(100, t - cat.last) / 1000; cat.last = t;
    if (isEditing()) return;
    if (cat.mode === 'sleep' || cat.mode === 'sit') {
      if (t < cat.until) return;
      const home = cat.mode === 'sit' && cat.stops >= 3;
      if (!planWalk(home)) cat.until = t + 5000;
      return;
    }
    let step = 1.7 * dt; // tiles per second
    while (step > 0 && cat.path.length) {
      const [tx, ty] = cat.path[0], d = Math.hypot(tx - cat.x, ty - cat.y);
      if (Math.abs(tx - cat.x) > .01) cat.dir = tx > cat.x ? 1 : -1;
      if (d > .01) cat.face = (tx - cat.x) - (ty - cat.y) >= 0 ? 1 : -1; // which way she faces in the 2.5D view
      if (d <= step) { cat.x = tx; cat.y = ty; cat.path.shift(); step -= d; }
      else { cat.x += (tx - cat.x) / d * step; cat.y += (ty - cat.y) / d * step; step = 0; }
    }
    if (cat.path.length) return;
    if (cat.mode === 'home') { cat.mode = 'sleep'; cat.stops = 0; cat.until = t + rnd(30000, 70000); }
    else { cat.mode = 'sit'; cat.stops++; cat.until = t + rnd(4000, 12000); }
  }

  // ---------- drawing ----------
  const layer = o => (SPRITES[o.type].flat ? 0 : (o.type === 'cat' && !awake(o)) || SPRITES[o.type].top ? 2 : 1); // `top`: sits on other furniture
  const base = o => (awake(o) ? cat.y * T : o.y * T + SPRITES[o.type].h);
  const drawOrder = () => [...getObjects()].sort((a, b) => layer(a) - layer(b) || base(a) - base(b));

  const hash = n => (n * 73 + 17) % 97;
  const idPhase = id => [...id].reduce((a, ch) => a + ch.charCodeAt(0), 0);

  function render(t = performance.now(), mode = 'both') {
    const e = getEnv(), sel = getSelection(), objects = getObjects();
    const k = canvas.width / W;
    const bob = Math.floor(t / 600) % 2;
    if (mode !== '2d') iso.render({ t, env: e, objects, sel, cat, thirstyIn, plantsOf, bob });
    if (mode === 'iso') return;
    const dark = 1 - e.day;
    const sun = e.day * (1 - 0.75 * e.cloud);
    const wet = e.kind === 'rain' || e.kind === 'storm';
    const fireLit = e.temp != null ? (e.temp < 16 || e.day < 0.3) : e.day < 0.3;
    const lampsOn = e.day < 0.6;
    const order = drawOrder();
    const pos = o => [o.x * T, o.y * T];

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#15111b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const sc = k * view.z;
    ctx.setTransform(sc, 0, 0, sc, -Math.round(view.ox * sc), -Math.round(view.oy * sc));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bg, 0, 0, W, H);

    // light falling in from the windows: sun by day, a little moonlight on clear nights
    for (const o of order) {
      const s = SPRITES[o.type];
      if (!s.light) continue;
      const [x, y] = pos(o);
      const moon = e.kind === 'clear' ? 0.05 * dark : 0;
      const a = 0.16 * sun + moon;
      if (a < 0.01) continue;
      const rects = s.light === 'left'
        ? [[x - 52, y + 2, 52, s.h - 4], [x - 30, y + 6, 30, s.h - 12]]
        : [[x + 1, y + s.h, s.w - 2, 34], [x + 4, y + s.h, s.w - 8, 22]];
      ctx.fillStyle = `rgba(${sun > moon ? '255,238,190' : '170,190,255'},${a * 0.6})`;
      for (const rc of rects) ctx.fillRect(...rc);
    }

    // furniture, plants, cat
    for (const o of order) {
      if (awake(o)) { // the cat, out of bed
        const type = cat.mode === 'sit' ? 'cat_sit' : 'cat_walk', cs = SPRITES[type];
        const cv = spriteCanvas(type, false, Math.floor(t / (cat.mode === 'sit' ? 900 : 140)) % 2);
        const cx = Math.round(cat.x * T * 2) / 2, cy = Math.round(cat.y * T * 2) / 2;
        ctx.fillStyle = 'rgba(20,10,30,.28)';
        ctx.fillRect(cx - cs.w / 2 + 1, cy - 1.5, cs.w - 2, 2.5);
        ctx.save(); ctx.translate(cx, cy - cs.h); ctx.scale(cat.dir, 1);
        ctx.drawImage(cv, -cs.w / 2, 0, cs.w, cs.h);
        ctx.restore();
        continue;
      }
      const s = SPRITES[o.type], [x, y] = pos(o);
      const count = plantsOf(o).length;
      const dry = count > 0 && thirstyIn(o) * 2 >= count;
      if (!s.flat && !s.wall && o.type !== 'cat') { // contact shadow
        ctx.fillStyle = 'rgba(20,10,30,.30)';
        ctx.fillRect(x + 1, y + s.h - 2, s.w - 2, 3.5);
      }
      let frame = 0;
      if (o.type === 'fireplace') frame = fireLit ? Math.floor(t / 300) % 2 : 2;
      else if (s.frames) frame = Math.floor(t / 1300) % s.frames;
      const cv = spriteCanvas(o.type, dry, frame);

      if ((s.plant || s.group) && !s.still) { // leaves sway by half a pixel, the pot stays put
        const windy = roomOf(o) === 'Varanda' && e.wind > 15;
        const sw = Math.sin(t / (windy ? 260 : 1100) + idPhase(o.id));
        const dx = Math.round(sw * (windy ? 2 : 1.4)) / 2, top = s.h - 8;
        ctx.drawImage(cv, 0, 0, s.w * S, top * S, x + dx, y, s.w, top);
        ctx.drawImage(cv, 0, top * S, s.w * S, 8 * S, x, y + top, s.w, 8);
      } else {
        ctx.drawImage(cv, x, y, s.w, s.h);
      }

      if (s.glass) { // what you see through the window
        const [gx, gy, gw, gh] = s.glass;
        const tint = (c, a) => { if (a > 0.01) { ctx.fillStyle = `rgba(${c},${a})`; ctx.fillRect(x + gx, y + gy, gw, gh); } };
        tint('165,170,180', 0.55 * e.cloud * e.day);
        tint('245,150,80', 0.5 * e.golden);
        tint('14,18,58', 0.88 * dark);
        if (wet) {
          ctx.fillStyle = 'rgba(225,238,255,.85)';
          for (let i = 0; i < 4; i++) {
            ctx.fillRect(x + gx + (i * 1.5 + .5) % gw, y + gy + ((t / 45 + i * 11) % (gh - 2)), .5, 2);
          }
        }
      }
    }

    // weather on the balcony and outside
    if (wet || e.kind === 'snow' || e.kind === 'fog') {
      for (const [tx, ty] of outdoor) {
        const x = tx * T, y = ty * T;
        if (e.kind === 'fog') { ctx.fillStyle = 'rgba(205,210,220,.13)'; ctx.fillRect(x, y, T, T); continue; }
        const n = e.intensity > 0.7 ? 4 : 3;
        for (let i = 0; i < n; i++) {
          const h = hash(tx * 7 + ty * 13 + i * 31);
          if (wet) {
            // keep the step per frame well under the 16px wrap, or the eye reads it as rising
            ctx.fillStyle = 'rgba(170,200,255,.6)';
            ctx.fillRect(x + h % 16, y + ((h * 5 + t * 0.07 * (1 + i * 0.2)) % 16), .5, 3);
          } else {
            ctx.fillStyle = 'rgba(255,255,255,.85)';
            ctx.fillRect(x + (h + Math.sin(t / 700 + h) * 2) % 16, y + ((h * 5 + t * 0.02) % 16), 1, 1);
          }
        }
      }
    }

    // time of day and overcast, over the whole scene
    const wash = (c, a) => { if (a > 0.005) { ctx.fillStyle = `rgba(${c},${a})`; ctx.fillRect(0, 0, W, H); } };
    wash('40,45,60', 0.14 * e.cloud * e.day);
    wash('255,140,60', 0.10 * e.golden);
    wash('10,14,52', 0.52 * dark);

    // warm light from lamps (only when it is getting dark) and the fireplace (when lit)
    ctx.globalCompositeOperation = 'lighter';
    for (const o of order) {
      const s = SPRITES[o.type];
      if (!s.glow) continue;
      const fire = s.glow === 'fire';
      if (fire ? !fireLit : !(o.powered ?? lampsOn)) continue;
      const [x, y] = pos(o), flick = fire ? Math.floor(t / 300) % 2 : 0;
      const kk = fire ? 0.7 + 0.3 * dark : 0.45 + 0.55 * dark;
      const cx = x + s.w / 2, cy = y + (fire ? s.h + 2 : 5);
      for (const [rad, a] of [[34, 0.05], [22, 0.07], [12, 0.10]]) {
        ctx.fillStyle = `rgba(${fire ? '255,140,60' : '255,205,125'},${a * kk})`;
        ctx.beginPath(); ctx.arc(cx, cy, rad + flick * 2, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';

    // lightning
    if (e.kind === 'storm' && hash(Math.floor(t / 1000)) % 9 === 0 && t % 1000 < 130) wash('255,255,255', 0.22);

    // interface markers stay readable whatever the light
    for (const o of order) {
      const s = SPRITES[o.type], [x, y] = pos(o), n = thirstyIn(o);
      if (n) {
        const bx = x + Math.round(s.w / 2) - 5, by = y - 13 - bob;
        drawBubble(ctx, bx, by);
        if (isGroup(o)) { // how many in the group are thirsty
          ctx.fillStyle = '#2a2030'; ctx.fillRect(bx + 7, by - 3, 7, 7);
          ctx.fillStyle = '#e0665e'; ctx.fillRect(bx + 7.5, by - 2.5, 6, 6);
          ctx.fillStyle = '#fff'; ctx.font = 'bold 5px ui-monospace, Menlo, monospace';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(n), bx + 10.5, by + 0.8);
        }
      }
      if (o.id === sel.obj) drawSelection(ctx, x, y, s.w, s.h);
    }
  }

  return { render, iso, drawOrder, updateCat, cat };
}
