  // The Sensor graphs and the Energy tile's bars in the preview, from the
  // days the panel keeps (GET /api/tile_graphs), placed by the panel's rules:
  // types/sensor/graph_today.h, graph_gaps.h, tile_renderer.cpp
  // fill_tile_graphs, ui/shared/area_graph.h and types/energy/renderer.cpp
  // energy_bars_draw_cb. Drawn as SVG in panel pixels over the card like the
  // Sensor looks (admin-look.js), the area and the bars in --control-fill, the
  // line and the bars' edges in --icon-shown. The test compares it with the
  // panel's headers: tools/tests/web/test-tile-graph-preview.mjs.
  const TILE_GRAPH_MAX_AGE_MS = 60000;
  let tileGraphData = null;
  let tileGraphFetchedMs = 0;
  let tileGraphFetchInFlight = null;
  let tileGraphClipSeq = 0;

  // ---- A graph's values on its axis ----

  // graph_today::window: which buckets are today's and where they go.
  function tileGraphWindow(count, start, periodS, dayStart, dayEnd) {
    if (!count || !(periodS > 0) || !(dayEnd > dayStart)) return null;
    const slots = Math.ceil((dayEnd - dayStart) / periodS);
    const first = Math.min(count, start < dayStart ? Math.ceil((dayStart - start) / periodS) : 0);
    const lead = Math.trunc((start + first * periodS - dayStart) / periodS);
    return {first, slots, lead: Math.min(slots, Math.max(0, lead))};
  }

  // graph_gaps::fill: a missing bucket joined, or with Gap left empty except
  // in the newest 10 minutes.
  function tileGraphFill(values, periodS, keepGaps) {
    const first = values.findIndex(value => value !== null);
    if (first < 0) return values;
    const join = !keepGaps || periodS < 300;
    const newest = Math.max(0, values.length - Math.trunc(600 / periodS));
    const out = values.slice();
    if (join) out.fill(values[first], 0, first);
    for (let i = first + 1; i < out.length; ++i) {
      if (values[i] !== null) continue;
      let end = i;
      while (end < out.length && values[end] === null) ++end;
      if (join || i >= newest) out.fill(out[i - 1], i, end);
      i = end - 1;
    }
    return out;
  }

  function tileGraphValues(day, mode, clock) {
    let values = (day?.values || []).map(value => Number.isFinite(value) ? value : null);
    if (!values.length) return [];
    const periodS = day.period_minutes > 0 ? Math.round(day.period_minutes * 60) : Math.trunc(86400 / values.length);
    let today = null;
    if ((mode === 15 || mode === 17) && clock?.dayEnd > clock.dayStart) {
      // Without a start the day ends when the panel got it (its age, seconds).
      const start = day.range_start > 0 ? day.range_start : clock.now - (day.age || 0) - values.length * periodS;
      today = tileGraphWindow(values.length, start, periodS, clock.dayStart, clock.dayEnd);
      if (today) values = values.slice(today.first);
      if (!values.length) return [];
    }
    values = tileGraphFill(values, periodS, mode === 16 || mode === 17);
    if (!today) return values;
    const laid = Array(today.slots).fill(null);
    values.slice(0, today.slots - today.lead).forEach((value, i) => { laid[today.lead + i] = value; });
    return laid;
  }

  // One point per four pixels: the mean of each run.
  function tileGraphReduce(values, target) {
    if (target < 2 || values.length <= target) return values;
    return Array.from({length: target}, (_, i) => {
      const from = Math.trunc(i * values.length / target);
      const run = values.slice(from, Math.max(from + 1, Math.trunc((i + 1) * values.length / target)))
        .filter(value => value !== null);
      return run.length ? run.reduce((sum, value) => sum + value, 0) / run.length : null;
    });
  }

  // The line's pieces between gaps as points in the box; a value alone
  // between two gaps draws nothing, like on the panel.
  function tileGraphLines(values, w, h, pad) {
    const known = values.filter(value => value !== null);
    if (values.length < 2 || !known.length) return [];
    let min = Math.min(...known), max = Math.max(...known);
    if (min === max) { min -= 1; max += 1; }
    const lines = [];
    let line = [];
    values.forEach((value, i) => {
      if (value !== null) {
        line.push([w * i / (values.length - 1), pad + (h - 2 * pad) * (max - value) / (max - min)]);
      }
      if (value === null || i === values.length - 1) {
        if (line.length > 1) lines.push(line);
        line = [];
      }
    });
    return lines;
  }

  const tileGraphNum = value => (Math.round(value * 100) / 100).toString();

  function tileGraphLineSvg(day, mode, clock, box, metrics) {
    const values = tileGraphReduce(tileGraphValues(day, mode, clock), box.w > 8 ? Math.trunc(box.w / 4) : 96);
    const lines = tileGraphLines(values, box.w, box.h, metrics.pad);
    if (!lines.length) return '';
    const h = tileGraphNum(box.h), id = 'tileGraphClip' + (++tileGraphClipSeq);
    // Only the lower corners are round (area_graph::round_bottom_corners).
    let body = `<clipPath id="${id}"><rect y="${tileGraphNum(-box.r)}" width="${tileGraphNum(box.w)}" ` +
      `height="${tileGraphNum(box.h + box.r)}" rx="${tileGraphNum(box.r)}"/></clipPath><g clip-path="url(#${id})">`;
    const path = line => line.map(([x, y], i) => `${i ? 'L' : 'M'}${tileGraphNum(x)} ${tileGraphNum(y)}`).join('');
    for (const line of lines) {
      body += `<path d="${path(line)}V${h}H${tileGraphNum(line[0][0])}Z" style="fill:var(--control-fill, rgba(255,255,255,0.12))"/>`;
    }
    for (const line of lines) {
      body += `<path d="${path(line)}" style="stroke:var(--icon-shown, currentColor)" fill="none" ` +
        `stroke-width="${metrics.line}" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    return body + '</g>';
  }

  // ---- The Energy tile's bars ----

  // Mode 2 shows the whole day, 3 the daylight hours the panel sends, else
  // 06:00-20:00 (bar_hours.h).
  function tileGraphBarHours(mode, data) {
    if (mode !== 3) return [0, 23];
    const hours = data?.daylight;
    return Array.isArray(hours) && hours.length === 2 && hours[0] >= 0 && hours[0] <= hours[1] && hours[1] <= 23
      ? hours : [6, 19];
  }

  function tileGraphBarsSvg(values, [first, last], box, metrics) {
    const {edge, room, inset} = metrics;
    const slots = last - first + 1;
    const left = room, width = Math.round(box.w) - 2 * room, top = inset, height = Math.round(box.h) - inset - room;
    if (!Array.isArray(values) || width < slots || height < 4) return '';
    const known = hour => Number.isFinite(values[hour]);
    let newest = 23;
    while (newest >= 0 && !known(newest)) --newest;
    let max = 0, min = 0;
    for (let hour = first; hour <= last; ++hour) {
      if (known(hour)) { max = Math.max(max, values[hour]); min = Math.min(min, values[hour]); }
    }
    const span = max - min;
    const zero = span > 0.0001 ? top + Math.round(max / span * height) : top + height;
    const barW = Math.max(2, Math.floor(width / slots * 0.62));
    let body = '';
    const rect = (x, y, h, mark) => {
      body += `<rect x="${x}" y="${y}" width="${barW}" height="${h}" style="fill:` +
        (mark ? 'var(--icon-shown, currentColor)' : 'var(--control-fill, rgba(255,255,255,0.12))') + '"/>';
    };
    for (let hour = first; hour <= last; ++hour) {
      if (!known(hour)) continue;
      const value = values[hour];
      const x = left + Math.round((hour - first) * (width - barW) / (slots > 1 ? slots - 1 : 1));
      if (Math.abs(value) < 0.0001) {
        rect(x, zero - edge >= top ? zero - edge : zero, edge, true);
        continue;
      }
      const h = Math.max(2, edge, Math.round(Math.abs(value) / span * height));
      const y = value > 0 ? zero - h : zero;
      rect(x, y, h, hour === newest);
      if (hour !== newest) rect(x, value > 0 ? y : y + h - edge, edge, true);
    }
    return body;
  }

  // ---- The tile ----

  // The graph's data on the tile element (applyCompactSensorPreview). A
  // resize preview's layout names no entity: the tile keeps its own.
  function setTileGraphData(el, type, mode, layout, shown) {
    if (!el?.dataset) return;
    if (!shown) {
      delete el.dataset.graphMode;
      return;
    }
    el.dataset.graphMode = String(Number(mode));
    el.dataset.graphType = String(Number(type));
    el.dataset.graphSpan = String(Number(layout?.span_w) || 1);
    if (layout?.sensor_entity !== undefined) el.dataset.graphEntity = String(layout.sensor_entity || '').toLowerCase();
  }

  // The tile's width in whole panel pixels, which decides how many points the
  // line has; the browser's own measure is a fraction off. A tile shown at
  // another size than its cells keeps the measure.
  function tileGraphPanelWidth(measured, span, sizes) {
    const exact = Math.round(Number(span) * (sizes.cell + sizes.gap) - sizes.gap);
    return Math.abs(exact - measured) < 2 ? exact : measured;
  }

  // Panel pixels: the line's room above and below, its width, a bar's edge,
  // the bars' room at the sides and the bottom, the box's inset, a cell's
  // width and the gap between cells (web_admin_styles.cpp).
  const TILE_GRAPH_METRICS = [8, 3, 2, 8, 6, 0, 0];
  function tileGraphMetrics() {
    if (typeof document === 'undefined') {
      const [pad, line, edge, room, inset, cell, gap] = TILE_GRAPH_METRICS;
      return {pad, line, edge, room, inset, cell, gap};
    }
    const raw = String(getComputedStyle(document.documentElement).getPropertyValue('--tile-graph-metrics')).trim();
    const parts = raw.split(/\s+/).map(Number);
    const [pad, line, edge, room, inset, cell, gap] =
      parts.length === 7 && parts.every(Number.isFinite) ? parts : TILE_GRAPH_METRICS;
    return {pad, line, edge, room, inset, cell, gap};
  }

  function renderTileGraphPreview(el) {
    if (!el?.querySelector || !el.dataset) return;
    let svg = el.querySelector(':scope > .tile-graph-svg');
    const mode = Number(el.dataset.graphMode) || 0, entity = el.dataset.graphEntity || '';
    if (!mode) {
      svg?.remove();
      return;
    }
    refreshTileGraphData();
    const root = (name, fallback) => {
      const value = typeof document === 'undefined' ? NaN
        : parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
      return Number.isFinite(value) ? value : fallback;
    };
    const scale = root('--radius-preview-scale', 1) || 1;
    const metrics = tileGraphMetrics(), inset = metrics.inset;
    const W = tileGraphPanelWidth(el.offsetWidth / scale, el.dataset.graphSpan, metrics), H = el.offsetHeight / scale;
    const top = root('--climate-slots-top', 78 * scale) / scale;
    const box = {x: inset, y: top, w: W - 2 * inset, h: H - inset - top};
    box.r = Math.max(0, Math.min(root('--tile-radius-device', 31) - inset, box.w / 2, box.h / 2));
    let body = '';
    if (box.w > 8 && box.h > 8) {
      body = el.dataset.graphType === '14'
        ? tileGraphBarsSvg(tileGraphData?.energy?.[entity], tileGraphBarHours(mode, tileGraphData), box, metrics)
        : tileGraphLineSvg(tileGraphData?.graphs?.[entity], mode, tileGraphData?.clock, box, metrics);
    }
    if (!body) {
      svg?.remove();
      return;
    }
    if (!svg) {
      el.insertAdjacentHTML('afterbegin', '<svg class="tile-graph-svg" aria-hidden="true"></svg>');
      svg = el.querySelector(':scope > .tile-graph-svg');
    }
    svg.setAttribute('viewBox', `0 0 ${tileGraphNum(W)} ${tileGraphNum(H)}`);
    svg.innerHTML = `<g transform="translate(${tileGraphNum(box.x)} ${tileGraphNum(box.y)})">${body}</g>`;
  }

  // Asks for the days at most once a minute, only while a tile shows one, and
  // draws every graph again when they arrive. A failed answer keeps the old.
  function refreshTileGraphData() {
    if (typeof fetch !== 'function' || typeof document === 'undefined' || tileGraphFetchInFlight) return;
    if (tileGraphFetchedMs && Date.now() - tileGraphFetchedMs < TILE_GRAPH_MAX_AGE_MS) return;
    tileGraphFetchedMs = Date.now();
    const lower = map => Object.fromEntries(Object.entries(map || {}).map(([id, value]) => [id.toLowerCase(), value]));
    tileGraphFetchInFlight = fetch('/api/tile_graphs')
      .then(response => {
        if (!response.ok) throw new Error('Tile graphs HTTP ' + response.status);
        return response.json();
      })
      .then(raw => {
        tileGraphData = {clock: {now: raw.now, dayStart: raw.day_start, dayEnd: raw.day_end}, daylight: raw.daylight,
          graphs: lower(raw.graphs), energy: lower(raw.energy)};
        document.querySelectorAll('.tile[data-graph-mode]').forEach(renderTileGraphPreview);
      })
      .catch(() => {})
      .finally(() => { tileGraphFetchInFlight = null; });
  }
