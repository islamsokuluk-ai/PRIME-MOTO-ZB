/* ============================================================
   PRIME MOTO CRM — Резервное копирование
   ============================================================ */
const Backup = (() => {
  async function exportJSON() {
    try {
      const [products, sales, settings, movements, suppliers, purchaseOrders, customers] = await Promise.all([
        DB.getAll(DB.STORES.products), DB.getAll(DB.STORES.sales), DB.getAll(DB.STORES.settings),
        DB.getAll(DB.STORES.movements), DB.getAll(DB.STORES.suppliers),
        DB.getAll(DB.STORES.purchaseOrders), DB.getAll(DB.STORES.customers)
      ]);
      const payload = {
        app:'PRIME_MOTO_CRM', version:APP_VERSION, exportedAt:new Date().toISOString(),
        products:Array.isArray(products)?products:[], sales:Array.isArray(sales)?sales:[], settings:Array.isArray(settings)?settings:[],
        movements:Array.isArray(movements)?movements:[], suppliers:Array.isArray(suppliers)?suppliers:[],
        purchaseOrders:Array.isArray(purchaseOrders)?purchaseOrders:[], customers:Array.isArray(customers)?customers:[]
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type:'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `prime-moto-backup-${new Date().toISOString().slice(0,10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      await DB.put(DB.STORES.settings, { key:'lastBackup', value:Date.now() });
      showLast(); UI.toast('Резервная копия сохранена', 'success');
    } catch (error) { console.error('[Backup] Export failed:', error); UI.toast('Не удалось создать резервную копию', 'error'); }
  }

  /* Объединяет копию с текущей базой: ничего не стирает, повторный импорт не даёт дублей */
  async function merge(data) {
    await Cloud.syncNow();   // сначала забрать то, что уже есть в облаке
    const valid = (list, key = 'id') => (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object' && x[key]);
    const norm = (v) => String(v || '').trim().toLowerCase();
    const current = await DB.getAll(DB.STORES.products);
    const ids = new Set(current.map((p) => p.id));
    const incoming = valid(data.products);
    const incomingIds = new Set(incoming.map((p) => p.id));
    const replaced = new Map();   // старый id -> id из копии
    let products = 0, sales = 0;

    for (const p of incoming) {
      if (ids.has(p.id)) continue;
      const rec = { ...p };
      for (const k of ['cost', 'price', 'qty', 'minQty']) rec[k] = Number(rec[k]) || 0;
      // тот же товар, заведённый заново вручную: берём его свежие цены и остаток
      const twin = current.find((c) => !incomingIds.has(c.id) && !replaced.has(c.id) && norm(c.name) === norm(p.name) && norm(c.sku) === norm(p.sku));
      if (twin) {
        Object.assign(rec, { cost: Number(twin.cost) || 0, price: Number(twin.price) || 0, qty: Number(twin.qty) || 0, photo: twin.photo || rec.photo, updatedAt: Date.now() });
        replaced.set(twin.id, p.id);
      }
      await DB.put(DB.STORES.products, rec);
      if (twin) await DB.remove(DB.STORES.products, twin.id);
      products++;
    }

    const have = new Set((await DB.getAll(DB.STORES.sales)).map((s) => s.id));
    for (const s of await DB.getAll(DB.STORES.sales)) {
      if (replaced.has(s.productId)) await DB.put(DB.STORES.sales, { ...s, productId: replaced.get(s.productId) });
    }
    for (const s of valid(data.sales)) if (!have.has(s.id)) { await DB.put(DB.STORES.sales, s); sales++; }

    for (const st of valid(data.settings, 'key')) {
      const old = await DB.get(DB.STORES.settings, st.key);
      if (st.key === 'expenses' && Array.isArray(st.value)) {
        const list = old?.value || [];
        const seen = new Set(list.map((e) => e.id));
        await DB.put(DB.STORES.settings, { key: 'expenses', value: [...list, ...st.value.filter((e) => e && !seen.has(e.id))] });
      } else if (!old) await DB.put(DB.STORES.settings, st);
    }
    for (const [storeName, listName] of [
      ['movements', 'movements'], ['suppliers', 'suppliers'],
      ['purchaseOrders', 'purchaseOrders'], ['customers', 'customers']
    ]) {
      const incoming = valid(data[listName]);
      const store = DB.STORES[storeName];
      const existing = new Set((await DB.getAll(store)).map((row) => row.id));
      for (const row of incoming) if (!existing.has(row.id)) await DB.put(store, row);
    }
    return { products, sales };
  }

  async function importJSON(file) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || data.app !== 'PRIME_MOTO_CRM' || !Array.isArray(data.products) || (data.sales != null && !Array.isArray(data.sales))) {
        UI.toast('Неверный формат резервной копии', 'error'); return;
      }
      UI.confirm(`Добавить из копии ${data.products.length} товаров и ${(data.sales || []).length} продаж? Текущие данные не удаляются.`, async () => {
        try {
          const r = await merge(data);
          UI.toast(`Добавлено: товаров ${r.products}, продаж ${r.sales}`, 'success', 5000);
          App.refresh();
          Cloud.syncNow();
        } catch (error) { console.error('[Backup] Import failed:', error); UI.toast('Импорт прерван, загрузите файл ещё раз: ' + (error?.message || error), 'error', 6000); }
      }, 'Импортировать');
    } catch (error) { UI.toast('Ошибка чтения файла', 'error'); console.error('[Backup] Parse failed:', error); }
  }

  async function exportCSV() {
    try {
      const sales = (await DB.getAll(DB.STORES.sales)).filter((s) => s && typeof s === 'object').sort((a,b) => Sales.toTimestamp(b.date)-Sales.toTimestamp(a.date));
      if (!sales.length) { UI.toast('Нет продаж для экспорта', 'error'); return; }
      const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
      const head = ['Дата','Время','Товар','Артикул','Кол-во','Цена','Скидка','Выручка','Прибыль','Оплата'];
      const rows = sales.map((s) => [Sales.toTimestamp(s.date) ? UI.fmtDate(Sales.toTimestamp(s.date)) : '', Sales.toTimestamp(s.date) ? UI.fmtTime(Sales.toTimestamp(s.date)) : '', s.productName || s.name || 'Товар', s.sku || '', s.qty || 0, s.price || 0, s.discountAmount || 0, s.revenue || 0, s.profit || 0, Sales.payName(s.payment)].map(q).join(';'));
      const csv = '\uFEFF' + [head.map(q).join(';'), ...rows].join('\r\n');
      const blob = new Blob([csv], { type:'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href=url; a.download=`prime-moto-sales-${new Date().toISOString().slice(0,10)}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url),1000);
      UI.toast('CSV сохранён', 'success');
    } catch (error) { console.error('[Backup] CSV failed:', error); UI.toast('Не удалось создать CSV', 'error'); }
  }

  async function showLast() { const el=document.getElementById('lastBackup'); if(!el)return; const rec=await DB.get(DB.STORES.settings,'lastBackup'); el.textContent=rec?`Последняя копия: ${UI.fmtDate(rec.value)}`:'Копия ещё не делалась — сохраните её, чтобы не потерять данные'; }
  async function remind() { const [rec,sales]=await Promise.all([DB.get(DB.STORES.settings,'lastBackup'),DB.count(DB.STORES.sales)]); if(!sales)return; if(!rec||Date.now()-rec.value>7*864e5)UI.toast('💾 Сделайте резервную копию (Ещё → Экспорт)','warn',4500); }
  return { exportJSON, exportCSV, importJSON, showLast, remind };
})();
