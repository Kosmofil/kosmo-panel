import { LitElement, html, css } from 'lit';
import Chart from 'chart.js/auto';
import './editor.js';

const TAG = 'kosmo-panel';
const CACHE = window.__kosmoPanelCache ??= {};

const PERIODS = {
  live: { label: 'Живой (скользящий)', ms: null },
  '1h': { label: 'Час', ms: 3600e3 },
  '24h': { label: 'Сутки', ms: 86400e3 },
  '7d': { label: 'Неделя', ms: 7 * 86400e3 },
};
const PALETTE = ['#00e5ff', '#ff6d00', '#00e676', '#ff1744', '#ffea00', '#d500f9', '#18ffff', '#76ff03'];

function seriesColor(s, i, accent) {
  return s.color || (i === 0 ? accent : PALETTE[(i - 1) % PALETTE.length]);
}
function toNumber(state) {
  if (state == null) return NaN;
  const n = parseFloat(state);
  if (!isNaN(n)) return n;
  if (state === 'on') return 1;
  if (state === 'off') return 0;
  return NaN;
}
function safeUpdate(chart) {
  if (chart?.canvas?.isConnected) chart.update('none');
}
function setResetBtn(chart, on) {
  const b = chart._resetBtn;
  if (!b) return;
  b.classList.toggle('active', on);
  b.disabled = !on;
}
function applyZoom(chart, b) {
  if (!chart?.canvas?.isConnected) return;
  const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
  if (x1 - x0 < 5) return;
  const xs = chart.scales.x;
  chart.options.scales.x.min = Math.max(0, Math.floor(xs.getValueForPixel(x0)));
  chart.options.scales.x.max = Math.min(chart.data.labels.length - 1, Math.ceil(xs.getValueForPixel(x1)));
  chart.update('none');
  setResetBtn(chart, true);
}

