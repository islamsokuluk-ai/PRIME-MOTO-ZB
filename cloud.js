/* ============================================================
   PRIME MOTO CRM — Облачное хранилище (Supabase)
   • Локальная база (IndexedDB) остаётся главной — приложение
     работает офлайн как раньше.
   • При наличии интернета изменения синхронизируются с облаком
     и между устройствами (товары, продажи, расходы).
   • Синхронизация на уровне записей: у каждой записи свой
     отпечаток; на сервер уходит только изменённое.
   • Защита: вход по email/паролю + RLS (каждый видит только своё).
   ============================================================ */

const Cloud = (() => {

  const LS_SESSION = 'pm_cloud_session';
  const LS_STATE = 'pm_cloud_state';
  const LS_CFG = 'pm_cloud_cfg';
  const TABLE = 'pm_records';
  const PAGE = 500;
  const OVERLAP_MS = 1500;      // перекрытие курсора против гонок часов
  const DEBOUNCE_MS = 3000;
  const POLL_MS = 60000;

  let session = null;
  let state = { cursor: 0, synced: {} };   // synced: "kind:id" -> отпечаток
  let syncing = false, queued = false, applying = false, timer = null;
  let status = { state: 'off', msg: '', last: 0 };

  /* ---------- localStorage ---------- */
  const lsGet = (k, d = null) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  function cfg() {
    const f = window.PM_CLOUD || {};
    // Настройки из cloud-config.js главнее старых значений в localStorage
    const o = preconfigured() ? {} : (lsGet(LS_CFG, {}) || {});
    return {
      url: (o.url || f.url || '').replace(/\/+$/, ''),
      anonKey: o.anonKey || f.anonKey || ''
    };
  }
  const configured = () => { const c = cfg(); return !!(c.url && c.anonKey); };
  const preconfigured = () => { const f = window.PM_CLOUD || {}; return !!(f.url && f.anonKey); };

  /* ---------- Отпечаток записи (устойчив к порядку ключей) ---------- */
  function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined)
      .map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  }
  function hash(v) {           // cyrb53
    const s = stable(v);
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + '.' + s.length;
  }

  /* ---------- Статус ---------- */
  function setStatus(st, msg = '') {
    status = { state: st, msg, last: st === 'idle' ? Date.now() : status.last };
    renderPanel();
  }

  /* ---------- HTTP / авторизация ---------- */
  async function authCall(grant, body) {
    const c = cfg();
    const res = await fetch(`${c.url}/auth/v1/token?grant_type=${grant}`, {
      method: 'POST',
      headers: { apikey: c.anonKey, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const m = data.error_description || data.msg || data.message || `Ошибка ${res.status}`;
      const err = new Error(/invalid login/i.test(m) ? 'Неверный email или пароль' : m);
      err.status = res.status;
      throw err;
    }
    session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      user: { id: data.user?.id, email: data.user?.email }
    };
    lsSet(LS_SESSION, session);
    return session;
  }

  async function ensureSession() {
    if (!session) throw new Error('Нужно войти в облако');
    const saved = lsGet(LS_SESSION, null);
    if (saved && saved.expires_at > session.expires_at) session = saved;
    if (session.expires_at - 60 < Date.now() / 1000) {
      try { await authCall('refresh_token', { refresh_token: session.refresh_token }); }
      catch (e) {
        if (e.status === 400 || e.status === 401) { logout(true); throw new Error('Сессия истекла — войдите снова'); }
        throw e;
      }
    }
  }

  async function api(path, { method = 'GET', body, prefer } = {}, retried = false) {
    await ensureSession();
    const c = cfg();
    const headers = {
      apikey: c.anonKey,
      Authorization: `Bearer ${session.access_token}`,
      'content-type': 'application/json'
    };
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(`${c.url}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 401 && !retried) {
      session.expires_at = 0;             // принудительное обновление токена
      return api(path, { method, body, prefer }, true);
    }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      const m = d.message || d.hint || `Ошибка ${res.status}`;
      const err = new Error(res.status === 404 || /relation .* does not exist|schema cache/i.test(m)
        ? 'В Supabase не создана таблица. Выполните SQL из инструкции (supabase-setup.sql).' : m);
      err.status = res.status;
      throw err;
    }
    return res.status === 204 ? null : res.json().catch(() => null);
  }

  /* ---------- Локальные данные как набор записей ---------- */
  async function snapshot() {
    const [products, sales, expenses, movements, suppliers, purchaseOrders, customers] = await Promise.all([
      DB.getAll(DB.STORES.products), DB.getAll(DB.STORES.sales), Finance.all(),
      DB.getAll(DB.STORES.movements), DB.getAll(DB.STORES.suppliers),
      DB.getAll(DB.STORES.purchaseOrders), DB.getAll(DB.STORES.customers)
    ]);
    const m = new Map();
    products.forEach((d) => m.set('product:' + d.id, { kind: 'product', id: d.id, data: d }));
    sales.forEach((d) => m.set('sale:' + d.id, { kind: 'sale', id: d.id, data: d }));
    expenses.forEach((d) => m.set('expense:' + d.id, { kind: 'expense', id: d.id, data: d }));
    movements.forEach((d) => m.set('movement:' + d.id, { kind: 'movement', id: d.id, data: d }));
    suppliers.forEach((d) => m.set('supplier:' + d.id, { kind: 'supplier', id: d.id, data: d }));
    purchaseOrders.forEach((d) => m.set('purchase_order:' + d.id, { kind: 'purchase_order', id: d.id, data: d }));
    customers.forEach((d) => m.set('customer:' + d.id, { kind: 'customer', id: d.id, data: d }));
    return m;
  }

  /* ---------- Применение данных из облака ---------- */
  async function applyRemote(rows) {
    const local = await snapshot();
    let changed = 0;

    for (const r of rows) {
      const key = `${r.kind}:${r.id}`;
      const loc = local.get(key);
      const synced = state.synced[key];

      if (r.deleted && !loc) { delete state.synced[key]; continue; }
      if (loc && !r.deleted && hash(r.data) === hash(loc.data)) { state.synced[key] = hash(loc.data); continue; }

      const localChanged = loc ? hash(loc.data) !== synced : synced !== undefined;
      if (localChanged) {
        // В облаке то же, что мы синхронизировали раньше → изменение только у нас, оно уйдёт в облако
        if (!r.deleted && synced !== undefined && hash(r.data) === synced) continue;
        const remoteNewer = !r.deleted && loc && r.kind === 'product' && (r.data.updatedAt || 0) > (loc.data.updatedAt || 0);
        const localDeleted = !loc;                       // удалил у себя, а в облаке правили → побеждает правка
        if (!remoteNewer && !(localDeleted && !r.deleted)) continue;   // локальная версия новее — уйдёт в облако
      }

      applying = true;
      try {
        if (r.kind === 'expense') {
          const list = await Finance.all();
          const i = list.findIndex((e) => e.id === r.id);
          if (r.deleted) { if (i >= 0) list.splice(i, 1); }
          else if (i >= 0) list[i] = r.data; else list.push(r.data);
          await DB.put(DB.STORES.settings, { key: 'expenses', value: list });
        } else {
          const store = {
            product: DB.STORES.products,
            sale: DB.STORES.sales,
            movement: DB.STORES.movements,
            supplier: DB.STORES.suppliers,
            purchase_order: DB.STORES.purchaseOrders,
            customer: DB.STORES.customers
          }[r.kind];
          if (!store) continue;
          if (r.deleted) await DB.remove(store, r.id); else await DB.put(store, r.data);
        }
      } finally { applying = false; }

      if (r.deleted) delete state.synced[key]; else state.synced[key] = hash(r.data);
      changed++;
    }

    return changed;
  }

  async function pull() {
    const since = state.cursor || 0;
    let offset = 0, maxTs = since, changed = 0;
    for (;;) {
      const rows = await api(`${TABLE}?select=kind,id,data,deleted,updated_at&updated_at=gt.${since}` +
        `&order=updated_at.asc,kind.asc,id.asc&limit=${PAGE}&offset=${offset}`);
      if (!rows || !rows.length) break;
      changed += await applyRemote(rows);
      rows.forEach((r) => { if (r.updated_at > maxTs) maxTs = r.updated_at; });
      offset += rows.length;
      if (rows.length < PAGE) break;
    }
    state.cursor = Math.max(since, maxTs - OVERLAP_MS);
    return changed;
  }

  /* ---------- Отправка локальных изменений ---------- */
  async function push(opts = {}) {
    const local = await snapshot();
    const ups = [], dels = [];
    for (const [key, v] of local) if (hash(v.data) !== state.synced[key]) ups.push([key, v]);
    for (const key of Object.keys(state.synced)) if (!local.has(key)) dels.push(key);

    const total = Object.keys(state.synced).length;
    // Пустая локальная база (очистка браузера, сброс) не должна молча стирать облако
    const mass = (local.size === 0 && dels.length > 1) || (dels.length >= 10 && dels.length > total * 0.5);
    if (!opts.allowMassDelete && mass) {
      const e = new Error('MASS_DELETE'); e.code = 'MASS_DELETE'; e.count = dels.length; throw e;
    }

    const uid = session.user.id;
    const rows = [
      ...ups.map(([, v]) => ({ user_id: uid, kind: v.kind, id: v.id, data: v.data, deleted: false, h: hash(v.data) })),
      ...dels.map((k) => { const i = k.indexOf(':'); return { user_id: uid, kind: k.slice(0, i), id: k.slice(i + 1), data: null, deleted: true, h: null }; })
    ];

    let i = 0;
    while (i < rows.length) {
      // пачки до ~700 КБ и не более 200 записей
      let size = 0; const chunk = [];
      while (i < rows.length && chunk.length < 200 && (size < 700000 || !chunk.length)) {
        size += JSON.stringify(rows[i]).length; chunk.push(rows[i++]);
      }
      await api(`${TABLE}?on_conflict=user_id,kind,id`, {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: chunk.map(({ h, ...r }) => r)
      });
      chunk.forEach((r) => {
        const key = `${r.kind}:${r.id}`;
        if (r.deleted) delete state.synced[key]; else state.synced[key] = r.h;
      });
      lsSet(LS_STATE, state);
    }
    return rows.length;
  }

  /* ---------- Главная синхронизация ---------- */
  let running = Promise.resolve();
  function syncNow(opts = {}) {
    if (syncing) { queued = true; return running; }
    return (running = runSync(opts));
  }

  async function runSync(opts) {
    if (!session || !configured()) return;
    if (!navigator.onLine) { setStatus('offline', 'Нет интернета — синхронизируем позже'); return; }
    syncing = true;
    setStatus('syncing', 'Синхронизация…');
    try {
      const pulled = await pull();
      const pushed = await push(opts);
      lsSet(LS_STATE, state);
      setStatus('idle', pulled || pushed ? `Загружено: ${pulled}, отправлено: ${pushed}` : 'Всё актуально');
      if (pulled && typeof App !== 'undefined') App.refresh();
    } catch (e) {
      if (e.code === 'MASS_DELETE') {
        setStatus('error', 'Остановлено: в облаке хотят удалить много записей');
        askMassDelete(e.count);
      } else {
        setStatus('error', e.message === 'Failed to fetch' ? 'Нет связи с облаком' : e.message);
      }
    } finally {
      syncing = false;
      if (queued) { queued = false; schedule(500); }
    }
  }

  let asking = false;
  function askMassDelete(n) {
    if (asking) return;
    asking = true;
    UI.modal({
      onClose: () => { asking = false; },
      title: 'Удалить данные и в облаке?',
      body: `<p class="modal-text">На этом устройстве пропало ${n} записей. Если это случайно (сброс, очистка браузера), лучше восстановить их из облака. Если вы удалили специально — удалите их и в облаке (на других устройствах они тоже исчезнут).</p>`,
      actions: [
        { label: 'Восстановить из облака', class: 'btn-primary', onClick: async (close) => { close(); await resetSync(); } },
        { label: 'Удалить везде', class: 'btn-secondary', onClick: async (close) => { close(); await syncNow({ allowMassDelete: true }); } },
        { label: 'Позже', class: 'btn-ghost', onClick: (close) => close() }
      ]
    });
  }

  /* Заново сверить: забываем отпечатки и тянем всё из облака */
  async function resetSync() {
    state = { cursor: 0, synced: {} };
    lsSet(LS_STATE, state);
    await syncNow();
  }

  function schedule(ms = DEBOUNCE_MS) {
    if (!session) return;
    clearTimeout(timer);
    timer = setTimeout(() => syncNow(), ms);
  }

  /* ---------- Вход / выход ---------- */
  async function login(email, password) {
    await authCall('password', { email, password });
    const sameUser = state.userId === session.user.id;
    if (!sameUser) state = { cursor: 0, synced: {}, userId: session.user.id };
    state.userId = session.user.id;
    lsSet(LS_STATE, state);
    renderPanel();
    await syncNow();
  }

  function logout(silent = false) {
    session = null;
    lsSet(LS_SESSION, null);
    clearTimeout(timer);
    setStatus('off', silent ? 'Сессия закончилась — войдите снова' : 'Вы вышли из облака');
  }

  /* ---------- Экран ---------- */
  function ago(ts) {
    if (!ts) return '';
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 10) return 'только что';
    if (s < 60) return `${s} сек назад`;
    if (s < 3600) return `${Math.round(s / 60)} мин назад`;
    return new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }

  function renderPanel() {
    const el = (id) => document.getElementById(id);
    if (!el('cloudPanel')) return;
    const on = !!session;
    el('cloudLogin').classList.toggle('hidden', on);
    el('cloudOn').classList.toggle('hidden', !on);
    document.querySelectorAll('.cloud-cfg').forEach((n) => n.classList.toggle('hidden', preconfigured()));

    const badge = { off: '○ выкл', idle: '● в облаке', syncing: '⟳ синхр.', error: '⚠ ошибка', offline: '○ офлайн' }[status.state] || '';
    el('cloudBadge').textContent = badge;
    el('cloudBadge').dataset.state = status.state;

    let line;
    if (on) {
      line = `${session.user.email}` + (status.msg ? ` · ${status.msg}` : '') + (status.state === 'idle' && status.last ? ` · ${ago(status.last)}` : '');
    } else {
      line = status.msg || 'Войдите, чтобы данные хранились в облаке и были на всех устройствах.';
    }
    el('cloudStatus').textContent = line;
  }

  function init() {
    session = lsGet(LS_SESSION, null);
    state = { cursor: 0, synced: {}, ...(lsGet(LS_STATE, {}) || {}) };
    if (session && !configured()) session = null;
    status = { state: session ? 'idle' : 'off', msg: '', last: 0 };

    // Следим за изменениями в локальной базе
    const orig = {};
    ['put', 'add', 'remove', 'clear', 'wipe'].forEach((name) => {
      orig[name] = DB[name];
      DB[name] = async (...a) => {
        const r = await orig[name](...a);
        if (applying || !session) return r;
        if (name === 'put' || name === 'add') { if (a[0] === DB.STORES.settings && a[1]?.key !== 'expenses') return r; }
        if (name === 'remove' && a[0] === DB.STORES.settings) return r;
        if (name === 'clear' && a[0] === DB.STORES.settings) return r;
        schedule();
        return r;
      };
    });

    const $ = (id) => document.getElementById(id);
    if ($('cloudUrl')) $('cloudUrl').value = lsGet(LS_CFG, {})?.url || '';
    if ($('cloudAnon')) $('cloudAnon').value = lsGet(LS_CFG, {})?.anonKey || '';

    $('cloudLoginBtn')?.addEventListener('click', async () => {
      const url = $('cloudUrl').value.trim().replace(/\/+$/, '');
      const anonKey = $('cloudAnon').value.trim();
      if (url || anonKey) lsSet(LS_CFG, { url, anonKey });
      const email = $('cloudEmail').value.trim(), pass = $('cloudPass').value;
      if (!configured()) { UI.toast('Укажите адрес проекта и ключ', 'error'); return; }
      if (!email || !pass) { UI.toast('Введите email и пароль', 'error'); return; }
      const btn = $('cloudLoginBtn'); btn.disabled = true;
      try {
        await login(email, pass);
        $('cloudPass').value = '';
        UI.toast('Облако подключено', 'success');
      } catch (e) {
        setStatus('error', e.message === 'Failed to fetch' ? 'Нет связи с облаком. Проверьте адрес проекта и интернет.' : e.message);
        UI.toast(e.message === 'Failed to fetch' ? 'Нет связи с облаком' : e.message, 'error');
      }
      btn.disabled = false;
    });
    $('cloudSyncBtn')?.addEventListener('click', () => syncNow());
    $('cloudLogoutBtn')?.addEventListener('click', () => UI.confirm('Выйти из облака на этом устройстве? Данные на устройстве останутся.', () => logout(), 'Выйти'));
    $('cloudResetBtn')?.addEventListener('click', () => UI.confirm('Заново сверить с облаком? Недостающее на этом устройстве будет скачано.', resetSync, 'Сверить'));

    window.addEventListener('online', () => schedule(500));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(800); });
    setInterval(() => { if (!document.hidden && session) syncNow(); }, POLL_MS);
    setInterval(renderPanel, 20000);
    renderPanel();
  }

  function start() { if (session) setTimeout(() => syncNow(), 1500); }

  return { init, start, syncNow, login, logout, resetSync, status: () => status };
})();
