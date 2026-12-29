// Map anchors are decorative. No addresses, entity IDs or device readings in the layout.
export const equipment = [
  { key: 'fridge', name: 'Lista de compras', room: 'Cozinha', icon: 'cart', domains: ['todo'] },
  { key: 'k_oven', name: 'Forno', room: 'Cozinha', icon: 'oven', domains: ['sensor', 'binary_sensor'], setup: 'Home Connect' },
  { key: 'tv_south', name: 'Multimédia', room: 'Sala', icon: 'tv', domains: ['media_player'], setup: 'Google Cast' },
  { key: 'speaker', name: 'Coluna', room: 'Sala', icon: 'speaker', domains: ['media_player'], setup: 'Google Cast', anchor: 'niche_shelves' },
  { key: 'vacuum', name: 'Aspirador', room: 'Despensa', icon: 'robot', domains: ['vacuum'], setup: 'Roborock' },
  { key: 'dehumidifier', name: 'Desumidificador', room: 'Casa de banho', icon: 'drop', domains: ['humidifier'], setup: 'Comfee / Midea' },
  { key: 'office', name: 'Luz', room: 'Quarto do meio', icon: 'bulb', domains: ['light'], setup: 'Zigbee (ZHA)' },
  { key: 'heater', name: 'Aquecedor', room: 'Quarto', icon: 'heat', domains: ['climate'], setup: 'Xiaomi Home' },
  { key: 'ac', name: 'Ar condicionado', room: '', icon: 'air', domains: ['climate'], setup: 'Climatização' },
];

const shapes = {
  speaker: 'M6 3h12v18H6z M12 6v1 M16 14a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  tv: 'M2 5h20v13H2z M8 21h8 M12 18v3 M10 9l4 2.5L10 14z',
  cart: 'M2 4h3l3 12h11l3-9H6 M11 20a1 1 0 1 1-2 0 1 1 0 1 1 2 0 M20 20a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  oven: 'M4 3h16v18H4z M4 9h16 M8 13h8 M8 6h.1 M12 6h.1 M16 6h.1',
  robot: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M14 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M9 17h6',
  heat: 'M6 21C0 13 12 12 6 4 M12 20C6 12 18 11 12 3 M18 21C12 13 24 12 18 4',
  bulb: 'M9 17c0-3-4-4-4-8a7 7 0 0 1 14 0c0 4-4 5-4 8z M10 21h4',
  drop: 'M12 2C10 6 5 10 5 14a7 7 0 1 0 14 0c0-4-5-8-7-12z M9 14q0 3 3 3',
  air: 'M2 8h13a3 3 0 1 0-3-3 M3 12h16a2 2 0 1 0-2-2 M4 16h10a3 3 0 1 1-3 3',
};
export function icon(name) {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${shapes[name]}"/></svg>`;
}

export function markerPoint(item, [x, y, w, h]) {
  if (item.key === 'speaker') {
    // The speaker is part of the shelf at (5.5, 29.5). In 2.5D the wall slopes down to the right.
    const u = 5.5 / 20;
    return [x + w*u, y + 29.5 + (h - 36)*u];
  }
  return [x + w/2, y + h/2];
}

export function markerLayer(layer, onPick) {
  const pins = equipment.filter(item => item.key !== 'ac').map(item => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pin';
    button.dataset.key = item.key;
    button.title = item.name + ' · ' + item.room;
    button.setAttribute('aria-label', button.title);
    button.innerHTML = icon(item.icon);
    button.addEventListener('click', () => onPick(item));
    layer.append(button);
    return { button, item, last: '' };
  });
  return function place(objects, projection, bounds, width, height) {
    if (layer.hidden) return;
    for (const pin of pins) {
      const target = pin.item.anchor || (pin.item.key === 'office' ? 'desk_side' : pin.item.key);
      const o = objects.find(o => o.type === target);
      const rect = o && bounds(o);
      const [cx, cy] = rect ? markerPoint(pin.item, rect) : [0, 0];
      const x = (cx - projection.ox) * projection.z / width;
      const y = (cy - projection.oy) * projection.z / height;
      const pos = rect && x >= 0 && x <= 1 && y >= 0 && y <= 1 ? x + ',' + y : '-';
      if (pin.last === pos) continue;
      pin.last = pos;
      pin.button.hidden = pos === '-';
      if (pos !== '-') {
        pin.button.style.left = `clamp(20px, ${x * 100}%, 100% - 20px)`;
        pin.button.style.top = `clamp(20px, ${y * 100}%, 100% - 20px)`;
      }
    }
  };
}
