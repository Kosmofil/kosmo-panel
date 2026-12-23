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

function seriesColor(series, index, accent) {
  if (series.color) return series.color;
  return index === 0 ? accent : PALETTE[(index - 1) % PALETTE.length];
}

function toNumber(state) {
  if (state == null) return NaN;
  const n = parseFloat(state);
  if (!isNaN(n)) return n;
  if (state === 'on') return 1;
  if (state === 'off') return 0;
  return NaN;
}

function applyZoom(chart, b) {
  if (!chart?.canvas?.isConnected) return;
  const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
  if (x1 - x0 < 5) return;
  const xs = chart.scales.x;
  chart.options.scales.x.min = Math.max(0, Math.floor(xs.getValueForPixel(x0)));
  chart.options.scales.x.max = Math.min(chart.data.labels.length - 1, Math.ceil(xs.getValueForPixel(x1)));
  chart.update('none');
  
  // Принудительно перерисовать карточку чтобы кнопка сброса зума стала активной
  const panel = chart.canvas.closest('kosmo-panel');
  if (panel) panel.requestUpdate();
}

function safeUpdate(chart) {
  if (chart?.canvas?.isConnected) chart.update('none');
}

class KosmoPanel extends LitElement {
  static properties = {
    hass: { attribute: false },
    config: { attribute: false },
  };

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
      widgets: [],
      ...config,
    };
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    Object.values(this._charts).forEach((c) => c?.destroy());
    this._charts = {};
    this._lastPush = {};
  }

  updated(changed) {
    if (changed.has('hass') || changed.has('config')) {
      this._updateCharts();
    }
  }

  render() {
    if (!this.config) return html``;
    return html`
      <ha-card style="--kp-accent:${this.config.accent}">
        <div class="kp-header">
          <span class="kp-dot"></span>
          <span class="kp-title">${this.config.title}</span>
        </div>
        <div class="kp-grid" style="--cols:${this.config.columns}">
          ${this.config.widgets.map((w, i) => this._renderWidget(w, i))}
        </div>
      </ha-card>
    `;
  }

  _renderWidget(w, i) {
    switch (w.type) {
      case 'sensor':    return this._renderSensor(w);
      case 'chart':     return this._renderChart(w, i);
      case 'multichart':return this._renderMultichart(w, i);
      case 'button':    return this._renderButton(w);
      default: return html`<div class="kp-widget" @mousemove=${this._onMouseMove}>unknown: ${w.type}</div>`;
    }
  }

  _renderSensor(w) {
    const s = this.hass?.states[w.entity];
    const value = s ? s.state : '—';
    const unit = s?.attributes?.unit_of_measurement || '';
    const icon = s?.attributes?.icon;
    return html`
      <div class="kp-widget kp-sensor" @mousemove=${this._onMouseMove}>
        <div class="kp-widget-head">
          ${icon ? html`<ha-icon icon=${icon}></ha-icon>` : ''}
          <span>${w.name || w.entity}</span>
        </div>
        <div class="kp-value">${value}<span class="kp-unit">${unit}</span></div>
      </div>
    `;
  }

  _renderChart(w, i) {
    const safeId = `kp-chart-${i}`;
    const zoomed = this._charts[i]?.options?.scales?.x?.min !== undefined;
    const isFullWidth = w.span === 0;
    return html`
      <div class="kp-widget kp-chart ${isFullWidth ? 'kp-chart-full' : ''}" 
           style="${isFullWidth ? '' : `--span:${w.span || 1}`}" 
           @mousemove=${this._onMouseMove}>
        <div class="kp-widget-head">
          <span>${w.name || w.entity}</span>
          <span class="kp-period-tag">${PERIODS[w.period || 'live'].label}</span>
        </div>
        <div class="kp-chart-box">
          <canvas id=${safeId}></canvas>
          <div class="kp-chart-hint">Зажмите и тяните — зум</div>
          <button class="kp-zoom-reset ${zoomed ? 'active' : ''}" 
                  @click=${() => this._resetZoom(i)} 
                  ?disabled=${!zoomed}>Сбросить зум</button>
        </div>
      </div>
    `;
  }

  _renderMultichart(w, i) {
    const safeId = `kp-mchart-${i}`;
    const series = w.series || [];
    const zoomed = this._charts[i]?.options?.scales?.x?.min !== undefined;
    const isFullWidth = w.span === 0;
    return html`
      <div class="kp-widget kp-chart ${isFullWidth ? 'kp-chart-full' : ''}" 
           style="${isFullWidth ? '' : `--span:${w.span || 1}`}" 
           @mousemove=${this._onMouseMove}>
        <div class="kp-widget-head">
          <span>${w.name || 'Мульти-график'}</span>
          <span class="kp-period-tag">${PERIODS[w.period || 'live'].label}</span>
        </div>
        <div class="kp-chart-box kp-chart-box--multi">
          <canvas id=${safeId}></canvas>
          <div class="kp-chart-hint">Зажмите и тяните — зум</div>
          <button class="kp-zoom-reset ${zoomed ? 'active' : ''}" 
                  @click=${() => this._resetZoom(i)} 
                  ?disabled=${!zoomed}>Сбросить зум</button>
          ${series.length > 1 ? html`
            <div class="kp-legend">
              ${series.map((s, j) => html`
                <span class="kp-legend-item">
                  <span class="kp-legend-dot" style="background:${seriesColor(s, j, this.config.accent)}"></span>
                  ${s.name || s.entity}
                </span>
              `)}
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  _resetZoom(i) {
    const chart = this._charts[i];
    if (!chart) return;
    delete chart.options.scales.x.min;
    delete chart.options.scales.x.max;
    safeUpdate(chart);
    this.requestUpdate();
  }

  _renderButton(w) {
    const s = this.hass?.states[w.entity];
    const isOn = s?.state === 'on';
    const icon = s?.attributes?.icon;
    return html`
      <div class="kp-widget kp-button ${isOn ? 'on' : ''}"
           @click=${() => this._toggle(w.entity)}
           @mousemove=${this._onMouseMove}>
        <div class="kp-widget-head">
          ${icon ? html`<ha-icon icon=${icon}></ha-icon>` : ''}
          <span>${w.name || w.entity}</span>
        </div>
        <div class="kp-state">${s ? s.state : '—'}</div>
      </div>
    `;
  }

  _toggle(entity) {
    const [domain] = entity.split('.');
    const service = ['light', 'switch', 'fan', 'input_boolean'].includes(domain)
      ? 'toggle' : 'turn_on';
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
    }
    if ((w.period || 'live') === 'live') {
      const s = this.hass?.states[w.entity];
      const value = s ? toNumber(s.state) : NaN;
      if (isNaN(value)) return;
      const intervalMs = (w.interval || 5) * 1000;
      const now = Date.now();
      if (!this._lastPush[w.entity] || now - this._lastPush[w.entity] >= intervalMs) {
        this._lastPush[w.entity] = now;
        this._pushLive(w, i, value, now);
      }
    }
  }

  _pushLive(w, i, value, now) {
    const chart = this._charts[i];
    if (!chart) return;
    const maxPoints = w.points || 60;
    const key = `${w.entity}::live`;
    const buf = (CACHE[key] ??= { period: 'live', points: [] });
    buf.points.push({ t: now, v: value });
    if (buf.points.length > maxPoints) buf.points.shift();
    chart.data.labels = buf.points.map((p) => new Date(p.t).toLocaleTimeString());
    chart.data.datasets[0].data = buf.points.map((p) => p.v);
    safeUpdate(chart);
  }

  _createChart(canvas, w) {
    const color = w.color || this.config.accent;
    const chart = new Chart(canvas, {
      type: 'line',
      data: {
        labels: [],
        datasets: [{ data: [], borderColor: color, backgroundColor: color + '33',
                     fill: true, tension: 0.4, pointRadius: 0, borderWidth: 2 }],
      },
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
    }
    if ((w.period || 'live') === 'live') {
      const intervalMs = (w.interval || 5) * 1000;
      const now = Date.now();
      const series = w.series || [];
      let anyPushed = false;
      series.forEach((s) => {
        const sv = this.hass?.states[s.entity];
        const v = sv ? toNumber(sv.state) : NaN;
        if (isNaN(v)) return;
        if (!this._lastPush[s.entity] || now - this._lastPush[s.entity] >= intervalMs) {
          this._lastPush[s.entity] = now;
          this._pushMultichartLive(w, s, v, now);
          anyPushed = true;
        }
      });
      if (anyPushed) {
        const chart = this._charts[i];
        const allTimes = new Set();
        series.forEach((s) => {
          const buf = CACHE[`${s.entity}::live`];
          if (buf?.points?.length) buf.points.forEach((p) => allTimes.add(p.t));
        });
        const times = [...allTimes].sort((a, b) => a - b);
        chart.data.labels = times.map((t) => new Date(t).toLocaleTimeString());
        chart.data.datasets.forEach((ds, j) => {
          const buf = CACHE[`${series[j].entity}::live`];
          const map = new Map((buf?.points || []).map((p) => [p.t, p.v]));
          ds.data = times.map((t) => (map.has(t) ? map.get(t) : null));
        });
        safeUpdate(chart);
      }
    }
  }

  _pushMultichartLive(w, s, value, now) {
    const maxPoints = w.points || 60;
    const key = `${s.entity}::live`;
    const buf = (CACHE[key] ??= { period: 'live', points: [] });
    buf.points.push({ t: now, v: value });
    if (buf.points.length > maxPoints) buf.points.shift();
  }

  _createMultichart(canvas, w) {
    const series = w.series || [];
    const datasets = series.map((s, j) => {
      const color = seriesColor(s, j, this.config.accent);
      return {
        label: s.name || s.entity,
        data: [],
        borderColor: color,
        backgroundColor: color + '33',
        fill: false,
        tension: 0.4,
        pointRadius: 0,
        borderWidth: 2,
        spanGaps: true,
      };
    });
    const chart = new Chart(canvas, {
      type: 'line',
      data: { labels: [], datasets },
      options: this._chartOptions(),
      plugins: this._chartPlugins(),
    });
    this._hydrateMultichart(chart, w);
    return chart;
  }

  async _hydrateMultichart(chart, w) {
    const period = w.period || 'live';
    const series = w.series || [];
    if (period === 'live') {
      const allTimes = new Set();
      series.forEach((s) => {
        const buf = CACHE[`${s.entity}::live`];
        if (buf?.points?.length) buf.points.forEach((p) => allTimes.add(p.t));
      });
      const times = [...allTimes].sort((a, b) => a - b);
      if (times.length === 0) return;
      chart.data.labels = times.map((t) => new Date(t).toLocaleTimeString());
      chart.data.datasets.forEach((ds, j) => {
        const buf = CACHE[`${series[j].entity}::live`];
        const map = new Map((buf?.points || []).map((p) => [p.t, p.v]));
        ds.data = times.map((t) => (map.has(t) ? map.get(t) : null));
      });
      safeUpdate(chart);
      return;
    }
    const allPts = await Promise.all(series.map((s) => this._loadHistory(s.entity, period)));
    if (!chart.canvas?.isConnected) return;
    const timeSet = new Set();
    allPts.forEach((pts) => pts.forEach((p) => timeSet.add(p.t)));
    const times = [...timeSet].sort((a, b) => a - b);
    chart.data.labels = times.map((t) => this._fmtTime(t, period));
    chart.data.datasets.forEach((ds, j) => {
      const pts = allPts[j] || [];
      const map = new Map(pts.map((p) => [p.t, p.v]));
      ds.data = times.map((t) => (map.has(t) ? map.get(t) : null));
    });
    safeUpdate(chart);
  }

  _chartOptions() {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      events: ['mousemove','mouseout','click','dblclick','mousedown','mouseup','touchstart','touchmove','touchend'],
      scales: {
        x: { display: true, grid: { display: false }, ticks: { color: 'rgba(255,255,255,0.4)', font: { size: 9 }, maxTicksLimit: 6 } },
        y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: 'rgba(255,255,255,0.45)', font: { size: 10 } } },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: true,
          mode: 'index',
          intersect: false,
          filter: (item) => item.raw !== null && item.raw !== undefined,
        },
      },
    };
  }

  _chartPlugins() {
    return [
      { id: 'glow',
        beforeDatasetDraw(chart, args) { chart.ctx.save(); chart.ctx.shadowColor = args.meta.dataset.options.borderColor; chart.ctx.shadowBlur = 14; },
        afterDatasetDraw(chart) { chart.ctx.restore(); } },
      { id: 'brushZoom',
        afterInit(chart) { chart._brush = { active: false, x0: 0, x1: 0 }; },
        afterDraw(chart) {
          const b = chart._brush; if (!b.active) return;
          const ctx = chart.ctx; const { top, bottom } = chart.chartArea;
          const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
          ctx.save(); ctx.fillStyle = 'rgba(124,77,255,0.18)'; ctx.strokeStyle = 'rgba(124,77,255,0.7)';
          ctx.fillRect(x0, top, x1 - x0, bottom - top); ctx.strokeRect(x0, top, x1 - x0, bottom - top); ctx.restore();
        },
        beforeEvent(chart, args) {
          const e = args.event;
          const b = chart._brush;
          const area = chart.chartArea;
          if (!area) return;

          let x = e.x;
          let y = e.y;
          if (e.type.startsWith('touch') && e.native) {
            const touch = e.native.touches?.[0] || e.native.changedTouches?.[0];
            if (touch) {
              const rect = chart.canvas.getBoundingClientRect();
              x = touch.clientX - rect.left;
              y = touch.clientY - rect.top;
            }
          }

          if (x === undefined || y === undefined) return;

          if (e.type === 'mousedown' && e.native?.button === 0 && x >= area.left && x <= area.right && y >= area.top && y <= area.bottom) {
            b.active = true; b.x0 = x; b.x1 = x; args.changed = true;
          } else if (e.type === 'mousemove' && b.active) {
            b.x1 = x; args.changed = true;
          } else if (e.type === 'mouseup' && b.active) {
            b.active = false;
            applyZoom(chart, b);
            args.changed = true;
          } else if (e.type === 'touchstart' && x >= area.left && x <= area.right && y >= area.top && y <= area.bottom) {
            b.active = true; b.x0 = x; b.x1 = x; args.changed = true;
          } else if (e.type === 'touchmove' && b.active) {
            b.x1 = x; args.changed = true;
          } else if (e.type === 'touchend' && b.active) {
            b.active = false;
            applyZoom(chart, b);
            args.changed = true;
          }
        } },
    ];
  }

  async _loadHistory(entity, period) {
    const MAX_POINTS = 180;
    const end = new Date();
    const start = new Date(end.getTime() - PERIODS[period].ms);
    if (period === '7d') {
      try {
        const res = await this.hass.connection.sendMessagePromise({
          type: 'recorder/statistics_during_period',
          start_time: start.toISOString(),
          end_time: end.toISOString(),
          statistic_id: entity,
          types: ['mean'],
        });
        const rows = res?.[entity] || [];
        const pts = rows.map((r) => ({ t: new Date(r.start).getTime(), v: Number(r.mean) })).filter((p) => !isNaN(p.v));
        if (pts.length) return pts;
      } catch { /* fallthrough */ }
    }
    try {
      const q = new URLSearchParams({ filter_entity_id: entity, end_time: end.toISOString(), minimal_response: '1', no_attributes: '1' });
      const resp = await this.hass.callApi('get', `history/period/${start.toISOString()}?${q}`);
      const rows = resp?.[0] || [];
      const parsed = rows.map((r) => ({ t: new Date(r.last_changed).getTime(), v: toNumber(r.state) })).filter((p) => !isNaN(p.v));
      if (parsed.length <= MAX_POINTS) return parsed;
      const step = parsed.length / MAX_POINTS;
      const out = [];
      for (let i = 0; i < parsed.length; i += step) out.push(parsed[Math.floor(i)]);
      return out;
    } catch { return []; }
  }

  _fmtTime(ts, period) {
    const d = new Date(ts);
    if (period === '7d') return d.toLocaleDateString([], { month: '2-digit', day: '2-digit' });
    return d.toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  static getConfigElement() { return document.createElement('kosmo-panel-editor'); }

  static getStubConfig(hass) {
    const entities = hass?.states ? Object.keys(hass.states) : [];
    const firstSensor = entities.find((e) => e.startsWith('sensor.'));
    return { title: 'Kosmo Panel', columns: 3, widgets: firstSensor ? [{ type: 'sensor', entity: firstSensor, name: 'Датчик' }] : [] };
  }

  getCardSize() { return 4; }

  static styles = css`
    :host { --kp-bg:#0d1117; --kp-card:rgba(255,255,255,0.04); --kp-border:rgba(255,255,255,0.08); --kp-text:#e6edf3; --kp-muted:rgba(230,237,243,0.55); }
    ha-card { background: radial-gradient(1200px 400px at 10% -10%, rgba(124,77,255,0.18), transparent 60%), var(--kp-bg); color: var(--kp-text); border: 1px solid var(--kp-border); border-radius: 20px; padding: 18px; overflow: hidden; }
    .kp-header { display:flex; align-items:center; gap:10px; margin-bottom:16px; font-weight:600; letter-spacing:.3px; }
    .kp-dot { width:10px; height:10px; border-radius:50%; background:var(--kp-accent,#7c4dff); box-shadow:0 0 12px var(--kp-accent,#7c4dff); animation:kp-pulse 2s ease-in-out infinite; }
    @keyframes kp-pulse { 0%,100%{transform:scale(1);opacity:1} 50%{transform:scale(1.35);opacity:.6} }
    .kp-grid { display:grid; grid-template-columns:repeat(var(--cols,3),1fr); gap:12px; }
    .kp-widget { background:var(--kp-card); border:1px solid var(--kp-border); border-radius:16px; padding:16px; backdrop-filter:blur(10px); transition:transform .3s cubic-bezier(.2,.8,.2,1),border-color .3s ease,box-shadow .3s ease; position:relative; overflow:hidden; will-change:transform; }
    .kp-widget::before { content:''; position:absolute; inset:0; background:radial-gradient(400px circle at var(--mx,50%) var(--my,50%), rgba(124,77,255,.14), transparent 60%); opacity:0; transition:opacity .3s ease; pointer-events:none; }
    .kp-widget:hover { transform:translateY(-4px) scale(1.02); border-color:var(--kp-accent,#7c4dff); box-shadow:0 12px 32px rgba(124,77,255,.28),0 0 0 1px rgba(124,77,255,.15) inset; z-index:2; }
    .kp-widget:hover::before { opacity:1; }
    .kp-chart { grid-column: span var(--span, 1); }
    .kp-chart-full { grid-column: 1 / -1 !important; }
    .kp-widget-head { display:flex; align-items:center; gap:8px; color:var(--kp-muted); font-size:13px; margin-bottom:10px; }
    .kp-period-tag { margin-left:auto; font-size:10px; padding:2px 8px; border-radius:999px; border:1px solid var(--kp-border); color:var(--kp-muted); }
    ha-icon { --mdc-icon-size:18px; color:var(--kp-muted); }
    .kp-value { font-size:30px; font-weight:700; }
    .kp-unit { font-size:14px; color:var(--kp-muted); margin-left:4px; }
    .kp-state { font-size:15px; color:var(--kp-muted); text-transform:capitalize; }
    .kp-chart-box { position:relative; height:140px; }
    .kp-chart-box--multi { height:180px; }
    .kp-chart-hint { position:absolute; bottom:4px; right:8px; font-size:10px; color:var(--kp-muted); opacity:0; transition:opacity .2s; pointer-events:none; }
    .kp-chart:hover .kp-chart-hint { opacity:1; }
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
      opacity: 0.4;
      transition: opacity .2s, background .2s, color .2s;
      z-index: 3;
    }
    .kp-zoom-reset:hover { opacity: 0.7; }
    .kp-zoom-reset.active {
      background: var(--kp-accent, #7c4dff);
      color: white;
      opacity: 0.9;
    }
    .kp-zoom-reset.active:hover { opacity: 1; }
    .kp-zoom-reset:disabled { cursor: not-allowed; }
    .kp-legend { position:absolute; top:4px; left:8px; display:flex; flex-wrap:wrap; gap:8px; font-size:10px; color:var(--kp-muted); pointer-events:none; }
    .kp-legend-item { display:flex; align-items:center; gap:4px; }
    .kp-legend-dot { width:8px; height:8px; border-radius:50%; }
    .kp-button { cursor:pointer; }
    .kp-button.on { border-color:var(--kp-accent,#7c4dff); box-shadow:inset 0 0 0 1px var(--kp-accent,#7c4dff),0 0 24px rgba(124,77,255,.25); }
    .kp-button.on ha-icon { color:var(--kp-accent,#7c4dff); }
    canvas { touch-action: none; }
  `;
}

if (!customElements.get(TAG)) customElements.define(TAG, KosmoPanel);

window.customCards = window.customCards || [];
if (!window.customCards.find((c) => c.type === TAG)) {
  window.customCards.push({ type: TAG, name: 'Kosmo Panel', description: 'Custom visual panel with live charts and dynamic effects', preview: true });
}