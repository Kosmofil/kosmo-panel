import { LitElement, html, css } from 'lit';
import Chart from 'chart.js/auto';
import './editor.js';

const TAG = 'kosmo-panel';

// Глобальный кэш точек, переживающий пересоздание элемента (фикс "пропадают данные").
// Ключ: `${entity}::${period}`. Не растёт бесконечно — ограничиваемся points/MAX_POINTS.
const CACHE = window.__kosmoPanelCache ??= {};

const PERIODS = {
  live: { label: 'Живой (скользящий)', ms: null },
  '1h': { label: 'Час', ms: 3600e3 },
  '24h': { label: 'Сутки', ms: 86400e3 },
  '7d': { label: 'Неделя', ms: 7 * 86400e3 },
};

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
          ${this.config.widgets.map((w) => this._renderWidget(w))}
        </div>
      </ha-card>
    `;
  }

  _renderWidget(w) {
    switch (w.type) {
      case 'sensor': return this._renderSensor(w);
      case 'chart':  return this._renderChart(w);
      case 'button': return this._renderButton(w);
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

  _renderChart(w) {
    const safeId = `kp-chart-${w.entity.replace(/\./g, '_')}`;
    return html`
      <div class="kp-widget kp-chart" style="--span:${w.span || 1}" @mousemove=${this._onMouseMove}>
        <div class="kp-widget-head">
          <span>${w.name || w.entity}</span>
          <span class="kp-period-tag">${PERIODS[w.period || 'live'].label}</span>
        </div>
        <div class="kp-chart-box">
          <canvas id=${safeId}></canvas>
          <div class="kp-chart-hint">Зажмите ЛКМ и тяните — зум · двойной клик — сброс</div>
        </div>
      </div>
    `;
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
    this.config.widgets
      .filter((w) => w.type === 'chart')
      .forEach((w) => {
        const safeId = `kp-chart-${w.entity.replace(/\./g, '_')}`;
        const canvas = this.renderRoot.querySelector(`#${safeId}`);
        if (!canvas) return;

        const existing = this._charts[w.entity];
        if (existing && existing.canvas !== canvas) {
          existing.destroy();
          this._charts[w.entity] = null;
        }
        if (!this._charts[w.entity]) {
          this._charts[w.entity] = this._createChart(canvas, w);
        }

        // Живой режим: пушим текущее состояние по интервалу.
        if ((w.period || 'live') === 'live') {
          const s = this.hass?.states[w.entity];
          const value = s ? parseFloat(s.state) : NaN;
          if (isNaN(value)) return;
          const intervalMs = (w.interval || 5) * 1000;
          const now = Date.now();
          if (!this._lastPush[w.entity] || now - this._lastPush[w.entity] >= intervalMs) {
            this._lastPush[w.entity] = now;
            this._pushLive(w, value, now);
          }
        }
      });
  }

  _pushLive(w, value, now) {
    const chart = this._charts[w.entity];
    const maxPoints = w.points || 60;
    const key = `${w.entity}::live`;
    const buf = (CACHE[key] ??= { period: 'live', points: [] });
    buf.points.push({ t: now, v: value });
    if (buf.points.length > maxPoints) buf.points.shift();
    chart.data.labels = buf.points.map((p) => new Date(p.t).toLocaleTimeString());
    chart.data.datasets[0].data = buf.points.map((p) => p.v);
    chart.update('none');
  }

  _createChart(canvas, w) {
    const color = w.color || this.config.accent;
    const chart = new Chart(canvas, {
      type: 'line',
      data: { labels: [], datasets: [{ data: [], borderColor: color, backgroundColor: color + '33', fill: true, tension: 0.4, pointRadius: 0, borderWidth: 2 }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        // ВАЖНО: расширяем events, иначе brush-zoom не ловит mousedown/mouseup/dblclick.
        events: ['mousemove', 'mouseout', 'click', 'dblclick', 'mousedown', 'mouseup', 'touchstart', 'touchmove', 'touchend'],
        scales: {
          x: { display: true, grid: { display: false }, ticks: { color: 'rgba(255,255,255,0.4)', font: { size: 9 }, maxTicksLimit: 6 } },
          y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: 'rgba(255,255,255,0.45)', font: { size: 10 } } },
        },
        plugins: { legend: { display: false }, tooltip: { enabled: true } },
      },
      plugins: [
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
            const e = args.event; const b = chart._brush; const area = chart.chartArea; if (!area) return;
            if (e.type === 'mousedown' && e.native?.button === 0 && e.x >= area.left && e.x <= area.right && e.y >= area.top && e.y <= area.bottom) {
              b.active = true; b.x0 = e.x; b.x1 = e.x; args.changed = true;
            } else if (e.type === 'mousemove' && b.active) { b.x1 = e.x; args.changed = true;
            } else if (e.type === 'mouseup' && b.active) {
              b.active = false;
              const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1); if (x1 - x0 < 5) return;
              const xs = chart.scales.x;
              chart.options.scales.x.min = Math.max(0, Math.floor(xs.getValueForPixel(x0)));
              chart.options.scales.x.max = Math.min(chart.data.labels.length - 1, Math.ceil(xs.getValueForPixel(x1)));
              chart.update('none'); args.changed = true;
            } else if (e.type === 'dblclick') {
              delete chart.options.scales.x.min; delete chart.options.scales.x.max; chart.update('none'); args.changed = true;
            }
          } },
      ],
    });

    // Заполняем график существующими данными (чтобы пережить remount) или тянем историю.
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
        chart.update('none');
      }
      return;
    }
    // Не live: тянем историю из recorder.
    const pts = await this._loadHistory(w.entity, period);
    chart.data.labels = pts.map((p) => new Date(p.t).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
    chart.data.datasets[0].data = pts.map((p) => p.v);
    chart.update('none');
  }

  // Загрузка истории. Для коротких периодов — REST /api/history/period с даунсэмплингом.
  // Для недели — WebSocket statistics (часовые mean), чтобы не тянуть сырьё и не грузить память.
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
        return rows.map((r) => ({ t: new Date(r.start).getTime(), v: Number(r.mean) }))
                   .filter((p) => !isNaN(p.v));
      } catch { /* fallback на history ниже */ }
    }

    try {
      const q = new URLSearchParams({
        filter_entity_id: entity,
        end_time: end.toISOString(),
        minimal_response: '1',
        no_attributes: '1',
      });
      const resp = await this.hass.callApi('get', `history/period/${start.toISOString()}?${q}`);
      const rows = resp?.[0] || [];
      const parsed = rows.map((r) => ({ t: new Date(r.last_changed).getTime(), v: parseFloat(r.state) }))
                         .filter((p) => !isNaN(p.v));
      // Даунсэмплинг: рисуем не больше MAX_POINTS, иначе тяжёлый ответ за сутки/неделю.
      if (parsed.length <= MAX_POINTS) return parsed;
      const step = parsed.length / MAX_POINTS;
      const out = [];
      for (let i = 0; i < parsed.length; i += step) out.push(parsed[Math.floor(i)]);
      return out;
    } catch {
      return [];
    }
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
    .kp-chart { grid-column:span var(--span,1); }
    .kp-widget-head { display:flex; align-items:center; gap:8px; color:var(--kp-muted); font-size:13px; margin-bottom:10px; }
    .kp-period-tag { margin-left:auto; font-size:10px; padding:2px 8px; border-radius:999px; border:1px solid var(--kp-border); color:var(--kp-muted); }
    ha-icon { --mdc-icon-size:18px; color:var(--kp-muted); }
    .kp-value { font-size:30px; font-weight:700; }
    .kp-unit { font-size:14px; color:var(--kp-muted); margin-left:4px; }
    .kp-state { font-size:15px; color:var(--kp-muted); text-transform:capitalize; }
    .kp-chart-box { position:relative; height:140px; }
    .kp-chart-hint { position:absolute; bottom:4px; right:8px; font-size:10px; color:var(--kp-muted); opacity:0; transition:opacity .2s; pointer-events:none; }
    .kp-chart:hover .kp-chart-hint { opacity:1; }
    .kp-button { cursor:pointer; }
    .kp-button.on { border-color:var(--kp-accent,#7c4dff); box-shadow:inset 0 0 0 1px var(--kp-accent,#7c4dff),0 0 24px rgba(124,77,255,.25); }
    .kp-button.on ha-icon { color:var(--kp-accent,#7c4dff); }
  `;
}

if (!customElements.get(TAG)) customElements.define(TAG, KosmoPanel);

window.customCards = window.customCards || [];
if (!window.customCards.find((c) => c.type === TAG)) {
  window.customCards.push({ type: TAG, name: 'Kosmo Panel', description: 'Custom visual panel with live charts and dynamic effects', preview: true });
}