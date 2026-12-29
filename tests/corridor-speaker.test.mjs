import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, ROOMS, defaultObjects, restoreObject } from '../js/house.js';
import { equipment, markerPoint } from '../js/equipment.js';
import { resolveDevice } from '../js/ha-state.js';
import { SPRITES, T } from '../js/sprites.js';

test('doors still open off the narrow corridor and the tub fits under its end', () => {
  assert.ok(MAP.every(row => row.length === MAP[0].length));
  const hall = ROOMS.find(r => r.name === 'Corredor');
  assert.equal(hall.w, 2);
  for (let y = 7; y <= 15; y++) assert.equal(MAP[y][18], 'p');
  for (const y of [11, 15]) assert.equal(MAP[y][17], 'g');
  for (const y of [7, 12, 15]) assert.equal(MAP[y][19], 'p');
  assert.equal(MAP[16][18], ' ');
  const objects = defaultObjects();
  const bath = objects.find(o => o.type === 'bathtub_v');
  const ward = objects.find(o => o.type === 'wardrobe_side');
  const mat = objects.find(o => o.type === 'rug_navy');
  const { w, h } = SPRITES[bath.type];
  assert.ok(h > w && bath.y >= hall.y + hall.h && bath.y + h/T <= 19.25);
  assert.ok(bath.x >= hall.x && bath.x + w/T <= hall.x + hall.w);
  assert.ok(ward.x > bath.x + w/T && mat.x + SPRITES[mat.type].w/T < bath.x);
});

test('saved defaults migrate in place without moving user edits or changing watering history', () => {
  const defaults = defaultObjects();
  for (const [type,x,y,target] of [['shower_glass_v',18.6,17.2,'bathtub_v'],['rug_navy',16.9,17.6,'rug_navy'],['wardrobe_side',20,16,'wardrobe_side']]) {
    const current = defaults.find(o => o.type === target);
    const old = { id:current.id, type, x, y };
    assert.deepEqual(restoreObject(old),current);
    assert.equal(restoreObject(current),current);
    const edited = { ...old, x:x-1 };
    assert.equal(restoreObject(edited),edited);
  }
  for (const o of defaults.filter(o => o.plant || o.plants)) assert.equal(restoreObject(o),o);
});

test('speaker follows the bottom shelf in both views and never guesses a different player', () => {
  const item = equipment.find(e => e.key === 'speaker');
  assert.equal(item.anchor,'niche_shelves');
  assert.deepEqual(markerPoint(item,[20,10,20,36]),[25.5,39.5]);
  assert.deepEqual(markerPoint(item,[20,10,20,46]),[25.5,42.25]);
  const speaker = {entity_id:'media_player.audio',state:'off',attributes:{friendly_name:'Marshall Acton II'}};
  const screen = {entity_id:'media_player.tv',state:'on',attributes:{}};
  assert.equal(resolveDevice(item,[speaker,screen]).entity,speaker);
  assert.equal(resolveDevice(item,[screen]).entity,undefined);
  assert.equal(resolveDevice(item,[speaker,{...speaker,entity_id:'media_player.other'}]).entity,undefined);
});