class KosmoPanel extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false } };

  constructor() {
    super();
    this._charts = {};
    this._lastPush = {};
    this._onMouseMove = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
      e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
  }

  setConfig(config) {
    this.config = {
      title: 'Kosmo Panel',
      columns: 3,
      accent: '#7c4dff',
      bgColor: '#0d1117',
      glowColor: '#7c4dff',
      widgets: [],
      ...config,
    };
    if (!this.config.columns || this.config.columns < 1) this.config.columns = 3;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    Object.values(this._charts).forEach((c) => c?.destroy());
    this._charts = {}; this._lastPush = {};
  }

  updated(changed) {
    if (changed.has('hass') || changed.has('config')) this._updateCharts();
  }

  render() {
    if (!this.config) return html``;
    return html`
      <ha-card style="--kp-accent:${this.config.accent}; --kp-bg:${this.config.bgColor}; --kp-glow:${this.config.glowColor}">
        <div class="kp-header"><span class="kp-dot"></span><span class="kp-title">${this.config.title}</span></div>
        <div class="kp-grid" style="--cols:${this.config.columns}">
          ${this.config.widgets.map((w, i) => this._renderWidget(w, i))}
        </div>
      </ha-card>
    `;
  }

  _renderWidget(w, i) {
    switch (w.type) {
      case 'sensor': return this._renderSensor(w);
      case 'chart': return this._renderChart(w, i);
      case 'multichart': return this._renderMultichart(w, i);
      case 'button': return this._renderButton(w);
      default: return html`<div class="kp-widget" @mousemove=${this._onMouseMove}>unknown: ${w.type}</div>`;
    }
  }

  _renderSensor(w) {
    const s = this.hass?.states[w.entity];
    return html`
      <div class="kp-widget kp-sensor" @mousemove=${this._onMouseMove}>
        <div class="kp-widget-head">
          ${s?.attributes?.icon ? html`<ha-icon icon=${s.attributes.icon}></ha-icon>` : ''}
          <span>${w.name || w.entity}</span>
        </div>
        <div class="kp-value">${s ? s.state : '—'}<span class="kp-unit">${s?.attributes?.unit_of_measurement || ''}</span></div>
      </div>
    `;
  }

  _chartStyle(w) {
    if (w.span === 0) return '';
    return `--span:${w.span || 1}`;
  }
  _chartClass(w) {
    return w.span === 0 ? 'kp-chart kp-chart-full' : 'kp-chart';
  }

  _renderChart(w, i) {
    return html`
      <div class="kp-widget ${this._chartClass(w)}" style=${this._chartStyle(w)} @mousemove=${this._onMouseMove}>
        <div class="kp-widget-head">
          <span>${w.name || w.entity}</span>
          <span class="kp-period-tag">${PERIODS[w.period || 'live'].label}</span>
        </div>
        <div class="kp-chart-box">
          <canvas id="kp-chart-${i}"></canvas>
          <div class="kp-chart-hint">Зажмите и тяните — зум</div>
          <button id="kp-zr-${i}" class="kp-zoom-reset" disabled @click=${() => this._resetZoom(i)}>Сбросить зум</button>
        </div>
      </div>
    `;
  }

  _renderMultichart(w, i) {
    const series = w.series || [];
    return html`
      <div class="kp-widget ${this._chartClass(w)}" style=${this._chartStyle(w)} @mousemove=${this._onMouseMove}>
        <div class="kp-widget-head">
          <span>${w.name || 'Мульти-график'}</span>
          <span class="kp-period-tag">${PERIODS[w.period || 'live'].label}</span>
        </div>
        <div class="kp-chart-box kp-chart-box--multi">
          <canvas id="kp-mchart-${i}"></canvas>
          <div class="kp-chart-hint">Зажмите и тяните — зум</div>
          <button id="kp-zr-${i}" class="kp-zoom-reset" disabled @click=${() => this._resetZoom(i)}>Сбросить зум</button>
          ${series.length > 1 ? html`
            <div class="kp-legend">
              ${series.map((s, j) => html`
                <span class="kp-legend-item">
                  <span class="kp-legend-dot" style="background:${seriesColor(s, j, this.config.accent)}"></span>
                  ${s.name || s.entity}
                </span>`)}
            </div>` : ''}
        </div>
      </div>
    `;
  }

  _renderButton(w) {
    const s = this.hass?.states[w.entity];
    const isOn = s?.state === 'on';
    return html`
      <div class="kp-widget kp-button ${isOn ? 'on' : ''}" @click=${() => this._toggle(w.entity)} @mousemove=${this._onMouseMove}>
        <div class="kp-widget-head">
          ${s?.attributes?.icon ? html`<ha-icon icon=${s.attributes.icon}></ha-icon>` : ''}
          <span>${w.name || w.entity}</span>
        </div>
        <div class="kp-state">${s ? s.state : '—'}</div>
      </div>
    `;
  }

  _toggle(entity) {
    const [domain] = entity.split('.');
    const service = ['light', 'switch', 'fan', 'input_boolean'].includes(domain) ? 'toggle' : 'turn_on';
    this.hass?.callService(domain, service, { entity_id: entity });
  }

  _updateCharts() {
    this.config.widgets.forEach((w, i) => {
      if (w.type === 'chart') this._tickChart(w, i);
      else if (w.type === 'multichart') this._tickMultichart(w, i);
    });
  }

  _tickChart(w, i) {
    const canvas = this.renderRoot.querySelector(`#kp-chart-${i}`);
    if (!canvas) return;
    if (!this._charts[i] || this._charts[i].canvas !== canvas) {
      this._charts[i]?.destroy();
      this._charts[i] = this._createChart(canvas, w);
      this._charts[i]._resetBtn = this.renderRoot.querySelector(`#kp-zr-${i}`);
    }
    if ((w.period || 'live') === 'live') {
      const s = this.hass?.states[w.entity];
      const value = s ? toNumber(s.state) : NaN;
      if (isNaN(value)) return;
      const now = Date.now();
      if (!this._lastPush[w.entity] || now - this._lastPush[w.entity] >= (w.interval || 5) * 1000) {
        this._lastPush[w.entity] = now;
        this._pushLive(w, i, value, now);
      }
    }
  }

  _pushLive(w, i, value, now) {
    const chart = this._charts[i]; if (!chart) return;
    const buf = (CACHE[`${w.entity}::live`] ??= { points: [] });
    buf.points.push({ t: now, v: value });
    if (buf.points.length > (w.points || 60)) buf.points.shift();
    chart.data.labels = buf.points.map((p) => new Date(p.t).toLocaleTimeString());
    chart.data.datasets[0].data = buf.points.map((p) => p.v);
    safeUpdate(chart);
  }

  _createChart(canvas, w) {
    const color = w.color || this.config.accent;
    const chart = new Chart(canvas, {
      type: 'line',
      data: { labels: [], datasets: [{ data: [], borderColor: color, backgroundColor: color + '33', fill: true, tension: 0.4, pointRadius: 0, borderWidth: 2 }] },
      options: this._chartOptions(),
      plugins: this._chartPlugins(),
    });
    this._hydrateChart(chart, w);
    return chart;
  }

  async _hydrateChart(chart, w) {
    const period = w.period || 'live';
    if (period === 'live') {
      const buf = CACHE[`${w.entity}::live`];
      if (buf?.points?.length) {
        chart.data.labels = buf.points.map((p) => new Date(p.t).toLocaleTimeString());
        chart.data.datasets[0].data = buf.points.map((p) => p.v);
        safeUpdate(chart);
      }
      return;
    }
    const pts = await this._loadHistory(w.entity, period);
    if (!chart.canvas?.isConnected) return;
    chart.data.labels = pts.map((p) => this._fmtTime(p.t, period));
    chart.data.datasets[0].data = pts.map((p) => p.v);
    safeUpdate(chart);
  }

  _tickMultichart(w, i) {
    const canvas = this.renderRoot.querySelector(`#kp-mchart-${i}`);
    if (!canvas) return;
    if (!this._charts[i] || this._charts[i].canvas !== canvas) {
      this._charts[i]?.destroy();
      this._charts[i] = this._createMultichart(canvas, w);
      this._charts[i]._resetBtn = this.renderRoot.querySelector(`#kp-zr-${i}`);
    }
    if ((w.period || 'live') === 'live') {
      const now = Date.now();
      const series = w.series || [];
      let anyPushed = false;
      series.forEach((s) => {
        const sv = this.hass?.states[s.entity];
        const v = sv ? toNumber(sv.state) : NaN;
        if (isNaN(v)) return;
        if (!this._lastPush[s.entity] || now - this._lastPush[s.entity] >= (w.interval || 5) * 1000) {
          this._lastPush[s.entity] = now;
          this._pushMultichartLive(w, s, v, now);
          anyPushed = true;
        }
      });
      if (anyPushed) this._syncMultichartLive(w, i);
    }
  }

  _pushMultichartLive(w, s, value, now) {
    const buf = (CACHE[`${s.entity}::live`] ??= { points: [] });
    buf.points.push({ t: now, v: value });
    if (buf.points.length > (w.points || 60)) buf.points.shift();
  }

  _syncMultichartLive(w, i) {
    const chart = this._charts[i]; if (!chart) return;
    const series = w.series || [];
    const times = new Set();
    series.forEach((s) => (CACHE[`${s.entity}::live`]?.points || []).forEach((p) => times.add(p.t)));
    const tArr = [...times].sort((a, b) => a - b);
    chart.data.labels = tArr.map((t) => new Date(t).toLocaleTimeString());
    chart.data.datasets.forEach((ds, j) => {
      const map = new Map((CACHE[`${series[j].entity}::live`]?.points || []).map((p) => [p.t, p.v]));
      ds.data = tArr.map((t) => (map.has(t) ? map.get(t) : null));
    });
    safeUpdate(chart);
  }

  _createMultichart(canvas, w) {
    const series = w.series || [];
    const datasets = series.map((s, j) => {
      const color = seriesColor(s, j, this.config.accent);
      return { label: s.name || s.entity, data: [], borderColor: color, backgroundColor: color + '33', fill: false, tension: 0.4, pointRadius: 0, borderWidth: 2, spanGaps: true };
    });
    const chart = new Chart(canvas, {
      type: 'line',
      data: { labels: [], datasets },
      options: { ...this._chartOptions(), plugins: { legend: { display: false }, tooltip: { enabled: true, mode: 'index', intersect: false, filter: (it) => it.raw !== null && it.raw !== undefined } } },
      plugins: this._chartPlugins(),
    });
    this._hydrateMultichart(chart, w);
    return chart;
  }

  async _hydrateMultichart(chart, w) {
    const period = w.period || 'live';
    const series = w.series || [];
    if (period === 'live') { this._syncMultichartLive(w, this.config.widgets.indexOf(w)); return; }
    const allPts = await Promise.all(series.map((s) => this._loadHistory(s.entity, period)));
    if (!chart.canvas?.isConnected) return;
    const times = new Set();
    allPts.forEach((pts) => pts.forEach((p) => times.add(p.t)));
    const tArr = [...times].sort((a, b) => a - b);
    chart.data.labels = tArr.map((t) => this._fmtTime(t, period));
    chart.data.datasets.forEach((ds, j) => {
      const map = new Map((allPts[j] || []).map((p) => [p.t, p.v]));
      ds.data = tArr.map((t) => (map.has(t) ? map.get(t) : null));
    });
    safeUpdate(chart);
  }

  _resetZoom(i) {
    const chart = this._charts[i]; if (!chart) return;
    delete chart.options.scales.x.min; delete chart.options.scales.x.max;
    safeUpdate(chart);
    setResetBtn(chart, false);
  }

  _chartOptions() {
    return {
      responsive: true, maintainAspectRatio: false, animation: false,
      events: ['mousemove','mouseout','click','dblclick','mousedown','mouseup','touchstart','touchmove','touchend'],
      scales: {
        x: { display: true, grid: { display: false }, ticks: { color: 'rgba(255,255,255,0.4)', font: { size: 9 }, maxTicksLimit: 6 } },
        y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: 'rgba(255,255,255,0.45)', font: { size: 10 } } },
      },
      plugins: { legend: { display: false }, tooltip: { enabled: true, mode: 'index', intersect: false, filter: (it) => it.raw !== null && it.raw !== undefined } },
    };
  }

  _chartPlugins() {
    return [
      { id: 'glow',
        beforeDatasetDraw(c, a) { c.ctx.save(); c.ctx.shadowColor = a.meta.dataset.options.borderColor; c.ctx.shadowBlur = 14; },
        afterDatasetDraw(c) { c.ctx.restore(); } },
      { id: 'brushZoom',
        afterInit(c) { c._brush = { active: false, x0: 0, x1: 0 }; },
        afterDraw(c) {
          const b = c._brush; if (!b.active) return;
          const { top, bottom } = c.chartArea; const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
          const ctx = c.ctx; ctx.save(); ctx.fillStyle = 'rgba(124,77,255,0.18)'; ctx.strokeStyle = 'rgba(124,77,255,0.7)';
          ctx.fillRect(x0, top, x1 - x0, bottom - top); ctx.strokeRect(x0, top, x1 - x0, bottom - top); ctx.restore();
        },
        beforeEvent(c, args) {
          const e = args.event; const b = c._brush; const area = c.chartArea; if (!area) return;
          let x = e.x, y = e.y;
          if (e.type.startsWith('touch') && e.native) {
            const t = e.native.touches?.[0] || e.native.changedTouches?.[0];
            if (t) { const r = c.canvas.getBoundingClientRect(); x = t.clientX - r.left; y = t.clientY - r.top; }
          }
          if (x == null || y == null) return;
          const inside = x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;
          if (e.type === 'mousedown' && e.native?.button === 0 && inside) { b.active = true; b.x0 = x; b.x1 = x; args.changed = true; }
          else if (e.type === 'mousemove' && b.active) { b.x1 = x; args.changed = true; }
          else if (e.type === 'mouseup' && b.active) { b.active = false; applyZoom(c, b); args.changed = true; }
          else if (e.type === 'touchstart' && inside) { b.active = true; b.x0 = x; b.x1 = x; args.changed = true; }
          else if (e.type === 'touchmove' && b.active) { b.x1 = x; args.changed = true; }
          else if (e.type === 'touchend' && b.active) { b.active = false; applyZoom(c, b); args.changed = true; }
          else if (e.type === 'dblclick') { delete c.options.scales.x.min; delete c.options.scales.x.max; c.update('none'); setResetBtn(c, false); args.changed = true; }
        } },
    ];
  }

  async _loadHistory(entity, period) {
    const MAX_POINTS = 180;
    const end = new Date();
    const start = new Date(end.getTime() - PERIODS[period].ms);
    if (period === '7d') {
      try {
        const res = await this.hass.connection.sendMessagePromise({ type: 'recorder/statistics_during_period', start_time: start.toISOString(), end_time: end.toISOString(), statistic_id: entity, types: ['mean'] });
        const pts = (res?.[entity] || []).map((r) => ({ t: new Date(r.start).getTime(), v: Number(r.mean) })).filter((p) => !isNaN(p.v));
        if (pts.length) return pts;
      } catch { /* fallthrough */ }
    }
    try {
      const q = new URLSearchParams({ filter_entity_id: entity, end_time: end.toISOString(), minimal_response: '1', no_attributes: '1' });
      const resp = await this.hass.callApi('get', `history/period/${start.toISOString()}?${q}`);
      const parsed = (resp?.[0] || []).map((r) => ({ t: new Date(r.last_changed).getTime(), v: toNumber(r.state) })).filter((p) => !isNaN(p.v));
      if (parsed.length <= MAX_POINTS) return parsed;
      const step = parsed.length / MAX_POINTS; const out = [];
      for (let i = 0; i < parsed.length; i += step) out.push(parsed[Math.floor(i)]);
      return out;
    } catch { return []; }
  }

  _fmtTime(ts, period) {
    const d = new Date(ts);
    return period === '7d' ? d.toLocaleDateString([], { month: '2-digit', day: '2-digit' })
      : d.toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  static getConfigElement() { return document.createElement('kosmo-panel-editor'); }
  static getStubConfig(hass) {
    const entities = hass?.states ? Object.keys(hass.states) : [];
    const firstSensor = entities.find((e) => e.startsWith('sensor.'));
    return { title: 'Kosmo Panel', columns: 3, widgets: firstSensor ? [{ type: 'sensor', entity: firstSensor, name: 'Датчик' }] : [] };
  }
  getCardSize() { return 4; }

  getGridOptions() {
    return { columns: 'full', rows: 'auto', min_rows: 1 };
  }

    static styles = css`
    :host {
      --kp-bg: #0d1117;
      --kp-card: rgba(255,255,255,0.04);
      --kp-border: rgba(255,255,255,0.08);
      --kp-text: #e6edf3;
      --kp-muted: rgba(230,237,243,0.55);
      --kp-glow-opacity: 0.18;
    }
    ha-card {
      /* fallback: сплошной цвет (для WebKit без color-mix в градиентах) */
      background: radial-gradient(1100px 380px at 12% -10%, var(--kp-glow, #7c4dff) 10%, transparent 62%), var(--kp-bg, #0d1117);
      /* прогрессивное улучшение: мягкое полупрозрачное свечение */
      background: radial-gradient(1100px 380px at 12% -10%, color-mix(in srgb, var(--kp-glow, #7c4dff) 18%, transparent), transparent 62%), var(--kp-bg, #0d1117);
      color: var(--kp-text);
      border: 1px solid var(--kp-border);
      border-radius: 20px;
      padding: 18px;
      overflow: hidden;
      animation: kp-fadeIn 0.6s ease-out;
    }
    @keyframes kp-fadeIn {
      from { opacity: 0; transform: translateY(10px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .kp-header {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 16px;
      font-weight: 600;
      letter-spacing: .3px;
    }
    .kp-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--kp-accent, #7c4dff);
      box-shadow: 0 0 12px var(--kp-accent, #7c4dff);
      animation: kp-pulse 2s ease-in-out infinite;
    }
    @keyframes kp-pulse {
      0%,100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(1.35); opacity: .6; }
    }
    .kp-grid {
      display: grid;
      grid-template-columns: repeat(var(--cols, 3), 1fr);
      gap: 12px;
    }
    .kp-widget {
      background: var(--kp-card);
      border: 1px solid var(--kp-border);
      border-radius: 16px;
      padding: 16px;
      backdrop-filter: blur(10px);
      transition: transform 0.3s cubic-bezier(.2,.8,.2,1),
                  border-color 0.3s ease,
                  box-shadow 0.3s ease;
      position: relative;
      overflow: hidden;
      will-change: transform;
      animation: kp-widgetIn 0.5s ease-out backwards;
    }
    .kp-widget:nth-child(1) { animation-delay: 0.05s; }
    .kp-widget:nth-child(2) { animation-delay: 0.1s; }
    .kp-widget:nth-child(3) { animation-delay: 0.15s; }
    .kp-widget:nth-child(4) { animation-delay: 0.2s; }
    .kp-widget:nth-child(5) { animation-delay: 0.25s; }
    .kp-widget:nth-child(6) { animation-delay: 0.3s; }
    @keyframes kp-widgetIn {
      from { opacity: 0; transform: translateY(8px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .kp-widget::before {
      content: '';
      position: absolute;
      inset: 0;
      background: radial-gradient(400px circle at var(--mx, 50%) var(--my, 50%),
                  color-mix(in srgb, var(--kp-accent, #7c4dff) 14%, transparent),
                  transparent 60%);
      opacity: 0;
      transition: opacity 0.3s ease;
      pointer-events: none;
    }
    .kp-widget:hover {
      transform: translateY(-4px) scale(1.02);
      border-color: color-mix(in srgb, var(--kp-accent, #7c4dff) 60%, transparent);
      box-shadow: 0 12px 32px color-mix(in srgb, var(--kp-accent, #7c4dff) 28%, transparent),
                  0 0 0 1px color-mix(in srgb, var(--kp-accent, #7c4dff) 15%, transparent) inset;
      z-index: 2;
    }
    .kp-widget:hover::before { opacity: 1; }
    .kp-chart { grid-column: span var(--span, 1); }
    .kp-chart-full { grid-column: 1 / -1; }
    .kp-widget-head {
      display: flex;
      align-items: center;
      gap: 8px;
      color: var(--kp-muted);
      font-size: 13px;
      margin-bottom: 10px;
    }
    .kp-period-tag {
      margin-left: auto;
      font-size: 10px;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--kp-border);
      color: var(--kp-muted);
      transition: border-color 0.3s ease, color 0.3s ease;
    }
    .kp-widget:hover .kp-period-tag {
      border-color: color-mix(in srgb, var(--kp-accent, #7c4dff) 40%, transparent);
      color: var(--kp-accent, #7c4dff);
    }
    ha-icon { --mdc-icon-size: 18px; color: var(--kp-muted); }
    .kp-value { font-size: 30px; font-weight: 700; }
    .kp-unit { font-size: 14px; color: var(--kp-muted); margin-left: 4px; }
    .kp-state { font-size: 15px; color: var(--kp-muted); text-transform: capitalize; }
    .kp-chart-box { position: relative; height: 140px; }
    .kp-chart-box--multi { height: 180px; }
    .kp-chart-hint {
      position: absolute;
      bottom: 4px;
      right: 8px;
      font-size: 10px;
      color: var(--kp-muted);
      opacity: 0;
      transition: opacity 0.2s;
      pointer-events: none;
    }
    .kp-chart:hover .kp-chart-hint { opacity: 1; }
    .kp-zoom-reset {
      position: absolute;
      top: 4px;
      right: 8px;
      font-size: 10px;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--kp-accent, #7c4dff);
      background: transparent;
      color: var(--kp-accent, #7c4dff);
      cursor: pointer;
      opacity: 0.35;
      transition: opacity 0.2s, background 0.2s, color 0.2s;
      z-index: 3;
    }
    .kp-zoom-reset:hover:not(:disabled) { opacity: 0.7; }
    .kp-zoom-reset.active {
      background: var(--kp-accent, #7c4dff);
      color: #fff;
      opacity: 0.95;
    }
    .kp-zoom-reset:disabled { cursor: not-allowed; }
    .kp-legend {
      position: absolute;
      top: 4px;
      left: 8px;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 10px;
      color: var(--kp-muted);
      pointer-events: none;
    }
    .kp-legend-item { display: flex; align-items: center; gap: 4px; }
    .kp-legend-dot { width: 8px; height: 8px; border-radius: 50%; }
    .kp-button { cursor: pointer; }
    .kp-button.on {
      border-color: var(--kp-accent, #7c4dff);
      box-shadow: inset 0 0 0 1px var(--kp-accent, #7c4dff),
                  0 0 24px color-mix(in srgb, var(--kp-accent, #7c4dff) 25%, transparent);
    }
    .kp-button.on ha-icon { color: var(--kp-accent, #7c4dff); }
    canvas { touch-action: none; }
  `;
}

if (!customElements.get(TAG)) customElements.define(TAG, KosmoPanel);
window.customCards = window.customCards || [];
if (!window.customCards.find((c) => c.type === TAG)) {
  window.customCards.push({ type: TAG, name: 'Kosmo Panel', description: 'Custom visual panel with live charts and dynamic effects', preview: true });
}