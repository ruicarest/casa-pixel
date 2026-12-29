// Loaded only from Home Assistant's local www directory. The frontend owns authentication.
import { T, SPRITES } from './js/sprites.js?v=17';
import { MAP, defaultObjects } from './js/house.js?v=17';
import { createScene } from './js/scene.js?v=17';
import { ISO_W, ISO_H } from './js/iso.js?v=17';
import { equipment, icon, markerLayer } from './js/equipment.js?v=17';
import { resolveDevice, environment, online, keepLink, ovenSensors, playerInfo } from './js/ha-state.js';

const W = MAP[0].length * T, H = MAP.length * T;
const view = { ox: 0, oy: 0, z: 1 };
const url = file => new URL(file, import.meta.url).href;
const publicSite = 'https://ruicarest.github.io/casa-pixel/';
const flows = {vacuum: 'roborock', k_oven: 'home_connect', dehumidifier: 'midea', office: 'zha', heater: 'xiaomi_home'};
const temperature = (value, units) => value.toLocaleString('pt-PT') + ' ' + units;
const keepKey = 'casa_pixel_keep';
const label = entity => entity.attributes.friendly_name || entity.entity_id;
const remoteKeys = [
  ['BACK', 'Voltar'], ['DPAD_UP', '↑', 'Cima'], ['HOME', 'Início'],
  ['DPAD_LEFT', '←', 'Esquerda'], ['DPAD_CENTER', 'OK'], ['DPAD_RIGHT', '→', 'Direita'],
  ['VOLUME_DOWN', 'Vol −', 'Diminuir volume'], ['DPAD_DOWN', '↓', 'Baixo'], ['VOLUME_UP', 'Vol +', 'Aumentar volume'],
];

