/* ============================================================
   PRIME MOTO CRM — Резервное копирование
   ============================================================ */
const Backup = (() => {
  async function exportJSON() {
    try {
      const [products, sales, settings] = await Promise.all([
        DB.getAll(DB.STORES.products), DB.getAll(DB.STORES.sales), DB.getAll(DB.STORES.settings)
      ]);
      const payload = { app:'PRIME_MOTO_CRM', version:APP_VERSION, exportedAt:new Date().toISOString(), products:Array.isArray(products)?products:[], sales:Array.isArray(sales)?sales:[], settings:Array.isArray(settings)?settings:[] };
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

  async function importJSON(file) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || data.app !== 'PRIME_MOTO_CRM' || !Array.isArray(data.products) || (data.sales != null && !Array.isArray(data.sales))) {
        UI.toast('Неверный формат резервной копии', 'error'); return;
      }
      UI.confirm(`Импортировать ${data.products.length} товаров и ${(data.sales || []).length} продаж? Текущие данные будут заменены.`, async () => {
        try {
          await DB.wipe();
          for (const p of data.products) if (p && typeof p === 'object' && p.id) await DB.put(DB.STORES.products, p);
          for (const s of (data.sales || [])) if (s && typeof s === 'object' && s.id) await DB.put(DB.STORES.sales, s);
          for (const st of (data.settings || [])) if (st && typeof st === 'object' && st.key) await DB.put(DB.STORES.settings, st);
          UI.toast('Данные восстановлены', 'success'); App.refresh();
        } catch (error) { console.error('[Backup] Import failed:', error); UI.toast('Импорт прерван. Оригинальная база могла быть повреждена; сделайте резервную копию.', 'error', 6000); }
      }, 'Импортировать');
    } catch (error) { UI.toast('Ошибка чтения файла', 'error'); console.error('[Backup] Parse failed:', error); }
  }

  async function exportCSV() {
    try {
      const sales = (await DB.getAll(DB.STORES.sales)).filter((s) => s && typeof s === 'object').sort((a,b) => Sales.toTimestamp(b.date)-Sales.toTimestamp(a.date));
      if (!sales.length) { UI.toast('Нет продаж для экспорта', 'error'); return; }
      const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
      const head = ['Дата','Время','Товар','Артикул','Кол-во','Цена','Скидка','Выручка','Прибыль'];
      const rows = sales.map((s) => [Sales.toTimestamp(s.date) ? UI.fmtDate(Sales.toTimestamp(s.date)) : '', Sales.toTimestamp(s.date) ? UI.fmtTime(Sales.toTimestamp(s.date)) : '', s.productName || s.name || 'Товар', s.sku || '', s.qty || 0, s.price || 0, s.discountAmount || 0, s.revenue || 0, s.profit || 0].map(q).join(';'));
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
