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
      version: '1.0.0',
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

  return { exportJSON, importJSON };
})();