class CasaPixel extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    this.el = id => root.getElementById(id);
    this.objects = defaultObjects();
    this.mode = '2d';
    this.env = environment();
    this.selected = equipment.find(item => item.key === new URLSearchParams(location.search).get('obj')) || equipment[0];

    root.innerHTML = `
      <link rel="stylesheet" href="${url('pins.css')}">
      <link rel="stylesheet" href="${url('ha-panel.css')}">
      <section id="shell" lang="pt-PT">
        <header><a class="back" href="/home/overview" aria-label="Visão geral">←</a>
          <div class="title"><h1>Casa Pixel</h1><span id="live"></span></div>
          <a class="external" href="${publicSite}" target="_blank" rel="noopener noreferrer">Plantas e regas ↗</a>
        </header>
        <main>
          <section>
            <div class="bar">
              <button id="weather" type="button"></button>
              <button id="sun" type="button"></button>
              <div class="switch" aria-label="Perspetiva">
                <button data-mode="2d" aria-pressed="true">2D</button>
                <button data-mode="iso" aria-pressed="false">2.5D</button>
              </div>
            </div>
            <div id="map">
              <canvas id="flat" aria-label="Planta da casa em pixel art"></canvas>
              <canvas id="iso" aria-label="Vista isométrica da casa" hidden></canvas>
              <div class="pins" id="pins"></div>
            </div>
            <div class="legend"><span>Associado</span><span>Por associar</span><span>Selecionado</span></div>
          </section>
          <aside>
            <section id="detail">
              <div class="row"><h2 id="name"></h2><span id="room"></span></div>
              <label id="players" hidden>Dispositivo e ligação<select id="player"></select></label>
              <p id="reading" aria-live="polite"></p>
              <div id="remote" role="group" aria-label="Comando da televisão" hidden></div>
              <p id="remote-status" role="status"></p>
              <p id="setpoint" hidden></p>
              <dl id="oven-detail" hidden>
                <div><dt>Temperatura interior</dt><dd id="cavity"></dd></div>
                <div><dt>Porta</dt><dd id="door"></dd></div>
                <div><dt>Progresso</dt><dd id="progress"></dd></div>
              </dl>
              <button class="primary" id="inspect" type="button" hidden>Ver no Home Assistant</button>
              <a class="primary" href="/todo" id="list" hidden>Abrir lista de compras →</a>
              <a class="primary" id="keep" target="_blank" rel="noopener noreferrer" hidden>Abrir no Google Keep ↗</a>
              <a id="connect" hidden></a>
              <details id="keep-settings" hidden>
                <summary>Lista do Google Keep</summary>
                <form id="keep-form">
                  <label>Nome da lista<input id="keep-title" maxlength="60" placeholder="Compras"></label>
                  <label>Ligação à nota<input id="keep-url" type="url" autocomplete="off" placeholder="https://keep.google.com/…"></label>
                  <p>O atalho fica na tua conta do Home Assistant. Apaga a ligação e guarda para usar a lista interna.</p>
                  <button type="submit" id="save-keep">Guardar atalho</button>
                </form>
              </details>
              <p id="save-status" role="status"></p>
              <details id="settings">
                <summary>Associação</summary>
                <label>Entidade neste navegador<select id="entity"></select></label>
                <p id="guide"></p>
                <a href="/config/integrations">Gerir integrações →</a>
              </details>
            </section>
            <nav id="devices" aria-label="Equipamentos"></nav>
          </aside>
        </main>
      </section>`;
    const $ = this.el;
    this.scene = createScene($('flat'), $('iso'), {
      view, getObjects: () => this.objects, getEnv: () => this.env,
      getSelection: () => ({}), plantsOf: o => o.plants || (o.plant ? [o.plant] : []),
      thirstyIn: () => 0, roomOf: () => '',
    });
    this.place = markerLayer($('pins'), item => this.select(item));
    for (const item of equipment) {
      const row = document.createElement('button');
      row.innerHTML = icon(item.icon) + '<span>' + item.name + '</span><small></small>';
      row.dataset.key = item.key;
      row.addEventListener('click', () => this.select(item));
      $('devices').append(row);
    }
    $('keep-form').onsubmit = async ev => {
      ev.preventDefault();
      const raw = $('keep-url').value.trim();
      const url = keepLink(raw);
      if (raw && !url) {
        $('save-status').textContent = 'Abre a nota no Google Keep e copia o endereço completo.';
        return;
      }
      const value = url ? { url, title: $('keep-title').value.trim() || 'Compras' } : null;
      $('save-keep').disabled = true;
      try {
        await this.ha.callWS({type:'frontend/set_user_data', key:keepKey, value});
        this.showKeep(value);
        $('keep-settings').open = false;
        $('save-status').textContent = value ? 'Atalho guardado na tua conta.' : 'Atalho removido.';
      } catch {
        $('save-status').textContent = 'Não foi possível guardar. Tenta novamente.';
      } finally { $('save-keep').disabled = false; }
    };
    $('weather').onclick = () => this.inspect(this.weather);
    $('sun').onclick = () => this.inspect(this.sun);
    $('inspect').onclick = () => this.inspect(this.readings[this.selected.key].entity);
    for (const [command, text, title] of remoteKeys) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      if (title) button.setAttribute('aria-label', title);
      button.onclick = () => this.sendKey(command);
      $('remote').append(button);
    }
    $('entity').onchange = $('player').onchange = ev => {
      const value = ev.target.value;
      $('remote-status').textContent = '';
      if (value) this.prefs[this.selected.key] = value;
      else delete this.prefs[this.selected.key];
      try { localStorage.setItem(this.prefKey, JSON.stringify(this.prefs)); } catch { /* session only */ }
      this.update();
    };
    for (const b of root.querySelectorAll('[data-mode]')) b.onclick = () => {
      this.mode = b.dataset.mode;
      for (const v of root.querySelectorAll('[data-mode]')) v.setAttribute('aria-pressed', String(v === b));
      $('iso').hidden = this.mode !== 'iso';
      $('flat').hidden = !$('iso').hidden;
      this.fit();
    };
    this.resize = new ResizeObserver(() => this.fit());
  }

  connectedCallback() {
    this.resize.observe(this.el('map'));
    this.update();
    let last = 0;
    const frame = t => {
      if (!this.isConnected) return;
      if (t - last > 55 && this.visible && !document.hidden) {
        this.scene.updateCat(t);
        this.scene.render(t, this.mode);
        last = t;
      }
      this.raf = requestAnimationFrame(frame);
    };
    this.observer = new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; });
    this.observer.observe(this.el('map'));
    this.raf = requestAnimationFrame(frame);
  }

  disconnectedCallback() {
    this.resize.disconnect();
    this.observer?.disconnect();
    cancelAnimationFrame(this.raf);
  }

  set hass(hass) {
    this.ha = hass;
    const key = 'casa-pixel:bindings:' + hass.user.id;
    if (this.prefKey !== key) {
      this.prefKey = key;
      this.keep = null;
      this.el('keep-url').value = '';
      this.el('keep-title').value = '';
      this.el('save-keep').disabled = true;
      hass.callWS({type:'frontend/get_user_data', key:keepKey}).then(({value}) => {
        if (key === this.prefKey) this.showKeep(value);
      }).catch(() => {
        if (key === this.prefKey) this.el('save-status').textContent = 'Não foi possível ler o atalho do Keep.';
      }).finally(() => { if (key === this.prefKey) this.el('save-keep').disabled = false; });
      this.prefs = {};
      try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) this.prefs = saved;
      } catch { /* no saved choices */ }
    }
    this.update();
  }

  showKeep(value) {
    const link = keepLink(value?.url);
    this.keep = link ? { url:link, title:String(value.title || 'Compras').slice(0,60) } : null;
    this.el('keep-url').value = link;
    this.el('keep-title').value = this.keep?.title || '';
    this.update();
  }

  fit() {
    const $ = this.el, w = $('map').clientWidth;
    if (!w) return;
    const canvas = $('flat');
    canvas.width = Math.round(w * Math.min(devicePixelRatio || 1, 3));
    canvas.height = Math.round(canvas.width * H / W);
    this.scene.iso.fit();
    this.scene.render(performance.now(), this.mode);
    if (this.mode === 'iso') this.place(this.objects, this.scene.iso.view, o => this.scene.iso.bounds(o.id), ISO_W, ISO_H);
    else this.place(this.objects, view, o => [o.x*T, o.y*T, SPRITES[o.type].w, SPRITES[o.type].h], W, H);
  }

  select(item) {
    this.selected = item;
    this.el('settings').open = false;
    this.el('keep-settings').open = false;
    this.el('save-status').textContent = '';
    this.el('remote-status').textContent = '';
    this.update();
    const detail = this.el('detail');
    if (detail.getBoundingClientRect().bottom > innerHeight || detail.getBoundingClientRect().top < 0)
      detail.scrollIntoView({ block: 'nearest' });
  }

  inspect(entity) {
    if (entity && this.ha?.connected !== false) this.dispatchEvent(new CustomEvent('hass-more-info', {
      bubbles: true, composed: true, detail: { entityId: entity.entity_id },
    }));
  }

  async sendKey(command) {
    const ha = this.ha;
    if (this.selected.key !== 'tv_south' || !ha || ha.connected === false) return;
    const player = this.readings.tv_south.entity;
    const { remote } = playerInfo(player, ha.states, ha.entities, ha.devices);
    if (!online(remote) || !online(player)) return;
    this.el('remote-status').textContent = '';
    try {
      await ha.callService('remote', 'send_command', { entity_id: remote.entity_id, command });
    } catch {
      if (this.selected.key === 'tv_south' && this.readings.tv_south.entity?.entity_id === player.entity_id)
        this.el('remote-status').textContent = 'Não foi possível enviar o comando.';
    }
  }

  update() {
    const ha = this.ha, $ = this.el;
    if (!ha || !this.isConnected) return;
    const states = ha.states, connected = ha.connected !== false;
    this.sun = states['sun.sun'];
    this.weather = Object.values(states).find(e => e.entity_id.startsWith('weather.') && online(e));
    this.env = environment(this.sun, this.weather);
    $('live').textContent = connected ? 'Home Assistant · rede local' : 'Sem ligação · últimos dados';
    const w = this.weather;
    const temp = w?.attributes.temperature;
    const degrees = temp == null ? '' : temp.toLocaleString('pt-PT') + (w.attributes.temperature_unit || '°C') + ' · ';
    $('weather').textContent = w ? degrees + ha.formatEntityState(w) : 'Tempo indisponível';
    $('weather').disabled = !w || !connected;
    const night = this.sun?.state === 'below_horizon';
    const when = this.sun?.attributes[night ? 'next_rising' : 'next_setting'];
    $('sun').textContent = when ? (night ? 'Nascer do sol ' : 'Pôr do sol ') +
      new Date(when).toLocaleTimeString('pt-PT', {hour:'2-digit', minute:'2-digit', timeZone:ha.config.time_zone}) : 'Sol';
    $('sun').disabled = !this.sun || !connected;

    const selected = this.selected;
    this.readings = {};
    for (const item of equipment) {
      const reading = resolveDevice(item, states, this.prefs[item.key], ha.entities);
      this.readings[item.key] = reading;
      if (item.key === 'fridge' && this.keep) {
        reading.entity = null;
        reading.linked = true;
      }
      const { entity, linked } = reading;
      let status = 'Por associar';
      if (item.key === 'fridge' && this.keep) status = 'Google Keep';
      else if (linked) {
        status = !connected ? 'Sem ligação'
          : item.key === 'tv_south' && !entity && !this.prefs[item.key] ? reading.options.length + ' leitores'
          : !online(entity) ? 'Indisponível'
          : item.key === 'fridge' ? (entity.state === '1' ? '1 artigo' : entity.state + ' artigos')
          : ha.formatEntityState(entity);
      }
      reading.status = status;
      for (const b of this.shadowRoot.querySelectorAll('[data-key="' + item.key + '"]')) {
        b.setAttribute('aria-pressed', String(item === selected));
        b.dataset.linked = String(linked);
        b.title = [item.name, item.room, status].filter(Boolean).join(' · ');
        if (b.querySelector('small')) b.querySelector('small').textContent = status;
        else b.setAttribute('aria-label', b.title);
      }
    }
    const lamp = this.readings.office.entity;
    $('pins').classList.toggle('illuminated', connected && lamp?.state === 'on');
    const { entity, options, linked, status } = this.readings[selected.key];
    $('name').textContent = (selected.key === 'speaker' && entity?.attributes.friendly_name) || selected.name;
    $('room').textContent = selected.room;
    const attrs = entity?.attributes;
    const extra = [];
    if (connected && online(entity)) {
      if (attrs.current_temperature != null) extra.push(temperature(attrs.current_temperature, ha.config.unit_system.temperature));
      if (attrs.current_humidity != null) extra.push(attrs.current_humidity + '% HR');
      if (entity.state === 'on' && attrs.brightness != null) extra.push(Math.round(attrs.brightness * 100 / 255) + '%');
    }
    $('reading').textContent = [status, ...extra].join(' · ');
    const showTarget = selected.key === 'heater' && connected && online(entity) && attrs.temperature != null;
    $('setpoint').hidden = !showTarget;
    $('setpoint').textContent = showTarget
      ? 'Temperatura definida · ' + temperature(attrs.temperature, ha.config.unit_system.temperature) : '';
    const oven = connected && selected.key === 'k_oven' ? ovenSensors(entity, states, ha.entities) : {};
    for (const key of ['cavity', 'door', 'progress']) {
      $(key).parentElement.hidden = !oven[key];
      $(key).textContent = oven[key] ? ha.formatEntityState(oven[key]) : '';
    }
    $('oven-detail').hidden = !oven.cavity && !oven.door && !oven.progress;
    const fridge = selected.key === 'fridge';
    $('keep-settings').hidden = !fridge;
    $('keep').hidden = !fridge || !this.keep;
    if (fridge && this.keep) {
      $('keep').href = this.keep.url;
      $('reading').textContent = this.keep.title;
    } else $('keep').removeAttribute('href');
    const media = selected.key === 'tv_south';
    $('players').hidden = !media || !options.length;
    $('settings').hidden = !!(fridge && this.keep) || media;
    $('remote').hidden = true;
    if (media) {
      const { remote, name } = playerInfo(entity, states, ha.entities, ha.devices);
      $('remote').hidden = !connected || !online(entity) || !online(remote);
      if (entity) $('reading').textContent = [name, status].join(' · ');
      else if (!options.length && !linked) $('reading').textContent = 'Sem leitores disponíveis';
    }
    $('list').hidden = !fridge || !connected || !entity;
    if (fridge && entity) $('list').href = '/todo?entity_id=' + encodeURIComponent(entity.entity_id);
    const domain = flows[selected.key];
    $('connect').hidden = !domain || linked || !connected;
    if (domain && !linked) {
      $('connect').href = '/_my_redirect/config_flow_start/?domain=' + domain;
      $('connect').textContent = 'Configurar ' + selected.setup + ' →';
    }
    $('inspect').hidden = selected.key === 'fridge' || !entity || !connected;
    $('inspect').textContent = selected.key === 'k_oven' ? 'Ver sensor →' : media ? 'Abrir leitor →' : 'Abrir controlos →';
    const pref = this.prefs[selected.key];
    const choices = media ? options.map(e => {
      const info = playerInfo(e, states, ha.entities, ha.devices);
      const title = info.title.includes(info.name) ? info.title : info.title + ' · ' + info.name;
      return [e.entity_id, title];
    }) : [['', 'Automático'], ...options.map(e => [e.entity_id, label(e) + ' · ' + e.entity_id])];
    if (media && !entity && !pref) choices.unshift(['', 'Escolhe um leitor']);
    if (pref && !entity) choices.push([pref, 'Indisponível · ' + pref]);
    const signature = JSON.stringify([selected.key, pref, entity?.entity_id, choices]);
    if (signature !== this.choiceKey) {
      this.choiceKey = signature;
      const select = $(media ? 'player' : 'entity');
      select.replaceChildren(...choices.map(([value, name]) => new Option(name, value)));
      select.value = pref || (media && entity ? entity.entity_id : '');
      select.disabled = choices.length <= 1;
    }
    $('settings').querySelector('summary').textContent = linked ? 'Associação' : 'Associar equipamento';
    $('guide').textContent = entity ? 'Entidade atual · ' + entity.entity_id :
      options.length ? 'Escolhe uma entidade da lista ou adiciona a integração em falta.' :
      ({
        office:'Requer um coordenador ou uma central Zigbee compatível.',
        ac:'Associa uma entidade de climatização compatível com o teu aparelho.',
        dehumidifier:'Confirma se o modelo tem Wi-Fi e liga-o à rede de casa.',
        heater:'Requer um modelo compatível com a integração Xiaomi Home.',
      })[selected.key] || 'Adiciona primeiro a integração ' + (selected.setup || 'Lista de compras') + '.';
  }
}
if (!customElements.get('casa-pixel-panel')) customElements.define('casa-pixel-panel', CasaPixel);
