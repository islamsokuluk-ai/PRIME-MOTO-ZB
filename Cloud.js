/* PRIME MOTO — offline-first Supabase sync */
const Cloud = (() => {
  const SUPABASE_URL = 'https://hcnsmwmznlkekqnhwhif.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M-MEwgMi6my8NYg9CQ0E3A_tTGj6Tw2';
  const SHOP_KEY = 'prime_moto_cloud_shop';
  const DELETE_KEY = 'prime_moto_cloud_tombstones';
  const STORES = ['products', 'sales', 'expenses', 'returns', 'settings'];
  let supabaseClient = null, session = null, shop = null, busy = false, internal = false, timer = null;

  const parse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };
  const tombstones = () => parse(localStorage.getItem(DELETE_KEY), []);
  const saveTombstones = v => localStorage.setItem(DELETE_KEY, JSON.stringify(v));
  const syncable = (store, row) => STORES.includes(store) && !(store === 'settings' && row?.key === 'activeEmployeeId');
  const idOf = (store, row) => String(store === 'settings' ? row.key : row.id);
  const timeOf = row => Number(row?.updatedAt || row?.date || row?.createdAt || 0);
  const status = (msg, type = '') => { const el = document.getElementById('cloudStatus'); if (el) { el.textContent = msg; el.dataset.kind = type; } };

  function buildPanel() {
    const view = document.getElementById('view-settings');
    if (!view || document.getElementById('cloudPanel')) return;
    const panel = document.createElement('div');
    panel.id = 'cloudPanel'; panel.className = 'panel glass'; panel.style.cssText = 'margin:16px 0;padding:16px';
    panel.innerHTML = `
      <div class="panel-head"><h3>☁️ Облачная синхронизация</h3><span class="badge">Supabase</span></div>
      <p class="muted" style="font-size:12px;line-height:1.5">Общая база PRIME MOTO на телефоне и компьютере. Без интернета CRM продолжает работать локально.</p>
      <div id="cloudLogin">
        <div class="field"><label for="cloudEmail">Email аккаунта владельца</label><input id="cloudEmail" type="email" autocomplete="username" placeholder="Email"></div>
        <div class="field"><label for="cloudPassword">Пароль</label><input id="cloudPassword" type="password" autocomplete="current-password" placeholder="Пароль"></div>
        <button class="btn-primary" id="cloudLoginBtn" style="width:100%">Войти и подключить</button>
      </div>
      <div id="cloudConnected" hidden><p id="cloudAccount" class="muted" style="font-size:12px"></p>
        <div class="field" id="cloudShopWrap" hidden><label for="cloudShop">Магазин</label><select id="cloudShop" class="select glass"></select></div>
        <button class="btn-primary" id="cloudSyncBtn" style="width:100%">Синхронизировать сейчас</button>
        <button class="btn-ghost" id="cloudLogoutBtn" style="width:100%;margin-top:8px">Выйти из облака</button>
      </div>
      <p id="cloudStatus" class="muted" role="status" style="font-size:12px;margin:12px 0 0">Пока работает только локальная база.</p>`;
    const head = view.querySelector('.section-head');
    if (head?.nextSibling) view.insertBefore(panel, head.nextSibling); else view.prepend(panel);
    document.getElementById('cloudLoginBtn').addEventListener('click', login);
    document.getElementById('cloudSyncBtn').addEventListener('click', () => syncNow(true));
    document.getElementById('cloudLogoutBtn').addEventListener('click', logout);
    document.getElementById('cloudShop').addEventListener('change', e => {
      const list = parse(sessionStorage.getItem('prime_moto_cloud_shops'), []);
      shop = list.find(x => x.id === e.target.value) || null;
      if (shop) { localStorage.setItem(SHOP_KEY, shop.id); syncNow(false); }
    });
  }

  function installDBHooks() {
    if (DB.__cloudHooksInstalled) return;
    DB.__cloudHooksInstalled = true;
    const original = { add: DB.add.bind(DB), put: DB.put.bind(DB), remove: DB.remove.bind(DB), clear: DB.clear.bind(DB), getAll: DB.getAll.bind(DB) };
    DB.add = async (store, value) => {
      const row = syncable(store, value) ? { ...value, updatedAt: Date.now() } : value;
      const result = await original.add(store, row); if (syncable(store, row)) changed(); return result;
    };
    DB.put = async (store, value) => {
      const row = syncable(store, value) && !internal ? { ...value, updatedAt: Date.now() } : value;
      const result = await original.put(store, row); if (syncable(store, row) && !internal) changed(); return result;
    };
    DB.remove = async (store, key) => {
      if (syncable(store, store === 'settings' ? { key } : { id: key }) && !internal) {
        const list = tombstones(); list.push({ store, id: String(key), updatedAt: Date.now() }); saveTombstones(list);
      }
      const result = await original.remove(store, key); if (STORES.includes(store) && !internal) changed(); return result;
    };
    DB.clear = async store => {
      if (STORES.includes(store) && !internal) {
        const list = tombstones();
        for (const row of await original.getAll(store)) if (!(store === 'settings' && row.key === 'activeEmployeeId')) list.push({ store, id: idOf(store, row), updatedAt: Date.now() });
        saveTombstones(list);
      }
      const result = await original.clear(store); if (STORES.includes(store) && !internal) changed(); return result;
    };
  }

  function changed() {
    if (!session || !shop || internal) return;
    clearTimeout(timer); timer = setTimeout(() => syncNow(false), 2000);
    status(navigator.onLine ? 'Изменения сохранены локально. Ожидается синхронизация…' : 'Офлайн. Изменения отправятся после подключения.', 'pending');
  }  }

  async function init() {
    buildPanel(); installDBHooks();
    if (!window.supabase?.createClient) { status('Не загрузилась библиотека Supabase. Локальная CRM работает.', 'error'); return; }
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) { status('Ошибка проверки входа: ' + error.message, 'error'); return; }
    session = data.session;
    if (session) await loadShops(); else showLogin();
    supabaseClient.auth.onAuthStateChange((event, next) => {
      session = next;
      if (event === 'SIGNED_OUT') { shop = null; showLogin(); }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') setTimeout(loadShops, 0);
    });
    window.addEventListener('online', () => { if (session && shop) syncNow(false); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && session && shop) syncNow(false); });
  }

  function showLogin() {
    const a = document.getElementById('cloudLogin'), b = document.getElementById('cloudConnected');
    if (a) a.hidden = false; if (b) b.hidden = true;
    status('Войди в аккаунт владельца, чтобы подключить облако.');
  }

  async function login() {
    const email = document.getElementById('cloudEmail')?.value.trim();
    const password = document.getElementById('cloudPassword')?.value;
    if (!email || !password) { status('Введи email и пароль.', 'error'); return; }
    const btn = document.getElementById('cloudLoginBtn'); btn.disabled = true; status('Подключаемся…');
    try {
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) throw error; session = data.session; await loadShops();
    } catch (e) { status('Не удалось войти: ' + e.message, 'error'); }
    finally { btn.disabled = false; }
  }

  async function loadShops() {
    if (!session) return showLogin();
    status('Ищем магазин аккаунта…');
    try {
      const { data: memberships, error } = await supabaseClient.from('shop_members').select('shop_id,role').eq('user_id', session.user.id);
      if (error) throw error;
      if (!memberships?.length) throw new Error('Для аккаунта не найден магазин в shop_members.');
      const shops = [];
      for (const member of memberships) {
        const { data, error: shopError } = await supabaseClient.from('shops').select('id,name').eq('id', member.shop_id).maybeSingle();
        if (shopError) throw shopError; if (data) shops.push({ ...data, role: member.role });
      }
      if (!shops.length) throw new Error('Магазин не найден или нет доступа.');
      sessionStorage.setItem('prime_moto_cloud_shops', JSON.stringify(shops));
      const saved = localStorage.getItem(SHOP_KEY);
      shop = shops.find(x => x.id === saved) || (shops.length === 1 ? shops[0] : null);
      document.getElementById('cloudLogin').hidden = true; document.getElementById('cloudConnected').hidden = false;
      document.getElementById('cloudAccount').textContent = 'Вход выполнен: ' + session.user.email;
      const wrap = document.getElementById('cloudShopWrap'), select = document.getElementById('cloudShop');
      if (shops.length > 1) {
        wrap.hidden = false; select.innerHTML = '';
        shops.forEach(x => { const option = document.createElement('option'); option.value = x.id; option.textContent = x.name; select.appendChild(option); });
        if (shop) select.value = shop.id;
      } else wrap.hidden = true;
      if (shop) { localStorage.setItem(SHOP_KEY, shop.id); status('Подключён магазин «' + shop.name + '».', 'success'); await syncNow(false); }
      else status('Выбери магазин для синхронизации.');
    } catch (e) { status('Ошибка подключения магазина: ' + e.message, 'error'); }
  }

  async function syncNow(showToast) {
    if (busy || !session || !shop) return;
    if (!navigator.onLine) { status('Нет интернета. Данные остаются на устройстве.', 'pending'); return; }
    busy = true; const btn = document.getElementById('cloudSyncBtn'); if (btn) btn.disabled = true;
    status('Синхронизация…'); let pulled = 0, pushed = 0, deleted = 0;
    try {
      const { data: remoteRows, error } = await supabaseClient.from('crm_records').select('record_type,record_id,payload,updated_at').eq('shop_id', shop.id);
      if (error) throw error;
      const remote = new Map((remoteRows || []).map(r => [r.record_type + ':' + r.record_id, r]));
      const pendingDeleteKeys = new Set(tombstones().map(x => x.store + ':' + x.id));
      internal = true;
      try {
        for (const store of STORES) {
          const rows = (await DB.getAll(store)).filter(r => !(store === 'settings' && r.key === 'activeEmployeeId'));
          const local = new Map(rows.map(r => [idOf(store, r), r]));
          for (const row of rows) {
            const id = idOf(store, row), key = store + ':' + id, cloudRow = remote.get(key);
            if (!cloudRow) {
              const { error: e } = await supabaseClient.from('crm_records').insert({ shop_id: shop.id, record_type: store, record_id: id, payload: row, updated_at: new Date(timeOf(row) || Date.now()).toISOString() });
              if (e) throw e; pushed++; continue;
            }
            const localTime = timeOf(row), remoteTime = Math.max(Date.parse(cloudRow.updated_at || '') || 0, timeOf(cloudRow.payload));
            if (cloudRow.payload?.__deleted) {
              if (localTime > remoteTime) {
                const { error: e } = await supabaseClient.from('crm_records').update({ payload: row, updated_at: new Date(localTime).toISOString() }).eq('shop_id', shop.id).eq('record_type', store).eq('record_id', id);
                if (e) throw e; pushed++;
              } else { await DB.remove(store, store === 'settings' ? row.key : row.id); local.delete(id); deleted++; }
            } else if (localTime > remoteTime) {
              const { error: e } = await supabaseClient.from('crm_records').update({ payload: row, updated_at: new Date(localTime).toISOString() }).eq('shop_id', shop.id).eq('record_type', store).eq('record_id', id);
              if (e) throw e; pushed++;
            } else if (remoteTime > localTime) { await DB.put(store, cloudRow.payload); pulled++; }
          }
          for (const r of (remoteRows || []).filter(x => x.record_type === store)) {
            if (!local.has(r.record_id) && !r.payload?.__deleted && !pendingDeleteKeys.has(store + ':' + r.record_id)) { await DB.put(store, r.payload); pulled++; }
          }
        }        const pending = tombstones();
        for (const item of pending) {
          const existingLocal = await DB.get(item.store, item.store === 'settings' ? item.id : item.id);
          if (existingLocal) continue; // запись создана заново после локального удаления
          const key = item.store + ':' + item.id, old = remote.get(key);
          if (!old) {
            const { error: e } = await supabaseClient.from('crm_records').insert({ shop_id: shop.id, record_type: item.store, record_id: item.id, payload: { __deleted: true, updatedAt: item.updatedAt }, updated_at: new Date(item.updatedAt).toISOString() });
            if (e && e.code !== '23505') throw e;
          } else if (!old.payload?.__deleted && item.updatedAt >= (Date.parse(old.updated_at || '') || timeOf(old.payload))) {
            const { error: e } = await supabaseClient.from('crm_records').update({ payload: { __deleted: true, updatedAt: item.updatedAt }, updated_at: new Date(item.updatedAt).toISOString() }).eq('shop_id', shop.id).eq('record_type', item.store).eq('record_id', item.id);
            if (e) throw e;
          }
        }
        saveTombstones([]);
      } finally { internal = false; }
      status(`Готово. Получено: ${pulled}; отправлено: ${pushed}; удалено: ${deleted}.`, 'success');
      if (showToast && window.UI) UI.toast('Облачная синхронизация завершена', 'success');
      if (pulled && window.App) await App.refresh();
    } catch (e) { status('Ошибка синхронизации: ' + e.message, 'error'); console.error('[Cloud]', e); }
    finally { busy = false; if (btn) btn.disabled = false; }
  }

  async function logout() {
    if (!supabaseClient) return;
    const { error } = await supabaseClient.auth.signOut();
    if (error) status('Ошибка выхода: ' + error.message, 'error');
    else { session = null; shop = null; showLogin(); status('Выход выполнен. Локальные данные сохранены.'); }
  }
  return { init, syncNow };
})();
