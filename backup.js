/* ============================================================
   PRIME MOTO CRM — Резервное копирование (экспорт/импорт JSON)
   ============================================================ */

const Backup = (() => {

  /* ---- Экспорт всей базы в JSON-файл ---- */
  async function exportJSON() {
    if (!Team.can('manageTeam')) { UI.toast('Резервная копия доступна владельцу', 'warn'); return; }
    const [products, sales, settings, expenses, returns, employees] = await Promise.all([
      DB.getAll(DB.STORES.products), DB.getAll(DB.STORES.sales), DB.getAll(DB.STORES.settings),
      DB.getAll(DB.STORES.expenses), DB.getAll(DB.STORES.returns), DB.getAll(DB.STORES.employees)
    ]);

    const payload = {
      app: 'PRIME_MOTO_CRM',
      version: '2.0.0',
      exportedAt: new Date().toISOString(),
      products, sales, settings, expenses, returns, employees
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

    UI.toast('Резервная копия сохранена', 'success');
  }

  /* ---- Импорт из JSON ---- */
  async function importJSON(file) {
    if (!Team.can('manageTeam')) { UI.toast('Импорт доступен владельцу', 'warn'); return; }
    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!data || !Array.isArray(data.products)) {
        UI.toast('Неверный формат файла', 'error');
        return;
      }

      UI.confirm(
        `Импортировать ${data.products.length} товаров, ${(data.sales || []).length} продаж и дополнительные данные CRM? Текущие данные будут заменены.`,
        async () => {
          await DB.wipe();
          for (const p of data.products) await DB.put(DB.STORES.products, p);
          for (const s of (data.sales || [])) await DB.put(DB.STORES.sales, s);
          for (const st of (data.settings || [])) await DB.put(DB.STORES.settings, st);
          for (const x of (data.expenses || [])) await DB.put(DB.STORES.expenses, x);
          for (const x of (data.returns || [])) await DB.put(DB.STORES.returns, x);
          for (const x of (data.employees || [])) await DB.put(DB.STORES.employees, x);
          await Team.init();
          Settings.refreshPermissions();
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

  return { exportJSON, importJSON };
})();
