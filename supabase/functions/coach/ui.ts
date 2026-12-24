// In-chat screens for the coach (round 2, MCP Apps): one small HTML page that Claude shows in a sandboxed frame
// under a tool result. It draws whatever the tool sent in structuredContent.view: a chart, today's session card,
// suggestions with Apply buttons, the muscle map, the food plate or the what-if sliders. It talks to the chat only
// through postMessage (JSON-RPC, ext-apps 2026-01-26): it can call this connector's tools and nothing else, and it
// loads nothing from the network. The inner script uses no template strings, so it can sit in this one.
import { CHART, REGIONS, IMAGE } from './musclemap.ts';

export const UI_APP = 'ui://gym-coach/app.html';
export const UI_MUSCLES = 'ui://gym-coach/muscles.html';
export const UI_MIME = 'text/html;profile=mcp-app';

const CSS = `
:root { color-scheme: light dark; --bg: transparent; --fg: #1d2733; --muted: #6b7785; --line: rgba(127,127,127,0.25); --card: rgba(127,127,127,0.08);
  --accent: #2f6fde; --good: #1f8f45; --warn: #d98a00; --bad: #d64532; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
:root.dark { --fg: #e8edf2; --muted: #9aa6b2; --accent: #6ea0ff; --good: #4cc27a; --warn: #f5b74a; --bad: #ff7a66; }
* { box-sizing: border-box; }
body { margin: 0; padding: 12px; color: var(--fg); background: var(--bg); font-size: 14px; line-height: 1.4; }
h2 { font-size: 15px; margin: 0 0 6px; }
.muted { color: var(--muted); } .small { font-size: 12px; } .good { color: var(--good); } .bad { color: var(--bad); }
.card { border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; margin-bottom: 10px; background: var(--card); }
.row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sp { flex: 1; }
button { font: inherit; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: var(--fg); padding: 5px 10px; cursor: pointer; }
button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
button:disabled { opacity: 0.5; cursor: default; }
button.link { border: 0; padding: 2px 4px; color: var(--accent); }
input[type=number] { width: 58px; font: inherit; padding: 3px 4px; border-radius: 6px; border: 1px solid var(--line); background: transparent; color: var(--fg); }
select { font: inherit; padding: 3px; border-radius: 6px; border: 1px solid var(--line); background: transparent; color: var(--fg); max-width: 100%; }
input[type=range] { width: 100%; }
.ex { border-top: 1px solid var(--line); padding: 8px 0; } .ex:first-of-type { border-top: 0; }
.sets { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.set { display: flex; align-items: center; gap: 2px; border: 1px solid var(--line); border-radius: 8px; padding: 2px 4px; }
.big { font-size: 22px; font-weight: 600; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
.tile { border: 1px solid var(--line); border-radius: 10px; padding: 8px; }
svg text { fill: var(--muted); font-size: 10px; }
.legend span { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin: 0 4px 0 10px; vertical-align: -1px; }
.figure .m { fill: transparent; } .figure .m.on { mix-blend-mode: multiply; fill-opacity: 0.85; }
.status { margin-top: 8px; min-height: 18px; }
`;

