/* PRIME MOTO — облачная синхронизация */
(() => {
  const SUPABASE_URL = 'https://hcnsmwmznlkekqnhwhif.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M-MEwgMi6my8NYg9CQ0E3A_tTGj6Tw2';
  const STORES = ['products', 'sales', 'expenses', 'returns', 'employees', 'settings'];
  const QUEUE_KEY = 'prime_moto_sync_queue';
  const SHOP_KEY = 'prime_moto_shop_id';

  let client = null;
  let shopId = localStorage.getItem(SHOP_KEY) || '';
  let busy = false;
  let pulling = false;
  let panel, status;

  const queue = () => {
    try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); }
    catch { return []; }
  };

  function enqueue(store, id, payload, deleted = false) {
    if (pulling || !STORES.includes(store) || id == null) return;
    const items = queue().filter(x => !(x.store === store && x.id === String(id)));
    items.push({
      store, id: String(id), payload: payload || null,
      deleted, time: Date.now()
    });
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  }

  function wrapDatabase() {
    if (DB.__cloudWrapped) return;
    DB.__cloudWrapped = true;

    const originalPut = DB.put;
    const originalAdd = DB.add;
    const originalRemove = DB.remove;
    const originalClear = DB.clear;

    DB.put = async (store, value) => {
      const result = await originalPut(store, value);
      enqueue(store, store === 'settings' ? value.key : value.id, value);
      return result;
    };

    DB.add = async (store, value) => {
      const result = await originalAdd(store, value);
      enqueue(store, store === 'settings' ? value.key : value.id, value);
      return result;
    };

    DB.remove = async (store, id) => {
      const result = await originalRemove(store, id);
      enqueue(store, id, null, true);
      return result;
    };

    DB.clear = async (store) => {
      const records = await DB.getAll(store);
      const result = await originalClear(store);
      for (const item of records) {
        enqueue(store, store === 'settings' ? item.key : item.id, null, true);
      }
      return result;
    };

    DB.wipe = async () => {
      for (const store of STORES) await DB.clear(store);
    };
  }

  function setStatus(message, good = false) {
    if (!status) return;
    status.textContent = message;
    status.style.color = good ? '#55d69e' : '#f0b45b';
  }

  function makePanel() {
    const settings = document.querySelector('#view-settings');
    if (!settings || document.getElementById('cloudPanel')) return;

    panel = document.createElement('div');
    panel.id = 'cloudPanel';
    panel.className = 'panel glass';
    panel.style.padding = '16px';
    panel.innerHTML = `
      <div class="panel-head"><h3>☁️ Облачная синхронизация</h3></div>
      <p style="font-size:12px;color:var(--muted);line-height:1.5">
        Один склад PRIME MOTO на телефоне и компьютере.
        Без интернета CRM продолжит работать локально.
      </p>
      <input id="cloudEmail" type="email" placeholder="Email Supabase"
        autocomplete="username" style="width:100%;margin:6px 0;padding:12px;border-radius:10px">
      <input id="cloudPassword" type="password" placeholder="Пароль Supabase"
        autocomplete="current-password" style="width:100%;margin:6px 0;padding:12px;border-radius:10px">
      <input id="cloudShop" type="text" placeholder="ID магазина (UUID)"
        style="width:100%;margin:6px 0;padding:12px;border-radius:10px">
      <button id="cloudConnect" class="btn-primary" style="width:100%;margin-top:8px">
        Подключить облако
      </button>
      <button id="cloudSync" class="btn-secondary" style="width:100%;margin-top:8px">
        Синхронизировать сейчас
      </button>
      <p id="cloudStatus" style="font-size:12px;margin-top:10px">Облако пока не подключено</p>
    `;
    const versionPanel = settings.querySelector('#appVersion')?.closest('.panel');
    if (versionPanel) settings.insertBefore(panel, versionPanel);
    else settings.appendChild(panel);

    status = panel.querySelector('#cloudStatus');
    panel.querySelector('#cloudShop').value = shopId;

    panel.querySelector('#cloudConnect').addEventListener('click', connect);
    panel.querySelector('#cloudSync').addEventListener('click', sync);
  }

  function loadSdk() {
    if (window.supabase) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Не удалось загрузить библиотеку Supabase'));
      document.head.appendChild(script);
    });
  }

  async function startClient() {
    await loadSdk();
    if (!client) {
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    }
  }

  async function connect() {
    try {
      setStatus('Подключение...');
      await startClient();

      const email = panel.querySelector('#cloudEmail').value.trim();
      const password = panel.querySelector('#cloudPassword').value;
      const enteredShopId = panel.querySelector('#cloudShop').value.trim();

      if (!email || !password || !enteredShopId) {
        throw new Error('Заполни email, пароль и ID магазина');
      }

      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;

      const { data: membership, error: memberError } = await client
        .from('shop_members')
        .select('role')
        .eq('shop_id', enteredShopId)
        .eq('user_id', data.user.id)
        .maybeSingle();

      if (memberError) throw memberError;
      if (!membership) throw new Error('У этого аккаунта нет доступа к указанному магазину');

      shopId = enteredShopId;
      localStorage.setItem(SHOP_KEY, shopId);
      panel.querySelector('#cloudPassword').value = '';
      setStatus('Аккаунт подключён. Выполняю первую синхронизацию...');
      await sync();
    } catch (error) {
      setStatus('Ошибка: ' + (error.message || error));
    }
  }

  function makeCloudRecord(item) {
    return {
      shop_id: shopId,
      record_type: item.store,
      record_id: String(item.id),
      payload: item.deleted ? { _deleted: true } : item.payload,
      updated_at: new Date(item.time || Date.now()).toISOString()
    };
  }

  async function pushPending() {
    const pending = queue();
    if (!pending.length) return;

    const snapshot = pending.map(x => ({ ...x }));
    const rows = snapshot.map(makeCloudRecord);

    const { error } = await client.from('crm_records').upsert(rows, {
      onConflict: 'shop_id,record_type,record_id'
    });
    if (error) throw error;

    const uploaded = new Set(snapshot.map(x => `${x.store}|${x.id}|${x.time}`));
    const remaining = queue().filter(x =>
      !uploaded.has(`${x.store}|${x.id}|${x.time}`)
    );
    localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  }

  async function pullRemote() {
    const { data, error } = await client
      .from('crm_records')
      .select('record_type,record_id,payload')
      .eq('shop_id', shopId);

    if (error) throw error;

    pulling = true;
    try {
      const pendingKeys = new Set(queue().map(x => `${x.store}|${x.id}`));

      for (const record of (data || [])) {
        const key = `${record.record_type}|${record.record_id}`;
        if (pendingKeys.has(key)) continue;

        if (record.payload?._deleted) {
          await DB.remove(record.record_type, record.record_id);
        } else {
          await DB.put(record.record_type, record.payload);
        }
      }
    } finally {
      pulling = false;
    }
  }

  async function uploadAllLocal() {
    for (const store of STORES) {
      const records = await DB.getAll(store);
      const rows = records.map(item => makeCloudRecord({
        store,
        id: store === 'settings' ? item.key : item.id,
        payload: item,
        time: Date.now()
      }));

      for (let i = 0; i < rows.length; i += 100) {
        const { error } = await client.from('crm_records').upsert(
          rows.slice(i, i + 100),
          { onConflict: 'shop_id,record_type,record_id' }
        );
        if (error) throw error;
      }
    }
  }

  async function sync() {
    if (busy) return;
    if (!navigator.onLine) {
      setStatus('Нет интернета. Изменения сохранены на устройстве.');
      return;
    }

    try {
      busy = true;
      await startClient();

      const { data: sessionData } = await client.auth.getSession();
      if (!sessionData.session || !shopId) {
        setStatus('Сначала подключи аккаунт и магазин');
        return;
      }

      setStatus('Синхронизация...');
      const { count, error: countError } = await client
        .from('crm_records')
        .select('*', { count: 'exact', head: true })
        .eq('shop_id', shopId);

      if (countError) throw countError;

      if ((count || 0) === 0) {
        await uploadAllLocal();
      } else {
        await pushPending();
        await pullRemote();
      }

      setStatus('Синхронизировано ✓ ' + new Date().toLocaleTimeString(), true);
    } catch (error) {
      setStatus('Ошибка синхронизации: ' + (error.message || error));
    } finally {
      busy = false;
    }
  }

  async function init() {
    wrapDatabase();
    makePanel();
    window.addEventListener('online', sync);
    setInterval(() => {
      if (navigator.onLine) sync();
    }, 60000);
  }

  window.Cloud = { init, sync };
})();
