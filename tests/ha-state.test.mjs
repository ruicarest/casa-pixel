import test from 'node:test';
import assert from 'node:assert/strict';
import { environment, online, resolveDevice, ovenSensors, playerInfo } from '../js/ha-state.js';
import { equipment } from '../js/equipment.js';
import { defaultObjects } from '../js/house.js';

const item = key => equipment.find(d => d.key === key);
const entity = (entity_id, state='off', attributes={}) => ({entity_id, state, attributes});
function match(key, states, pref) {
  return resolveDevice(item(key), states, pref);
}

test('map contains the expected objects without saving device states', () => {
  const objs = defaultObjects();
  for (const {key,anchor} of equipment) {
    if (key !== 'ac') assert.ok(objs.some(o => o.type === (anchor || (key === 'office' ? 'desk_side' : key))), key);
  }
  assert.equal(objs.some(o => 'entity_id' in o || 'powered' in o), false);
});
test('shopping list, robot and humidity match real HA domains', () => {
  const states = [entity('todo.lista_de_compras','0'),entity('vacuum.roborock_q10_s5'),entity('humidifier.desumidificador')];
  for (const [i,key] of ['fridge','vacuum','dehumidifier'].entries()) assert.equal(match(key, states).entity, states[i]);
});
test('media chooser keeps explicit selections and never guesses between two Android TVs', () => {
  const screen = entity('media_player.screen');
  const cast = entity('media_player.cast');
  const box = entity('media_player.box');
  const registry = {
    'media_player.screen': { platform:'androidtv_remote' },
    'media_player.box': { platform:'androidtv_remote' },
    'media_player.cast': { platform:'cast' },
  };
  const pick = (states, pref) => resolveDevice(item('tv_south'), states, pref, registry);
  assert.equal(pick([cast, screen]).entity,screen);
  assert.equal(pick([cast, screen, box]).entity,undefined);
  assert.equal(pick([cast, screen, box], box.entity_id).entity,box);
  assert.equal(pick([screen], box.entity_id).entity,undefined);
  assert.equal(pick([entity('remote.other')]).linked,false);
});
test('a remote must match the specific Android TV player device and be unique', () => {
  const player = entity('media_player.screen','on',{friendly_name:'Screen'});
  const ok = entity('remote.pad','on');
  const other = entity('remote.screen','on');
  const states = [player,ok,other];
  const registry = {
    'media_player.screen': { device_id:'a', platform:'androidtv_remote' },
    'remote.pad': { device_id:'a', platform:'androidtv_remote' },
    'remote.screen': { device_id:'b', platform:'androidtv_remote' },
  };
  const info = () => playerInfo(player,states,registry,{a:{model:'TV'}});
  assert.deepEqual(info(),{name:'Screen',title:'TV · Comando',remote:ok});
  registry['media_player.screen'].platform = 'cast';
  assert.equal(info().remote,undefined);
  registry['media_player.screen'].platform = 'androidtv_remote';
  registry['remote.screen'].device_id = 'a';
  assert.equal(info().remote,undefined);
  assert.equal(playerInfo(player,states).remote,undefined);
});
test('ambiguous matches, missing devices and unrelated switches stay unbound', () => {
  const states = [entity('light.ikea_a'), entity('light.ikea_b'), entity('switch.garage')];
  assert.equal(match('office',states).linked,false);
  assert.equal(match('heater',states).linked,false);
  assert.equal(match('office',states,'light.ikea_b').entity,states[1]);
  assert.equal(match('office',states.slice(0,1),'light.ikea_b').entity,undefined);
  assert.equal(match('office',states,'switch.garage').entity,undefined);
  assert.equal(online(entity('vacuum.rob','unavailable')),false);
});
test('heater binds only to the thermostat, never to its lock, alarm or a different Xiaomi device', () => {
  const thermostat = entity('climate.zhimi_example', 'off', {
    friendly_name: 'Aquecedor  Heater', hvac_modes: ['off', 'heat'],
  });
  const others = [
    entity('switch.zhimi_alarm', 'off', {friendly_name: 'Aquecedor Alarm'}),
    entity('switch.zhimi_lock', 'on', {friendly_name: 'Aquecedor Physical Control Locked'}),
    entity('climate.xiaomi_ac', 'off', {hvac_modes: ['off', 'cool']}),
  ];
  assert.equal(match('heater',others).linked,false);
  const reading = match('heater',[...others,thermostat]);
  assert.equal(reading.entity,thermostat);
  assert.deepEqual(reading.options,[thermostat]);
  assert.equal(match('heater',others,'switch.zhimi_lock').entity,undefined);
  assert.equal(match('ac',[thermostat]).options.length,0);
  assert.equal(match('heater',[thermostat,entity('climate.space_heater')]).linked,false);
});
test('oven is restricted to sensors', () => {
  const states = [entity('sensor.oven_operation_state'),entity('switch.oven'),entity('sensor.oven_temperature')];
  assert.equal(match('k_oven',states).entity,states[0]);
  assert.equal(match('k_oven',states,'switch.oven').entity,undefined);
});
test('Portuguese oven shows only available readings from the selected oven', () => {
  const operation = entity('sensor.forno_a_estado_da_operacao','inactive');
  const door = entity('sensor.forno_a_porta','closed');
  const cavity = entity('sensor.forno_a_temperatura_atual_da_cavidade_do_forno','25');
  const progress = entity('sensor.forno_a_progresso_do_programa','unavailable');
  const states = Object.fromEntries([operation,door,cavity,progress,entity('sensor.forno_b_porta','open'),
    entity('switch.forno_a_potencia')].map(e=>[e.entity_id,e]));
  assert.equal(match('k_oven',states).entity,operation);
  assert.deepEqual(ovenSensors(operation,states),{door,cavity,progress:undefined});
  const registry = {[operation.entity_id]: {device_id:'a'}, [door.entity_id]: {device_id:'b'}};
  assert.equal(ovenSensors(operation,states,registry).door,undefined);
  assert.deepEqual(ovenSensors(door,states),{});
  const other = entity('sensor.forno_b_estado_da_operacao','run');
  states[other.entity_id] = other;
  assert.equal(match('k_oven',states).linked,false);
  assert.equal(ovenSensors(other,states).cavity,undefined);
  assert.equal(ovenSensors(other,states).door.state,'open');
  assert.deepEqual(ovenSensors({...operation,state:'unavailable'},states),{});
});
test('ambient light and rain come from HA with sensible fallbacks', () => {
  const env = environment(entity('sun.sun','below_horizon',{elevation:-35}),entity('weather.home','pouring',{temperature:12}));
  assert.equal(env.kind,'rain'); assert.equal(env.temp,12); assert.equal(env.day,0);
  assert.equal(environment().temp,null);
});

import { keepLink } from '../js/ha-state.js';
test('Keep shortcuts accept only direct HTTPS notes without extra parameters', () => {
  for (const link of ['https://keep.google.com/#LIST/example', 'https://keep.google.com/u/0/#NOTE/demo']) {
    assert.equal(keepLink(link), link);
  }
  for (const link of ['https://keep.google.com.example.org/#LIST/example', 'javascript:example',
      'https://keep.google.com/#LIST/example?tracking=foo', 'https://keep.google.com/', null]) {
    assert.equal(keepLink(link), '');
  }
});