const SCRIPT = String.raw`
var MAP = window.MUSCLE_MAP || null;
var root = document.getElementById('root');
var nextId = 1, waiting = {}, data = null, lastArgs = null;
function send(msg) { window.parent.postMessage(msg, '*'); }
function request(method, params) {
  var id = nextId++;
  return new Promise(function (ok, no) { waiting[id] = { ok: ok, no: no }; send({ jsonrpc: '2.0', id: id, method: method, params: params || {} }); });
}
function notify(method, params) { send({ jsonrpc: '2.0', method: method, params: params || {} }); }
window.addEventListener('message', function (e) {
  var m = e.data; if (!m || m.jsonrpc !== '2.0') return;
  if (m.id !== undefined && waiting[m.id] && (m.result !== undefined || m.error)) {
    var w = waiting[m.id]; delete waiting[m.id];
    if (m.error) w.no(new Error(m.error.message || 'Error')); else w.ok(m.result); return;
  }
  if (m.method === 'ui/notifications/tool-input') { lastArgs = (m.params && m.params.arguments) || null; }
  if (m.method === 'ui/notifications/tool-result') { var r = m.params || {}; if (r.structuredContent) { data = r.structuredContent; draw(); } else { msgOnly(textOf(r)); } }
  if (m.method === 'ui/notifications/host-context-changed') theme(m.params);
  else if (m.id !== undefined && m.method) send({ jsonrpc: '2.0', id: m.id, result: {} }); // ping and other host requests
});
function theme(ctx) { if (ctx && ctx.theme) document.documentElement.className = ctx.theme === 'dark' ? 'dark' : ''; }
function textOf(r) { var c = (r && r.content) || []; for (var i = 0; i < c.length; i++) if (c[i].type === 'text') return c[i].text; return ''; }
function resize() { notify('ui/notifications/size-changed', { height: Math.ceil(document.documentElement.scrollHeight) }); }
new ResizeObserver(resize).observe(document.body);
request('ui/initialize', { appInfo: { name: 'gym-coach', version: '1.0.0' }, appCapabilities: {}, protocolVersion: '2026-01-26' })
  .then(function (r) { theme(r && r.hostContext); notify('ui/notifications/initialized', {}); }, function () { notify('ui/notifications/initialized', {}); });

// --------------------------------------------------------------- helpers
function h(tag, attrs, kids) {
  var el = document.createElement(tag);
  for (var k in (attrs || {})) { var v = attrs[k]; if (v === null || v === undefined || v === false) continue;
    if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v); else if (k === 'text') el.textContent = v; else el.setAttribute(k, v === true ? '' : v); }
  (kids || []).forEach(function (c) { if (c === null || c === undefined || c === false) return; el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c); });
  return el;
}
function svg(tag, attrs, kids) {
  var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (var k in (attrs || {})) if (attrs[k] !== null && attrs[k] !== undefined) { if (k === 'text') el.textContent = attrs[k]; else el.setAttribute(k, attrs[k]); }
  (kids || []).forEach(function (c) { if (c) el.appendChild(c); });
  return el;
}
function msgOnly(t) { root.innerHTML = ''; root.appendChild(h('p', { class: 'muted', text: t || 'Nothing to show.' })); }
function status(el, t, cls) { el.textContent = t; el.className = 'status small ' + (cls || 'muted'); }
function call(name, args) {
  return request('tools/call', { name: name, arguments: args }).then(function (r) {
    if (r && r.isError) throw new Error(textOf(r) || 'Could not do it'); return r;
  });
}
function say(text) { return request('ui/message', { role: 'user', content: [{ type: 'text', text: text }] }).catch(function () {}); }
function fmtDate(d) { var p = d.split('-'); return Number(p[2]) + '/' + Number(p[1]); }
function r1(x) { return Math.round(x * 10) / 10; }

// --------------------------------------------------------------- chart
function lineChart(s) {
  var pts = (s.pts || []).filter(function (p) { return p.v !== null && p.v !== undefined; });
  var W = 560, H = 170, L = 38, R = 8, T = 10, B = 22;
  if (pts.length < 2) return h('p', { class: 'muted small', text: 'Not enough data yet for ' + s.label + '.' });
  var xs = pts.map(function (p) { return Date.parse(p.d); }), vs = pts.map(function (p) { return p.v; });
  if (s.target !== null && s.target !== undefined) vs = vs.concat([s.target]);
  var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, vs), y1 = Math.max.apply(null, vs);
  var pad = (y1 - y0) * 0.1 || 1; y0 -= pad; y1 += pad;
  var X = function (t) { return L + (W - L - R) * (t - x0) / ((x1 - x0) || 1); };
  var Y = function (v) { return T + (H - T - B) * (1 - (v - y0) / ((y1 - y0) || 1)); };
  var g = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', role: 'img', 'aria-label': s.label });
  for (var i = 0; i <= 3; i++) { var v = y0 + (y1 - y0) * i / 3, y = Y(v);
    g.appendChild(svg('line', { x1: L, x2: W - R, y1: y, y2: y, stroke: 'currentColor', 'stroke-opacity': 0.12 }));
    g.appendChild(svg('text', { x: L - 4, y: y + 3, 'text-anchor': 'end', text: String(Math.round(v * 10) / 10) })); }
  [pts[0], pts[Math.floor(pts.length / 2)], pts[pts.length - 1]].forEach(function (p, i) {
    g.appendChild(svg('text', { x: X(Date.parse(p.d)), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === 2 ? 'end' : 'middle', text: fmtDate(p.d) })); });
  if (s.target !== null && s.target !== undefined) g.appendChild(svg('line', { x1: L, x2: W - R, y1: Y(s.target), y2: Y(s.target), stroke: 'var(--warn)', 'stroke-dasharray': '4 3' }));
  var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + X(Date.parse(p.d)).toFixed(1) + ' ' + Y(p.v).toFixed(1); }).join(' ');
  if (s.bars) pts.forEach(function (p) { var x = X(Date.parse(p.d)); g.appendChild(svg('rect', { x: x - 3, y: Y(p.v), width: 6, height: Math.max(1, H - B - Y(p.v)), fill: 'var(--accent)', 'fill-opacity': 0.55, rx: 1 })); });
  else g.appendChild(svg('path', { d: d, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  if (!s.bars) pts.forEach(function (p) { g.appendChild(svg('circle', { cx: X(Date.parse(p.d)), cy: Y(p.v), r: 2.2, fill: 'var(--accent)' }, [svg('title', { text: fmtDate(p.d) + ': ' + p.v + (s.unit ? ' ' + s.unit : '') })])); });
  var first = pts[0].v, last = pts[pts.length - 1].v, ch = last - first;
  return h('div', { class: 'card' }, [
    h('div', { class: 'row' }, [h('h2', { text: s.label }), h('span', { class: 'sp' }), h('span', { class: 'big', text: last + (s.unit ? ' ' + s.unit : '') })]),
    h('p', { class: 'muted small', style: 'margin:0 0 4px' , text: (ch >= 0 ? '+' : '') + r1(ch) + (s.unit ? ' ' + s.unit : '') + ' since ' + fmtDate(pts[0].d) + (s.target !== null && s.target !== undefined ? ' · dashed line: target ' + s.target : '') }),
    g,
  ]);
}
function drawChart() {
  root.appendChild(h('div', {}, (data.series || []).map(lineChart)));
  if (data.note) root.appendChild(h('p', { class: 'muted small', text: data.note }));
}

// --------------------------------------------------------------- session card
function drawSession() {
  var ex = data.exercises.map(function (e) { return { id: e.id, name: e.name, why: e.why, sets: e.plan.map(function (p) { return { w: p.w, r: p.r }; }), swaps: e.swaps || [], off: false }; });
  var st = h('div', { class: 'status small' });
  function render() {
    var box = h('div', { class: 'card' }, [
      h('div', { class: 'row' }, [h('h2', { text: data.day + ' session' }), h('span', { class: 'sp' }), h('span', { class: 'muted small', text: data.date })]),
      data.adjust ? h('p', { class: 'small', style: 'margin:0 0 4px', text: 'Recovery: ' + data.adjust }) : null,
      data.skipped && data.skipped.length ? h('p', { class: 'small bad', style: 'margin:0 0 4px', text: 'Left out for an injury: ' + data.skipped.join(', ') }) : null,
    ]);
    ex.forEach(function (e, i) {
      var row = h('div', { class: 'ex', style: e.off ? 'opacity:0.45' : '' }, [
        h('div', { class: 'row' }, [
          h('strong', { text: e.name }), h('span', { class: 'sp' }),
          i > 0 ? h('button', { class: 'link', title: 'Move up', onclick: function () { var t = ex[i - 1]; ex[i - 1] = e; ex[i] = t; render(); } }, ['↑']) : null,
          h('button', { class: 'link', onclick: function () { e.off = !e.off; render(); } }, [e.off ? 'Keep' : 'Skip']),
        ]),
        e.why ? h('div', { class: 'muted small', text: e.why }) : null,
      ]);
      if (!e.off) {
        var sets = h('div', { class: 'sets' });
        e.sets.forEach(function (s, k) {
          var w = h('input', { type: 'number', step: '0.5', min: '0', value: s.w, 'aria-label': e.name + ' set ' + (k + 1) + ' kg', oninput: function (ev) { s.w = Number(ev.target.value); } });
          var r = h('input', { type: 'number', step: '1', min: '1', max: '50', value: s.r, style: 'width:44px', 'aria-label': e.name + ' set ' + (k + 1) + ' reps', oninput: function (ev) { s.r = Math.round(Number(ev.target.value)); } });
          sets.appendChild(h('span', { class: 'set' }, [w, h('span', { class: 'muted', text: '×' }), r]));
        });
        sets.appendChild(h('button', { class: 'link', title: 'Add a set', onclick: function () { var l = e.sets[e.sets.length - 1] || { w: 0, r: 8 }; e.sets.push({ w: l.w, r: l.r }); render(); } }, ['+ set']));
        if (e.sets.length > 1) sets.appendChild(h('button', { class: 'link', title: 'Remove a set', onclick: function () { e.sets.pop(); render(); } }, ['− set']));
        row.appendChild(sets);
        if (e.swaps.length) {
          var sel = h('select', { 'aria-label': 'Swap ' + e.name, onchange: function (ev) { var o = e.swaps.find(function (x) { return x.id === ev.target.value; }); if (!o) return;
            e.swaps = e.swaps.filter(function (x) { return x.id !== o.id; }).concat([{ id: e.id, name: e.name }]); e.id = o.id; e.name = o.name; e.why = 'Swapped in the chat'; render(); } },
            [h('option', { value: '', text: 'Swap for…' })].concat(e.swaps.map(function (o) { return h('option', { value: o.id, text: o.name }); })));
          row.appendChild(h('div', { style: 'margin-top:4px' }, [sel]));
        }
      }
      box.appendChild(row);
    });
    var sendBtn = h('button', { class: 'primary', onclick: function () {
      sendBtn.disabled = true; status(st, 'Sending…');
      var out = ex.filter(function (e) { return !e.off; }).map(function (e) { return { id: e.id, sets: e.sets }; });
      call('send_session', { day: data.dayType, date: data.date, exercises: out, from_screen: true }).then(function () {
        status(st, 'Sent. Open Train in the app: the plan is there, with a switch to use it.', 'good');
        say('I sent the edited ' + data.day + ' session to the app.');
      }, function (err) { sendBtn.disabled = false; status(st, err.message, 'bad'); });
    } }, ['Send to the app']);
    box.appendChild(h('div', { class: 'row', style: 'margin-top:8px' }, [sendBtn]));
    box.appendChild(st);
    root.innerHTML = ''; root.appendChild(box); resize();
  }
  render();
}

// --------------------------------------------------------------- suggestions
function drawSuggestions() {
  var box = h('div', { class: 'card' }, [h('h2', { text: 'Coach suggestions' })]);
  if (!data.items.length) box.appendChild(h('p', { class: 'muted small', text: 'Nothing waiting.' }));
  data.items.forEach(function (p) {
    var st = h('div', { class: 'status small' });
    var row = h('div', { class: 'ex' }, [h('strong', { text: p.summary }), p.reason ? h('div', { class: 'muted small', text: p.reason }) : null]);
    if (p.status === 'pending') {
      var a = h('button', { class: 'primary', onclick: function () { go('apply'); } }, ['Apply']);
      var d = h('button', { onclick: function () { go('dismiss'); } }, ['Dismiss']);
      function go(action) {
        a.disabled = d.disabled = true; status(st, '…');
        call('decide_suggestion', { id: p.id, action: action }).then(function () {
          status(st, action === 'apply' ? 'Approved: the app applies it the next time you open it.' : 'Dismissed.', 'good');
          say((action === 'apply' ? 'I approved: ' : 'I dismissed: ') + p.summary);
        }, function (err) { a.disabled = d.disabled = false; status(st, err.message, 'bad'); });
      }
      row.appendChild(h('div', { class: 'row', style: 'margin-top:6px' }, [a, d]));
    } else row.appendChild(h('div', { class: 'muted small', text: 'Status: ' + p.status + (p.fail_reason ? ' (' + p.fail_reason + ')' : '') }));
    row.appendChild(st); box.appendChild(row);
  });
  root.appendChild(box);
}

// --------------------------------------------------------------- muscle map
function drawMuscles() {
  if (!MAP) { msgOnly('The muscle chart is missing.'); return; }
  var vals = data.values || {}, labels = data.labels || {};
  var maxV = 0; for (var k in vals) if (vals[k] !== null) maxV = Math.max(maxV, Math.abs(vals[k]));
  var colour = function (v) {
    if (v === null || v === undefined) return null;
    if (data.mode === 'recovery') return v >= 90 ? 'var(--good)' : v >= 70 ? 'var(--warn)' : 'var(--bad)';
    if (data.mode === 'strength') return v > 0.01 ? 'var(--good)' : v < -0.005 ? 'var(--bad)' : 'var(--warn)';
    return 'var(--accent)';
  };
  var op = function (v) { return data.mode === 'sets' ? 0.25 + 0.7 * Math.min(1, Math.abs(v) / (maxV || 1)) : 0.85; };
  var read = h('p', { class: 'small', text: 'Tap a muscle.' });
  var g = svg('svg', { class: 'figure', viewBox: '0 0 ' + MAP.w + ' ' + MAP.h, width: '100%', role: 'img', 'aria-label': data.title });
  g.appendChild(svg('image', { href: MAP.img, width: MAP.w, height: MAP.h }));
  MAP.regions.forEach(function (r) {
    var v = vals[r[0]], c = colour(v);
    var p = svg('path', { d: r[1], class: 'm' + (c ? ' on' : ''), style: c ? 'fill:' + c + ';fill-opacity:' + op(v) : '' }, [svg('title', { text: (labels[r[0]] || r[0]) + ': ' + fmtVal(v) })]);
    p.addEventListener('click', function () { read.textContent = (labels[r[0]] || r[0]) + ': ' + fmtVal(v); });
    g.appendChild(p);
  });
  function fmtVal(v) { if (v === null || v === undefined) return 'no data'; if (data.mode === 'recovery') return Math.round(v) + '% recovered'; if (data.mode === 'strength') return (v > 0 ? '+' : '') + r1(v * 100) + '% in 4 weeks'; return r1(v) + ' sets this week'; }
  var legend = data.mode === 'recovery' ? 'green 90%+ · amber 70-89% · red under 70%' : data.mode === 'strength' ? 'green stronger · amber about the same · red weaker' : 'darker = more sets';
  root.appendChild(h('div', { class: 'card' }, [h('h2', { text: data.title }), g, h('p', { class: 'muted small', text: legend }), read]));
}

// --------------------------------------------------------------- food plate
function drawPlate() {
  var box = h('div', { class: 'card' }, [
    h('h2', { text: 'Close today\'s gap' }),
    h('div', { class: 'tiles' }, [
      h('div', { class: 'tile' }, [h('div', { class: 'muted small', text: 'Calories left' }), h('div', { class: 'big', text: Math.round(data.gap.kcal) })]),
      h('div', { class: 'tile' }, [h('div', { class: 'muted small', text: 'Protein left' }), h('div', { class: 'big', text: Math.round(data.gap.protein) + ' g' })]),
      h('div', { class: 'tile' }, [h('div', { class: 'muted small', text: 'This plate' }), h('div', { class: 'big', text: Math.round(data.total.kcal) + ' kcal' }), h('div', { class: 'small muted', text: Math.round(data.total.protein) + ' g protein' })]),
    ]),
  ]);
  if (!data.items.length) box.appendChild(h('p', { class: 'muted small', text: data.note || 'Nothing needed.' }));
  var buttons = [];
  data.items.forEach(function (f) {
    var st = h('span', { class: 'small muted' });
    var b = h('button', { onclick: function () { logOne(f, b, st); } }, ['Log']);
    buttons.push({ f: f, b: b, st: st });
    box.appendChild(h('div', { class: 'ex row' }, [h('div', {}, [h('strong', { text: f.name }), h('div', { class: 'muted small', text: f.grams + ' g · ' + Math.round(f.kcal) + ' kcal · ' + r1(f.protein) + ' g protein · ' + f.meal })]), h('span', { class: 'sp' }), st, b]));
  });
  function logOne(f, b, st) {
    b.disabled = true; st.textContent = '…';
    return call('log_food', { name: f.name, grams: f.grams, kcal: f.kcal, protein: f.protein, net_carbs: f.net_carbs, fat: f.fat, meal: f.meal })
      .then(function () { st.textContent = 'Logged'; st.className = 'small good'; }, function (e) { b.disabled = false; st.textContent = e.message; st.className = 'small bad'; });
  }
  if (data.items.length > 1) box.appendChild(h('div', { class: 'row', style: 'margin-top:8px' }, [h('button', { class: 'primary', onclick: function (ev) {
    ev.target.disabled = true; var chain = Promise.resolve();
    buttons.forEach(function (x) { if (!x.b.disabled) chain = chain.then(function () { return logOne(x.f, x.b, x.st); }); });
    chain.then(function () { say('I logged the food plate.'); });
  } }, ['Log all'])]));
  if (data.note && data.items.length) box.appendChild(h('p', { class: 'muted small', text: data.note }));
  root.appendChild(box);
}

// --------------------------------------------------------------- what-if
function drawWhatIf() {
  var m = data.model, e = data.energy, goal = data.sleepGoal || 8;
  var st = { sleep: goal, score: 70, alcohol: 0, off: 2, debt: 0, kcal: 0, weeks: 8 };
  if (data.now) for (var k in data.now) if (data.now[k] !== null && data.now[k] !== undefined) st[k] = data.now[k];
  var out = h('div', { class: 'tiles' });
  var box = h('div', { class: 'card' }, [h('h2', { text: 'What if…' })]);
  function slider(key, label, min, max, step, fmt) {
    var val = h('strong', { text: fmt(st[key]) });
    var inp = h('input', { type: 'range', min: min, max: max, step: step, value: st[key], 'aria-label': label, oninput: function (ev) { st[key] = Number(ev.target.value); val.textContent = fmt(st[key]); calc(); } });
    box.appendChild(h('div', { style: 'margin:6px 0' }, [h('div', { class: 'row small' }, [h('span', { text: label }), h('span', { class: 'sp' }), val]), inp]));
  }
  if (m) {
    slider('sleep', 'Sleep last night', 4, 10, 0.25, function (v) { return v + ' h'; });
    slider('score', 'Recovery score', 0, 100, 1, function (v) { return String(v); });
    slider('debt', 'Sleep debt', 0, 10, 0.5, function (v) { return v + ' h'; });
    slider('off', 'Days since the last session', 1, 4, 1, function (v) { return v + (v === 4 ? '+' : ''); });
    slider('alcohol', 'Alcohol last night', 0, 1, 1, function (v) { return v ? 'yes' : 'no'; });
  }
  if (e) {
    slider('kcal', 'Calories per day vs now', -750, 750, 50, function (v) { return (v > 0 ? '+' : '') + v + ' kcal'; });
    slider('weeks', 'For', 1, 16, 1, function (v) { return v + ' weeks'; });
  }
  box.appendChild(out);
  box.appendChild(h('p', { class: 'muted small', text: data.note || '' }));
  function calc() {
    out.innerHTML = '';
    if (m) {
      var x = { score: st.score, sleep: st.sleep - goal, debt: st.debt, alcohol: st.alcohol, off: st.off, fresh: m.coef.fresh ? m.coef.fresh.mean : null };
      var tot = 0; for (var k in m.coef) { if (x[k] === null || x[k] === undefined) continue; tot += m.coef[k].b * (x[k] - m.coef[k].mean); }
      out.appendChild(h('div', { class: 'tile' }, [h('div', { class: 'muted small', text: 'Strength that day' }), h('div', { class: 'big ' + (tot >= 0 ? 'good' : 'bad'), text: (tot >= 0 ? '+' : '') + r1(tot) + '%' }), h('div', { class: 'muted small', text: '±' + r1(m.sd) + '% typical miss, from ' + m.n + ' sessions' })]));
    }
    if (e) {
      var kg = st.kcal * 7 * st.weeks / e.kcalPerKg;
      out.appendChild(h('div', { class: 'tile' }, [h('div', { class: 'muted small', text: 'Weight change' }), h('div', { class: 'big', text: (kg >= 0 ? '+' : '') + r1(kg) + ' kg' }),
        h('div', { class: 'muted small', text: (e.weightKg ? 'to about ' + r1(e.weightKg + kg) + ' kg, ' : '') + 'at ' + e.kcalPerKg + ' kcal per kg' })]));
      if (e.targetKcal) out.appendChild(h('div', { class: 'tile' }, [h('div', { class: 'muted small', text: 'Daily target' }), h('div', { class: 'big', text: (e.targetKcal + st.kcal) + ' kcal' }), h('div', { class: 'muted small', text: e.maintenance ? 'maintenance about ' + e.maintenance : '' })]));
    }
    resize();
  }
  calc();
  root.appendChild(box);
}

function draw() {
  root.innerHTML = '';
  try {
    if (data.view === 'chart') drawChart(); else if (data.view === 'session') drawSession(); else if (data.view === 'suggestions') drawSuggestions();
    else if (data.view === 'muscles') drawMuscles(); else if (data.view === 'plate') drawPlate(); else if (data.view === 'whatif') drawWhatIf();
    else msgOnly('');
  } catch (err) { msgOnly('Could not draw this: ' + err.message); }
  resize();
}
`;

const page = (extra = '') => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${CSS}</style></head><body><div id="root"><p class="muted small">Loading…</p></div>${extra}<script>${SCRIPT}</script></body></html>`;

/** The page for charts, the session card, suggestions, the food plate and what-if. */
export const APP_HTML = page();
/** The same page with the app's muscle chart (picture and outlines) built in. */
export const MUSCLES_HTML = page(`<script>window.MUSCLE_MAP = ${JSON.stringify({ w: CHART.width, h: CHART.height, regions: REGIONS, img: IMAGE })};</script>`);
