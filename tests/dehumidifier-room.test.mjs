import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultObjects, restoreObject, ROOMS } from '../js/house.js';
import { equipment } from '../js/equipment.js';
import { SPRITES, T } from '../js/sprites.js';

test('one dehumidifier fits entirely in the lower bathroom', () => {
  const devices = defaultObjects().filter(o => o.type === 'dehumidifier');
  assert.equal(devices.length, 1);
  const { x, y, type } = devices[0];
  const { w, h } = SPRITES[type];
  const room = ROOMS.find(r => x >= r.x && x + w/T <= r.x + r.w && y >= r.y && y + h/T <= r.y + r.h);
  assert.equal(room?.name, 'Casa de banho');
  assert.equal(equipment.find(e => e.key === type).room, room.name);
});

test('local and synced layouts move only the original dehumidifier', () => {
  const saved = { id: 'o63', type: 'dehumidifier', x: 24.8, y: 2.6, room: 'Closet' };
  const expected = defaultObjects().find(o => o.type === saved.type);
  const moved = restoreObject(saved);
  assert.deepEqual(moved, { ...expected, room: 'Casa de banho' });
  assert.equal(restoreObject(moved), moved);
  const custom = { ...saved, x: 21 };
  const plant = { type: 'pothos', x: saved.x, y: saved.y, plant: { history: ['2026-01-03'] } };
  assert.equal(restoreObject(custom), custom);
  assert.equal(restoreObject(plant), plant);
});
