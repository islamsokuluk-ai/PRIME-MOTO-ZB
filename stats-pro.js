/* PRIME MOTO CRM — расширенная статистика: часы / дни / недели / месяцы,
   свой период, сравнение с прошлым периодом, дни недели, категории, экспорт CSV.
   Читает те же данные (IndexedDB), структуру базы не меняет. */
(() => {
  const DAY = 864e5, WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'], $ = (id) => document.getElementById(id);
  const st = { range: null, custom: null, group: null, metric: 'revenue', sort: 'units', rows: 31, bk: [], all: [] };
  const D = (t, f) => { const d = new Date(t); return f(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), (d.getDay() + 6) % 7); };
  const sod = (t) => D(t, (y, m, d) => new Date(y, m, d).getTime());
  const dm = (t) => new Date(t).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
  const pct = (a, b) => (b ? Math.round((a - b) / b * 100) : a ? 100 : 0);
  const oid = (s) => s.orderId || s.id;

  const G = {
    hour: { name: 'Часы', s: (t) => D(t, (y, m, d, h) => new Date(y, m, d, h).getTime()), n: (t) => t + 36e5, l: (t) => new Date(t).getHours() + ':00', f: (t) => dm(t) + ' ' + new Date(t).getHours() + ':00' },
    day: { name: 'Дни', s: sod, n: (t) => D(t, (y, m, d) => new Date(y, m, d + 1).getTime()), l: dm, f: (t) => dm(t) + ' ' + WD[D(t, (a, b, c, h, w) => w)] },
    week: { name: 'Недели', s: (t) => D(t, (y, m, d, h, w) => new Date(y, m, d - w).getTime()), n: (t) => D(t, (y, m, d) => new Date(y, m, d + 7).getTime()), l: dm, f: (t) => dm(t) + '–' + dm(G.week.n(t) - 1) },
    month: { name: 'Месяцы', s: (t) => D(t, (y, m) => new Date(y, m, 1).getTime()), n: (t) => D(t, (y, m) => new Date(y, m + 1, 1).getTime()), l: (t) => new Date(t).toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' }), f: (t) => new Date(t).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }) }
  };
  const allowed = (d) => [d <= 2 && 'hour', d <= 92 && 'day', d >= 8 && 'week', d >= 25 && 'month'].filter(Boolean);
  const auto = (d) => (d <= 2 ? 'hour' : d <= 62 ? 'day' : d <= 180 ? 'week' : 'month');

  function bounds(range, sales) {
    const now = Date.now();
    if (range === 'custom' && st.custom) return st.custom;
    if (range === 'today') return { from: sod(now), to: now };
    if (range === 'week') return { from: now - 7 * DAY, to: now };
    if (range === 'month') return { from: now - 30 * DAY, to: now };
    const ds = sales.map((s) => s.date).filter(Boolean);
    return { from: sod(ds.length ? Math.min(...ds) : now), to: now };
  }

  function agg(S, E) {
    const n = new Set(S.map(oid)).size, sum = (L, k) => L.reduce((a, x) => a + x[k], 0);
    const revenue = sum(S, 'revenue'), profit = sum(S, 'profit'), opex = sum(E.filter((e) => e.kind !== 'purchase'), 'amount');
    return { revenue, profit, opex, net: profit - opex, count: n, units: sum(S, 'qty'), disc: sum(S, 'discountAmount'), avg: n ? revenue / n : 0 };
  }

  function buckets(S, g, from, to) {
    const m = new Map(), out = [], B = G[g];
    for (let t = B.s(from), i = 0; t <= to && i++ < 4000; t = Math.max(B.s(B.n(t)), t + 1)) { const b = { t, label: B.l(t), full: B.f(t), revenue: 0, profit: 0, o: new Set() }; m.set(t, b); out.push(b); }
    S.forEach((s) => { const b = m.get(B.s(s.date)); if (b) { b.revenue += s.revenue; b.profit += s.profit; b.o.add(oid(s)); } });
    out.forEach((b) => { b.count = b.o.size; b.avg = b.count ? b.revenue / b.count : 0; });
    return out;
  }

  const seg = (k, items, cur) => `<div class="segmented glass sp-seg">${items.map(([v, n]) => `<button type="button" class="seg ${v === cur ? 'active' : ''}" data-sp="${k}" data-v="${v}">${n}</button>`).join('')}</div>`;
  const panel = (title, body, extra = '') => `<div class="panel glass"><div class="panel-head"><h3>${title}</h3>${extra}</div>${body}</div>`;
  const list = (arr, fmt) => { const max = Math.max(...arr.map((a) => a[1]), 1); return arr.length ? `<div class="top-list">${arr.map(([k, v, x]) => `<div class="top-item"><div class="top-main"><div class="top-name">${UI.esc(k)}</div><div class="top-bar"><span style="width:${Math.max(3, v / max * 100)}%"></span></div></div><div class="top-units">${fmt(v, x)}</div></div>`).join('')}</div>` : UI.empty('Нет данных за период', '📊'); };
  const mini = (vals, labels, fmt) => { const mx = Math.max(...vals, 1), top = vals.indexOf(Math.max(...vals)); return `<div class="bars sp-mini">${vals.map((v, i) => `<div class="bar-col" title="${fmt(v)}"><div class="bar ${i === top && v > 0 ? 'sp-top' : ''}" style="height:${Math.max(3, v / mx * 100)}%"></div><span class="bar-label">${labels[i]}</span></div>`).join('')}</div>`; };
  const dist = (S, key, n) => { const a = Array.from({ length: n }, () => ({ rev: 0, o: new Set() })); S.forEach((s) => { const x = a[key(s.date)]; x.rev += s.revenue; x.o.add(oid(s)); }); return a; };

  const OLD = ['statsGrid', 'statsChart', 'statsTop'];
  function mode(pro) {
    OLD.forEach((id) => { const e = $(id); if (e) (e.classList.contains('panel') ? e : e.closest('.panel') || e).classList.toggle('hidden', pro && id !== 'statsGrid' ? true : pro); });
    $('spRoot')?.classList.toggle('hidden', !pro);
  }

  function layout() {
    if ($('spRoot')) return;
    const root = document.createElement('div');
    root.id = 'spRoot';
    $('view-stats').appendChild(root);
    $('statsRange').insertAdjacentHTML('afterend', '<div class="panel glass sp-period" id="spPeriod"><span>📅</span><input type="date" id="spFrom"><span>—</span><input type="date" id="spTo"><button class="btn-primary small" id="spApply" type="button">Показать</button></div>');
    $('spApply').addEventListener('click', () => {
      const a = $('spFrom').value, b = $('spTo').value;
      if (!a || !b) return UI.toast('Выберите обе даты', 'error');
      const from = new Date(a + 'T00:00:00').getTime(), to = new Date(b + 'T00:00:00').getTime() + DAY - 1;
      if (to < from) return UI.toast('Дата «по» раньше даты «с»', 'error');
      st.custom = { from, to };
      document.querySelectorAll('#statsRange .seg').forEach((s) => s.classList.remove('active'));
      Stats.renderStats('custom');
    });
    root.addEventListener('click', (e) => {
      const c = e.target.closest('[data-i]'), b = e.target.closest('[data-sp]');
      if (c) {
        const x = st.bk[+c.dataset.i];
        root.querySelectorAll('.bar-col.sel').forEach((n) => n.classList.remove('sel'));
        c.classList.add('sel');
        $('spInfo').innerHTML = `<b>${x.full}</b>: выручка ${UI.money(x.revenue)} · прибыль ${UI.money(x.profit)} · чеков ${x.count}`;
        return;
      }
      if (!b) return;
      if (b.dataset.sp === 'csv') return csv();
      if (b.dataset.sp === 'more') st.rows += 31; else st[b.dataset.sp] = b.dataset.v;
      Stats.renderStats(st.range);
    });
  }

  function csv() {
    const rows = [['Период', 'Выручка', 'Прибыль', 'Чеков', 'Средний чек'], ...st.all.map((b) => [b.full, b.revenue, b.profit, b.count, Math.round(b.avg)])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.join(';')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `prime-moto-${st.group}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
  }

  async function render(range) {
    layout();
    if (range !== st.range) { st.group = null; st.rows = 31; }
    st.range = range;
    const [products, sales, ex] = await Promise.all([Products.all(), Sales.all(), Finance.all()]);
    const exps = ex.filter(Boolean).map((e) => ({ ...e, date: Sales.toTimestamp(e.date), amount: Number(e.amount) || 0 }));
    const { from, to } = bounds(range, sales), len = to - from, days = Math.max(1, Math.ceil(len / DAY));
    const pv = range === 'all' ? null : range === 'today' ? { from: from - DAY, to: to - DAY } : { from: from - len - 1, to: from - 1 };
    const inr = (L, p) => L.filter((x) => x.date >= p.from && x.date <= p.to);
    const S = inr(sales, { from, to }), cur = agg(S, inr(exps, { from, to })), prev = pv && agg(inr(sales, pv), inr(exps, pv));
    const opts = allowed(days);
    if (!st.group || !opts.includes(st.group)) st.group = opts.includes(auto(days)) ? auto(days) : opts[0] || 'day';

    const dl = (k, inv) => { if (!prev) return ''; const p = pct(cur[k], prev[k]); return `<div class="sp-delta ${p === 0 ? '' : (inv ? p < 0 : p > 0) ? 'up' : 'down'}">${p > 0 ? '▲' : p < 0 ? '▼' : '•'} ${Math.abs(p)}% к прошлому</div>`; };
    const cards = [['💰', 'Выручка', UI.money(cur.revenue), 'revenue'], ['📈', 'Прибыль', UI.money(cur.profit), 'profit'], ['🧮', 'Чистая прибыль', UI.money(cur.net), 'net'], ['💸', 'Расходы', UI.money(cur.opex), 'opex', 1], ['🧾', 'Чеков', UI.num(cur.count), 'count'], ['🎯', 'Средний чек', UI.money(cur.avg), 'avg'], ['📦', 'Продано', UI.num(cur.units) + ' шт', 'units'], ['📊', 'Маржа', (cur.revenue ? Math.round(cur.profit / cur.revenue * 100) : 0) + '%'], ['📅', 'В среднем за день', UI.money(cur.revenue / days)], ['💵', 'Прибыль с чека', UI.money(cur.count ? cur.profit / cur.count : 0)], ['🏷', 'Скидки', UI.money(cur.disc)], ['🏬', 'Стоимость склада', UI.money(Stats.stockValue(products))]];

    const all = buckets(S, st.group, from, to), shown = all.slice(-60), k = Math.ceil(shown.length / 8);
    st.all = all; st.bk = shown;
    const mv = (b) => (st.metric === 'count' ? b.count : b[st.metric]), mx = Math.max(...shown.map(mv), 1), best = all.reduce((a, b) => (b.revenue > (a?.revenue || 0) ? b : a), null);
    const chart = shown.length && S.length ? `<div class="bars">${shown.map((b, i) => `<div class="bar-col" data-i="${i}"><div class="bar ${b === best ? 'sp-top' : ''}" style="height:${Math.max(4, mv(b) / mx * 100)}%"></div><span class="bar-label">${i % k ? '' : b.label}</span></div>`).join('')}</div>` : UI.empty('Нет данных для графика', '📉');
    const rev = all.slice().reverse(), tbl = rev.slice(0, st.rows).map((b, i) => { const o = rev[i + 1], p = o && o.revenue ? pct(b.revenue, o.revenue) : null; return `<tr><td>${b === best ? '🏆 ' : ''}${b.full}</td><td>${UI.money(b.revenue)}</td><td class="${b.profit < 0 ? 'neg' : 'accent'}">${UI.money(b.profit)}</td><td>${UI.num(b.count)}</td><td>${UI.money(b.avg)}</td><td class="${p < 0 ? 'neg' : ''}">${p === null ? '—' : (p > 0 ? '+' : '') + p + '%'}</td></tr>`; }).join('');

    const dow = dist(S, (t) => (new Date(t).getDay() + 6) % 7, 7), hrs = dist(S, (t) => new Date(t).getHours(), 24);
    const bd = dow.reduce((a, x, i) => (x.rev > dow[a].rev ? i : a, 0)), bh = hrs.reduce((a, x, i) => (x.rev > hrs[a].rev ? i : a, 0));
    const catOf = {}; products.forEach((p) => { catOf[p.id] = p.category || 'Прочее'; });
    const cat = {}, pay = {};
    S.forEach((s) => { const c = catOf[s.productId] || 'Прочее'; cat[c] = (cat[c] || 0) + s.profit; const p = Sales.payName(s.payment) || 'Не указано'; pay[p] = (pay[p] || 0) + s.revenue; });
    const tops = Stats.topProducts(S, 1e9).sort((a, b) => b[st.sort] - a[st.sort]).slice(0, 10);
    const sold = new Set(S.map((s) => s.productId));
    const dead = products.filter((p) => Number(p.qty) > 0 && !sold.has(p.id)).map((p) => [p.name, (Number(p.cost) || 0) * Number(p.qty), p]).sort((a, b) => b[1] - a[1]);
    const money = (v) => UI.money(v);

    $('spRoot').innerHTML =
      `<p class="sp-sub">${UI.fmtDate(from)} — ${UI.fmtDate(to)} · ${days} дн.${prev ? ' · сравнение с предыдущим периодом такой же длины' : ''}</p>` +
      `<div class="stats-grid">${cards.map((c) => `<div class="stat-card glass"><div class="stat-icon">${c[0]}</div><div class="stat-value">${c[2]}</div><div class="stat-label muted">${c[1]}</div>${c[3] ? dl(c[3], c[4]) : ''}</div>`).join('')}</div>` +
      panel('Динамика', seg('metric', [['revenue', 'Выручка'], ['profit', 'Прибыль'], ['count', 'Чеки']], st.metric) + seg('group', opts.map((g) => [g, G[g].name]), st.group) + chart + `<div class="sp-info" id="spInfo">${best && best.revenue ? `Лучший период: <b>${best.full}</b> — ${UI.money(best.revenue)}. Нажмите на столбец для деталей.` : ''}</div>`) +
      panel(`По периодам: ${G[st.group].name.toLowerCase()}`, `<div class="fin-table-wrap"><table class="fin-table"><thead><tr><th>Период</th><th>Выручка</th><th>Прибыль</th><th>Чеков</th><th>Ср. чек</th><th>Δ</th></tr></thead><tbody>${tbl}</tbody></table></div>${rev.length > st.rows ? '<button type="button" class="btn-secondary history-more" data-sp="more">Показать ещё</button>' : ''}<button type="button" class="btn-secondary history-more" data-sp="csv">⬇ Скачать CSV</button>`) +
      panel('По дням недели', S.length ? mini(dow.map((x) => x.rev), WD, money) + `<div class="sp-info">Самый сильный день: <b>${WD[bd]}</b> — ${money(dow[bd].rev)}</div>` : UI.empty('Нет данных', '📅')) +
      panel('По часам', S.length ? mini(hrs.map((x) => x.rev), hrs.map((_, i) => (i % 3 ? '' : i)), money) + `<div class="sp-info">Пик продаж: <b>${bh}:00–${bh + 1}:00</b> — ${money(hrs[bh].rev)}</div>` : UI.empty('Нет данных', '🕒')) +
      panel('Самые продаваемые', seg('sort', [['units', 'Штуки'], ['revenue', 'Выручка'], ['profit', 'Прибыль']], st.sort) + list(tops.map((t) => [t.name, t[st.sort], t]), (v, t) => (st.sort === 'units' ? `${UI.num(t.units)} шт · <span class="accent">${money(t.profit)}</span>` : money(v)))) +
      panel('Прибыль по категориям', list(Object.entries(cat).sort((a, b) => b[1] - a[1]), money)) +
      panel('Способы оплаты', list(Object.entries(pay).sort((a, b) => b[1] - a[1]), (v) => `${money(v)}${cur.revenue ? ' · ' + Math.round(v / cur.revenue * 100) + '%' : ''}`)) +
      (range === 'today' ? '' : panel('Не продавались за период', dead.length ? `<p class="muted" style="font-size:12px;margin-bottom:8px">Деньги «заморожены» на складе: <b>${money(dead.reduce((a, d) => a + d[1], 0))}</b></p>` + list(dead.slice(0, 8), (v, p) => `${UI.num(p.qty)} шт · ${money(v)}`) : UI.empty('Всё на складе продавалось', '✅')));
    mode(true);
  }

  const orig = Stats.renderStats;
  Stats.renderStats = async (range = 'today') => {
    try { await render(range); } catch (e) { console.error('[stats-pro]', e); mode(false); await orig(range); }
  };
  const act = document.querySelector('#statsRange .seg.active');
  if ($('view-stats')) Stats.renderStats(act ? act.dataset.range : 'today');
})();
