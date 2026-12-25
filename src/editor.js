import { LitElement, html, css } from 'lit';

const fireEvent = (node, type, detail) =>
  node.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));

class KosmoPanelEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  setConfig(config) {
    this._config = { columns: 3, accent: '#7c4dff', bgColor: '#0d1117', glowColor: '#7c4dff', widgets: [], ...config };
  }

  _update(patch) {
    this._config = { ...this._config, ...patch };
    fireEvent(this, 'config-changed', { config: this._config });
  }

  _updateWidget(i, patch) {
    const widgets = this._config.widgets.map((w, idx) => (idx === i ? { ...w, ...patch } : w));
    this._update({ widgets });
  }

  _addWidget() {
    this._update({ widgets: [...this._config.widgets, { type: 'sensor', entity: '', name: '' }] });
  }

  _removeWidget(i) {
    this._update({ widgets: this._config.widgets.filter((_, idx) => idx !== i) });
  }

  _seriesDefaultColor(j) {
    const palette = ['#7c4dff', '#00e5ff', '#ff6d00', '#00e676', '#ff1744', '#ffea00', '#d500f9'];
    return palette[j % palette.length];
  }

  _addSeries(i) {
    const widgets = this._config.widgets.map((w, idx) => {
      if (idx !== i) return w;
      const series = [...(w.series || []), { entity: '', name: '', color: '' }];
      return { ...w, series };
    });
    this._update({ widgets });
  }

  _removeSeries(i, j) {
    const widgets = this._config.widgets.map((w, idx) => {
      if (idx !== i) return w;
      const series = (w.series || []).filter((_, idx2) => idx2 !== j);
      return { ...w, series };
    });
    this._update({ widgets });
  }

  _updateSeries(i, j, patch) {
    const widgets = this._config.widgets.map((w, idx) => {
      if (idx !== i) return w;
      const series = (w.series || []).map((s, idx2) => idx2 === j ? { ...s, ...patch } : s);
      return { ...w, series };
    });
    this._update({ widgets });
  }

  render() {
    if (!this._config) return html``;
    const entities = this.hass ? Object.keys(this.hass.states).sort() : [];
    return html`
      <div class="editor">
        <h3>Панель</h3>
        <div class="row">
          <label>Название панели
            <input type="text" .value=${this._config.title || ''}
              @input=${(e) => this._update({ title: e.target.value })} />
          </label>
          <label>Колонки
            <select .value=${String(this._config.columns ?? 3)} @change=${(e) => this._update({ columns: parseInt(e.target.value) || 3 })}>
              <option value="1">1</option>
              <option value="2">2</option>
              <option value="3">3</option>
              <option value="4">4</option>
              <option value="5">5</option>
              <option value="6">6</option>
            </select>
          </label>
        </div>
        <div class="row">
          <label>Акцентный цвет
            <input type="color" .value=${this._config.accent || '#7c4dff'}
              @input=${(e) => this._update({ accent: e.target.value })} />
          </label>
          <label>Цвет фона
            <input type="color" .value=${this._config.bgColor || '#0d1117'}
              @input=${(e) => this._update({ bgColor: e.target.value })} />
          </label>
          <label>Цвет свечения
            <input type="color" .value=${this._config.glowColor || '#7c4dff'}
              @input=${(e) => this._update({ glowColor: e.target.value })} />
          </label>
        </div>

        <h3>Виджеты</h3>
        <datalist id="kp-entities">
          ${entities.map((e) => html`<option value=${e}></option>`)}
        </datalist>
        ${this._config.widgets.map((w, i) => this._renderWidget(w, i))}
        <button class="add" @click=${this._addWidget}>+ Добавить виджет</button>
      </div>
    `;
  }

  _renderWidget(w, i) {
    return html`
      <div class="widget-box">
        <div class="row">
          <label>Тип
            <select .value=${w.type} @change=${(e) => this._updateWidget(i, { type: e.target.value })}>
              <option value="sensor">sensor</option>
              <option value="chart">chart</option>
              <option value="multichart">multichart</option>
              <option value="button">button</option>
            </select>
          </label>
          <label>Объект (entity)
            <input type="text" list="kp-entities" .value=${w.entity || ''}
              @input=${(e) => this._updateWidget(i, { entity: e.target.value })} />
          </label>
          <label>Название виджета
            <input type="text" .value=${w.name || ''}
              @input=${(e) => this._updateWidget(i, { name: e.target.value })} />
          </label>
          <button class="del" title="Удалить" @click=${() => this._removeWidget(i)}>✕</button>
        </div>

        ${w.type === 'chart' ? html`
          <div class="row">
            <label>Ширина (span)
              <select .value=${String(w.span ?? 1)} @change=${(e) => this._updateWidget(i, { span: parseInt(e.target.value) || 1 })}>
                <option value="0">На всю ширину</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4</option>
                <option value="5">5</option>
                <option value="6">6</option>
              </select>
            </label>
            <label>Период
              <select .value=${w.period || 'live'} @change=${(e) => this._updateWidget(i, { period: e.target.value })}>
                <option value="live">Живой (скользящий)</option>
                <option value="1h">Час</option>
                <option value="24h">Сутки</option>
                <option value="7d">Неделя</option>
              </select>
            </label>
            <label>Интервал, сек
              <input type="number" min="1" .value=${String(w.interval ?? 5)}
                @input=${(e) => this._updateWidget(i, { interval: parseInt(e.target.value) || 5 })} />
            </label>
            <label>Точек
              <input type="number" min="10" .value=${String(w.points ?? 60)}
                @input=${(e) => this._updateWidget(i, { points: parseInt(e.target.value) || 60 })} />
            </label>
            <label>Цвет линии
              <input type="color" .value=${w.color || this._config.accent || '#7c4dff'}
                @input=${(e) => this._updateWidget(i, { color: e.target.value })} />
            </label>
          </div>
        ` : ''}

        ${w.type === 'multichart' ? html`
          <div class="row">
            <label>Ширина (span)
              <select .value=${String(w.span ?? 2)} @change=${(e) => this._updateWidget(i, { span: parseInt(e.target.value) || 2 })}>
                <option value="0">На всю ширину</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4</option>
                <option value="5">5</option>
                <option value="6">6</option>
              </select>
            </label>
            <label>Период
              <select .value=${w.period || 'live'} @change=${(e) => this._updateWidget(i, { period: e.target.value })}>
                <option value="live">Живой (скользящий)</option>
                <option value="1h">Час</option>
                <option value="24h">Сутки</option>
                <option value="7d">Неделя</option>
              </select>
            </label>
            <label>Интервал, сек
              <input type="number" min="1" .value=${String(w.interval ?? 10)}
                @input=${(e) => this._updateWidget(i, { interval: parseInt(e.target.value) || 10 })} />
            </label>
            <label>Точек
              <input type="number" min="10" .value=${String(w.points ?? 60)}
                @input=${(e) => this._updateWidget(i, { points: parseInt(e.target.value) || 60 })} />
            </label>
          </div>
          <h4>Серии</h4>
          ${(w.series || []).map((s, j) => html`
            <div class="series-box">
              <div class="row">
                <label>Объект (entity)
                  <input type="text" list="kp-entities" .value=${s.entity || ''}
                    @input=${(e) => this._updateSeries(i, j, { entity: e.target.value })} />
                </label>
                <label>Название серии
                  <input type="text" .value=${s.name || ''}
                    @input=${(e) => this._updateSeries(i, j, { name: e.target.value })} />
                </label>
                <label>Цвет
                  <input type="color" .value=${s.color || this._seriesDefaultColor(j)}
                    @input=${(e) => this._updateSeries(i, j, { color: e.target.value })} />
                </label>
                <button class="del" title="Удалить серию" @click=${() => this._removeSeries(i, j)}>✕</button>
              </div>
            </div>
          `)}
          <button class="add" @click=${() => this._addSeries(i)}>+ Добавить серию</button>
        ` : ''}
      </div>
    `;
  }

  static styles = css`
    :host { display: block; padding: 8px; color: var(--primary-text-color); }
    h3 { margin: 12px 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: .5px; opacity: .7; }
    h4 { margin: 12px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .5px; opacity: .7; }
    .row { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 8px; align-items: flex-end; }
    label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; flex: 1; min-width: 120px; }
    input, select {
      padding: 8px; border-radius: 8px; border: 1px solid var(--divider-color, #444);
      background: var(--card-background-color, #1c1c1c); color: var(--primary-text-color, #eee);
    }
    input[type='color'] { padding: 2px; height: 38px; }
    .widget-box {
      border: 1px solid var(--divider-color, #333); border-radius: 12px;
      padding: 12px; margin-bottom: 12px; background: rgba(125,125,125,.08);
    }
    .series-box {
      border: 1px solid var(--divider-color, #333);
      border-radius: 10px;
      padding: 10px;
      margin-bottom: 8px;
      background: rgba(125,125,125,0.05);
    }
    .del { background: transparent; border: none; color: #ff6b6b; font-size: 16px; cursor: pointer; padding: 8px; }
    .add {
      width: 100%; padding: 10px; border-radius: 10px; cursor: pointer;
      border: 1px dashed var(--divider-color, #555); background: transparent;
      color: var(--primary-text-color, #eee);
    }
  `;
}

if (!customElements.get('kosmo-panel-editor')) {
  customElements.define('kosmo-panel-editor', KosmoPanelEditor);
}