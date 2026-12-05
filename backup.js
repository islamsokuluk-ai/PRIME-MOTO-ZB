/* ============================================================
   PRIME MOTO CRM — Резервное копирование (экспорт/импорт JSON)
   ============================================================ */

const Backup = (() => {

  /* ---- Экспорт всей базы в JSON-файл ---- */
  async function exportJSON() {
    const [products, sales, settings] = await Promise.all([
      DB.getAll(DB.STORES.products),
      DB.getAll(DB.STORES.sales),
      DB.getAll(DB.STORES.settings)
    ]);

    const payload = {
      app: 'PRIME_MOTO_CRM',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      products, sales, settings
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `prime-moto-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    await DB.put(DB.STORES.settings, { key: 'lastBackup', value: Date.now() });
    showLast();
    UI.toast('Резервная копия сохранена', 'success');
  }

  /* ---- Импорт из JSON ---- */
  async function importJSON(file) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!data || !Array.isArray(data.products)) {
        UI.toast('Неверный формат файла', 'error');
        return;
      }

      UI.confirm(
        `Импортировать ${data.products.length} товаров и ${(data.sales || []).length} продаж? Текущие данные будут заменены.`,
        async () => {
          await DB.wipe();
          for (const p of data.products) await DB.put(DB.STORES.products, p);
          for (const s of (data.sales || [])) await DB.put(DB.STORES.sales, s);
          for (const st of (data.settings || [])) await DB.put(DB.STORES.settings, st);
          UI.toast('Данные восстановлены', 'success');
          App.refresh();
        },
        'Импортировать'
      );
    } catch (e) {
      UI.toast('Ошибка чтения файла', 'error');
      console.error(e);
    }
  }

  /* ---- Экспорт продаж в CSV (открывается в Excel) ---- */
  async function exportCSV() {
    const sales = (await DB.getAll(DB.STORES.sales)).sort((a, b) => a.date - b.date);
    if (!sales.length) { UI.toast('Нет продаж для экспорта', 'error'); return; }
    const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const head = ['Дата', 'Время', 'Товар', 'Артикул', 'Кол-во', 'Цена', 'Скидка', 'Выручка', 'Прибыль'];
    const rows = sales.map((s) => [
      UI.fmtDate(s.date), UI.fmtTime(s.date), s.productName, s.sku || '',
      s.qty, s.price, s.discountAmount || 0, s.revenue, s.profit
    ].map(q).join(';'));
    const csv = '\uFEFF' + [head.map(q).join(';'), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prime-moto-sales-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    UI.toast('CSV сохранён', 'success');
  }

  /* ---- Дата последней копии + напоминание ---- */
  async function showLast() {
    const el = document.getElementById('lastBackup');
    const rec = await DB.get(DB.STORES.settings, 'lastBackup');
    if (!el) return;
    el.textContent = rec ? `Последняя копия: ${UI.fmtDate(rec.value)}` : 'Копия ещё не делалась — сохраните её, чтобы не потерять данные';
  }

  async function remind() {
    const [rec, sales] = await Promise.all([DB.get(DB.STORES.settings, 'lastBackup'), DB.count(DB.STORES.sales)]);
    if (!sales) return;
    const old = !rec || Date.now() - rec.value > 7 * 864e5;
    if (old) UI.toast('💾 Сделайте резервную копию (Ещё → Экспорт)', 'warn', 4500);
  }

  return { exportJSON, exportCSV, importJSON, showLast, remind };
})();
