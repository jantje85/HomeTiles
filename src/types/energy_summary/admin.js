  // Energy summary tile (types/energy_summary): today's energy and costs from
  // one Home Assistant entity, its tap opening an Energy source per day.
  const ENERGY_SUMMARY_DEFAULT_COST_SOURCE = 'grid_total_cost';

  function loadEnergySummaryFields(tab, data) {
    const entityEl = document.getElementById(tab + '_energy_summary_entity');
    if (entityEl) entityEl.value = data?.sensor_entity || data?.energy_summary_entity || '';
    const costEl = document.getElementById(tab + '_energy_summary_cost_source');
    if (costEl) costEl.value = data?.energy_summary_cost_source || data?.flow_entities || ENERGY_SUMMARY_DEFAULT_COST_SOURCE;
    const cardEl = document.getElementById(tab + '_energy_summary_show_card');
    if (cardEl) {
      cardEl.checked = data && Object.prototype.hasOwnProperty.call(data, 'energy_summary_show_card')
        ? data.energy_summary_show_card !== false && data.energy_summary_show_card !== '0'
        : Number(data?.sensor_display_mode) !== 1;
    }
  }

  function saveEnergySummaryFields(tab, formData) {
    const entity = document.getElementById(tab + '_energy_summary_entity')?.value || '';
    formData.append('energy_summary_entity', entity);
    formData.append('sensor_entity', entity);
    formData.append('energy_summary_cost_source',
      document.getElementById(tab + '_energy_summary_cost_source')?.value || ENERGY_SUMMARY_DEFAULT_COST_SOURCE);
    formData.append('energy_summary_show_card',
      document.getElementById(tab + '_energy_summary_show_card')?.checked === false ? '0' : '1');
  }

  function resetEnergySummaryFields(tab) {
    const entityEl = document.getElementById(tab + '_energy_summary_entity');
    if (entityEl) entityEl.value = '';
    const costEl = document.getElementById(tab + '_energy_summary_cost_source');
    if (costEl) costEl.value = ENERGY_SUMMARY_DEFAULT_COST_SOURCE;
    const cardEl = document.getElementById(tab + '_energy_summary_show_card');
    if (cardEl) cardEl.checked = true;
  }

  // ---- The preview: the panel's model and places (types/energy_summary
  // summary_model.h, renderer.cpp) ----

  const ENERGY_SUMMARY_MISSING = '\u2013';

  // One group of exactly n comma-separated fields: an empty field is a value
  // Home Assistant does not have (null), anything but a number makes the
  // whole text invalid (undefined).
  function energySummaryGroup(text, n) {
    const fields = text.split(',');
    if (fields.length !== n) return undefined;
    const values = fields.map(field => field === '' ? null
      : /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(field) && field.length < 32 ? Math.fround(Number(field)) : undefined);
    return values.some(value => value === undefined || (value !== null && !Number.isFinite(value))) ? undefined : values;
  }

  function energySummaryParse(text) {
    text = String(text ?? '').trim();
    if (text.length > 255) return null;
    const groups = text.split('|');
    if (groups.length !== 4 || groups[0] !== 'v1') return null;
    const came = energySummaryGroup(groups[1], 3), went = energySummaryGroup(groups[2], 4);
    const money = energySummaryGroup(groups[3], 4);
    if (!came || !went || !money) return null;
    return {came, went, bought: money[0], sold: money[1], market: money[2], saved: money[3]};
  }

  // printf's rounding, like the panel: an exact half goes to the even digit
  // (1.25 is "1.2"; toFixed gives "1.3"). A float times 1000 is still exact.
  function energySummaryFixed(value, decimals) {
    const step = Math.pow(10, decimals), scaled = Math.fround(value) * step, low = Math.floor(scaled);
    return ((scaled - low === 0.5 ? low + (low & 1) : Math.round(scaled)) / step).toFixed(decimals);
  }

  function energySummaryEur(value, decimals, plus = false) {
    if (value === null) return ENERGY_SUMMARY_MISSING;
    let v = Math.fround(value);
    if (Math.abs(v) < Math.fround(0.5 * Math.pow(10, -decimals))) v = 0;
    return (v < 0 ? '-' : plus && v > 0 ? '+' : '') + '\u20ac' + energySummaryFixed(Math.abs(v), decimals);
  }

  // Every figure as the panel writes it; an unavailable text shows dashes.
  function energySummaryFigures(text) {
    const s = energySummaryParse(text) ||
      {came: [null, null, null], went: [null, null, null, null], bought: null, sold: null, market: null, saved: null};
    const column = values => {
      const sum = values.reduce((total, value) => Math.fround(total + (value ?? 0)), 0);
      return {any: values.some(value => value !== null), sum: energySummaryFixed(sum, 1), rows: values.map(value => ({
        value: value === null ? ENERGY_SUMMARY_MISSING : energySummaryFixed(value, 1),
        share: value === null || !(sum > 0) ? 0 : Math.round(Math.fround(value / sum) * 100),
        known: value !== null
      }))};
    };
    const grid = s.came[2];
    return {
      came: column(s.came), went: column(s.went),
      net: energySummaryEur(s.bought === null || s.sold === null ? null : Math.fround(s.bought - s.sold), 2),
      bought: energySummaryEur(s.bought, 2), sold: energySummaryEur(s.sold, 2, true),
      paid: energySummaryEur(s.bought === null || grid === null || grid <= Math.fround(0.005) ? null : Math.fround(s.bought / grid), 3),
      market: energySummaryEur(s.market, 3), saved: energySummaryEur(s.saved, 2),
      soldGood: s.sold !== null && s.sold > 0.004, savedGood: s.saved !== null && s.saved > 0.004
    };
  }

  // The places in panel pixels of a tile width x height, inside its padding.
  function energySummaryLayout(tileW, tileH) {
    const L = ENERGY_SUMMARY_LAYOUT;
    const width = Math.round(tileW) - 2 * L.padH, height = Math.round(tileH) - 2 * L.padV;
    const colW = Math.trunc((width - 2 * L.gap) * 10 / 32);
    const headH = L.line16 + L.space8;
    const moneyTop = headH + L.line40 + L.space6;
    return {width, height, colW, moneyW: width - 2 * L.gap - 2 * colW, x1: colW + L.gap, x2: 2 * (colW + L.gap), headH,
      rowH: Math.max(L.line20 + 8, Math.trunc((height - 2 * headH) / 4)), totalY: height - L.line16,
      moneyTop, moneyLine: Math.trunc((height - moneyTop) / 4)};
  }

  function energySummaryHtml(text, tileW, tileH, light) {
    const T = ENERGY_SUMMARY_I18N, L = ENERGY_SUMMARY_LAYOUT, l = energySummaryLayout(tileW, tileH);
    const figures = energySummaryFigures(text);
    const main = 'var(--pv-text, #fff)', second = 'var(--pv-text-secondary, #d8dee9)', good = '#43A047';
    const muted = light ? '#6E6E6E' : '#8C8C8C';
    let html = '';
    const label = (size, color, x, y, w, align, value) => {
      const line = L['line' + size];
      html += '<div style="position:absolute;left:' + (L.padH + x) + 'px;top:' + (L.padV + y) + 'px;width:' + Math.max(1, w) +
        'px;height:' + line + 'px;line-height:' + line + 'px;font-size:' + size + 'px;text-align:' + align + ';color:' + color +
        ';white-space:pre;overflow:hidden;text-overflow:ellipsis">' + escapeHtml(value) + '</div>';
    };
    const barH = Math.max(3, L.space4);
    const bar = (x, y, w, color, opacity) => {
      html += '<div style="position:absolute;left:' + (L.padH + x) + 'px;top:' + (L.padV + y) + 'px;width:' + w + 'px;height:' + barH +
        'px;border-radius:' + Math.trunc(barH / 2) + 'px;background:' + color + ';opacity:' + opacity + '"></div>';
    };
    const column = (x, title, names, colors, side) => {
      const w = l.colW, pctW = Math.max(40, Math.trunc(w / 6)), valueW = Math.trunc(w * 3 / 10);
      label(16, second, x, 0, w, 'left', title);
      side.rows.forEach((row, i) => {
        const top = l.headH + i * l.rowH;
        label(20, main, x, top, w - valueW - pctW - 6, 'left', names[i]);
        label(20, main, x + w - pctW - valueW, top, valueW, 'right', row.value);
        label(16, second, x + w - pctW, top + Math.trunc((L.line20 - L.line16) / 2), pctW, 'right', row.known ? row.share + '%' : '');
        bar(x, top + L.line20 + 2, w, second, 0.2);
        bar(x, top + L.line20 + 2, Math.max(0, Math.trunc(w * row.share / 100)), colors[i], 1);
      });
      label(16, second, x, l.totalY, w, 'left', T.total + '  ' + (side.any ? side.sum + ' kWh' : ENERGY_SUMMARY_MISSING));
    };
    column(0, T.cameFrom, [T.solar, T.battery, T.grid], ['#EF9F27', '#1D9E75', '#378ADD'], figures.came);
    column(l.x1, T.wentTo, [T.house, T.heatPump, T.battery, T.gridSold], ['#7F77DD', '#D85A30', '#1D9E75', '#378ADD'], figures.went);
    label(16, second, l.x2, 0, l.moneyW, 'left', T.costToday);
    label(40, main, l.x2, l.headH - L.space4, l.moneyW, 'left', figures.net);
    const money = [
      [T.bought, figures.came.rows[2].value + ' kWh  ' + figures.bought, main],
      [T.sold, figures.went.rows[3].value + ' kWh  ' + figures.sold, figures.soldGood ? good : main],
      [T.paid, figures.paid, main],
      [T.saved, figures.saved, figures.savedGood ? good : main]
    ];
    money.forEach(([name, value, color], i) => {
      const y = l.moneyTop + i * l.moneyLine, w = Math.trunc(l.moneyW * (i === 3 ? 2 : 3) / 5);
      label(16, second, l.x2, y, l.moneyW - w, 'left', name);
      label(16, color, l.x2 + l.moneyW - w, y, w, 'right', value);
      if (i === 2) label(16, muted, l.x2 + l.moneyW - w, y + L.line16, w, 'right', T.market + ' ' + figures.market);
    });
    return html;
  }

  // Draws the tile in panel pixels, scaled like the rest of the preview.
  function applyEnergySummaryPreview(el, tile, meta) {
    if (!el || typeof ENERGY_SUMMARY_LAYOUT === 'undefined') return;
    el.querySelectorAll(':scope > .tile-icon, :scope > .tile-title, :scope > .tile-value, :scope > .energy-summary-preview')
      .forEach(node => node.remove());
    const rootStyle = getComputedStyle(el.isConnected ? el : document.documentElement);
    const css = name => parseFloat(rootStyle.getPropertyValue(name)) || 0;
    const scale = css('--radius-preview-scale') || 0.5, gap = css('--preview-gap');
    const extent = (span, cell, shown) => (cell > 0 ? Math.max(1, Number(span) || 1) * (cell + gap) - gap : shown) / scale;
    const width = extent(tile?.span_w, css('--preview-cell-w'), el.offsetWidth);
    const height = extent(tile?.span_h, css('--preview-cell-h'), el.offsetHeight);
    const onCard = Number(tile?.sensor_display_mode) !== 1;
    el.classList.toggle('energy-summary-no-card', !onCard);
    if (!onCard) el.style.setProperty('--tile-border-tint', 'transparent');
    // -3px: from the card's edge, under the editor's border (.tile).
    el.insertAdjacentHTML('afterbegin', '<div class="energy-summary-preview" style="position:absolute;left:-3px;top:-3px;width:' +
      width.toFixed(2) + 'px;height:' + height.toFixed(2) + 'px;transform:scale(' + scale + ');transform-origin:0 0;' +
      'pointer-events:none">' + energySummaryHtml(meta?.values?.[tile?.sensor_entity || ''], width, height, panelLight()) + '</div>');
  }
