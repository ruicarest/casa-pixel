// Pure projection of HA state. The public plant tracker does not import this module.
export const online = entity => !!entity && !['unavailable', 'unknown'].includes(entity.state);

const match = {
  fridge: /shopping.list|lista.de.compras/i,
  vacuum: /roborock|q10/i,
  heater: /aquecedor|(?:^|[\s._-])(?:space[\s._-]?)?heater(?:$|[\s._-])/i,
  office: /ikea|tr.dfri|quarto.do.meio|escrit.rio/i,
  dehumidifier: /dehumidifier|desumidificador|comfee/i,
  speaker: /marshall|acton[ ._]+ii/i,
  ac: /jocel|ar.condicionado/i,
  k_oven: /oven|forno/i,
};

// A TV may expose independent Cast and Android TV players. Only pair a remote
// through its device registry entry, never by similar names or room.
export function playerInfo(player, states, registry = {}, devices = {}) {
  const entry = registry[player?.entity_id];
  const device = entry?.device_id && devices[entry.device_id];
  const name = player?.attributes?.friendly_name || player?.entity_id || '';
  const kind = { cast: 'Cast', androidtv_remote: 'Comando' }[entry?.platform];
  const title = [device?.model || name, kind].filter(Boolean).join(' · ');
  const remotes = entry?.platform === 'androidtv_remote' && entry.device_id ? Object.values(states).filter(e =>
    e.entity_id.startsWith('remote.') &&
    registry[e.entity_id]?.platform === 'androidtv_remote' &&
    registry[e.entity_id]?.device_id === entry.device_id) : [];
  return { name, title, remote: remotes.length === 1 ? remotes[0] : undefined };
}

export function resolveDevice(item, states, preference, registry = {}) {
  const options = Object.values(states).filter(e => {
    if (!item.domains.includes(e.entity_id.split('.')[0])) return false;
    // Keep heating-only thermostats separate from AC, even in the manual picker.
    const modes = e.attributes.hvac_modes;
    if (Array.isArray(modes) && modes.length) {
      if (item.key === 'ac' && !modes.includes('cool')) return false;
      if (item.key === 'heater' && !modes.includes('heat')) return false;
    }
    return true;
  });
  if (item.key === 'tv_south') {
    const remotes = options.filter(e => registry[e.entity_id]?.platform === 'androidtv_remote');
    const entity = preference ? options.find(e => e.entity_id === preference)
      : remotes.length === 1 ? remotes[0] : options.length === 1 ? options[0] : undefined;
    return { entity, options, linked: !!preference || options.length > 0 };
  }
  const describe = e => e.entity_id + ' ' + (e.attributes.friendly_name || '');
  const matching = options.filter(e => match[item.key].test(describe(e)));
  const target = item.key === 'k_oven'
    ? matching.filter(e => /operation.state|estado.de.funcionamento|estado.da.opera[çc][aã]o/i.test(describe(e)))
    : matching;
  // Never substitute another appliance if the assigned one drops off the network.
  const entity = preference ? options.find(e => e.entity_id === preference)
    : target.length === 1 ? target[0] : undefined;
  return { entity, options, linked: !!entity || !!preference };
}

// Only use sensor siblings of the selected oven. Never mix readings from different appliances.
export function ovenSensors(operation, states, registry = {}) {
  if (!online(operation)) return {};
  const id = operation.entity_id;
  const prefix = id.match(/^(sensor\..+_)(?:operation_state|estado_da_operacao|estado_de_funcionamento)$/)?.[1];
  if (!prefix) return {};
  const device = registry[id]?.device_id;
  function sibling(...names) {
    const matches = names.map(name => states[prefix + name]).filter(sensor =>
      online(sensor) && (!device || registry[sensor.entity_id]?.device_id === device));
    return matches.length === 1 ? matches[0] : undefined;
  }
  return {
    door: sibling('porta', 'door', 'door_state'),
    cavity: sibling('temperatura_atual_da_cavidade_do_forno', 'oven_current_cavity_temperature', 'current_cavity_temperature'),
    progress: sibling('progresso_do_programa', 'program_progress'),
  };
}

export function environment(sun, weather) {
  const a = weather?.attributes || {};
  const code = weather?.state;
  const kind = ({
    rainy: 'rain', pouring: 'rain', lightning: 'storm', 'lightning-rainy': 'storm',
    snowy: 'snow', 'snowy-rainy': 'snow', fog: 'fog', cloudy: 'cloudy',
  })[code] || 'clear';
  const angle = sun?.attributes.elevation;
  const clamp = n => Math.min(1, Math.max(0, n));
  return {
    day: Number.isFinite(angle) ? clamp((angle + 6) / 12) : sun?.state === 'below_horizon' ? 0 : 1,
    golden: Number.isFinite(angle) ? clamp(1 - Math.abs(angle - 1) / 8) : 0,
    temp: a.temperature_unit === '°F' ? (a.temperature - 32) / 1.8 : a.temperature ?? null,
    cloud: a.cloud_coverage != null ? clamp(a.cloud_coverage / 100) : kind !== 'clear' ? .85 : code === 'partlycloudy' ? .42 : .08,
    wind: a.wind_speed || 0, intensity: ['pouring', 'lightning-rainy'].includes(code) ? 1 : .55, kind,
  };
}

// Only accept direct Google Keep note links. Never put the value in static files or URLs on Pages.
export function keepLink(value) {
  if (typeof value !== 'string') return '';
  const link = value.trim();
  return /^https:\/\/keep\.google\.com\/(?:u\/\d+\/)?#(?:LIST|NOTE)\/[a-zA-Z0-9_-]+$/.test(link) ? link : '';
}
