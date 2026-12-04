/* ============================================================
   PRIME MOTO CRM 2.0 — локальный помощник по данным магазина
   Работает без отправки данных во внешние сервисы.
   ============================================================ */
const Assistant = (() => {
  async function answer(question) {
    const q = String(question || '').trim().toLowerCase();
    if (!q) return 'Напишите вопрос о продажах, прибыли, остатках или товарах.';
    if (!Team.can('manageFinance') && /(прибыл|выруч|расход|заработ)/.test(q)) return 'Финансовые показатели доступны администратору и владельцу.';
    const products = await Products.all();
    const sales = await Sales.all();
    const month = await Finance.summary('month');
    const low = products.filter((p) => Products.isLow(p));
    const units = products.reduce((a, p) => a + (Number(p.qty) || 0), 0);
    const stockValue = products.reduce((a, p) => a + Products.stockValue(p), 0);
    const top = Stats.topProducts(sales, 3);

    if (/низк|заканч|закупить|остат/.test(q)) {
      if (!low.length) return `По минимальному остатку всё спокойно. В каталоге ${products.length} позиций и ${UI.num(units)} единиц товара.`;
      return `Нужно проверить ${low.length} позиций:\n${low.slice(0, 8).map((p) => `• ${p.name}: ${UI.num(p.qty)} шт. (минимум ${UI.num(p.minQty)} шт.)`).join('\n')}`;
    }
    if (/склад|запас|товар|каталог/.test(q)) {
      return `Сейчас в каталоге ${products.length} позиций, всего ${UI.num(units)} единиц.${Team.can('manageFinance') ? ` Закупочная стоимость остатков — ${UI.money(stockValue)}.` : ''} Позиций с низким остатком: ${low.length}.`;
    }
    if (/расход/.test(q)) return `Расходы за текущий месяц: ${UI.money(month.expenses)}. Чистая прибыль после учтённых расходов: ${UI.money(month.net)}.`;
    if (/прибыл|выруч|продаж|заработ/.test(q)) return `За текущий месяц выручка после возвратов составила ${UI.money(month.revenue)}, валовая прибыль — ${UI.money(month.profit)}, расходы — ${UI.money(month.expenses)}, чистая прибыль — ${UI.money(month.net)}.`;
    if (/топ|популяр|лучше прода/.test(q)) return top.length ? `Лидеры по проданному количеству:\n${top.map((x, i) => `${i + 1}. ${x.name} — ${UI.num(x.units)} шт`).join('\n')}` : 'Пока недостаточно продаж для рейтинга.';
    const found = products.filter((p) => p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q)).slice(0, 5);
    if (found.length) return found.map((p) => `${p.name}: остаток ${UI.num(p.qty)} шт, продажа ${UI.money(p.price)}, прибыль с единицы ${UI.money(Products.profitPerUnit(p))}.`).join('\n');
    return 'Я пока работаю в локальном режиме и отвечаю по данным CRM. Попробуйте спросить: «Какие товары заканчиваются?», «Какая чистая прибыль за месяц?» или «Что продаётся лучше всего?»';
  }
  function bind() {
    const ask = document.getElementById('assistantAsk'); const input = document.getElementById('assistantQuestion'); const output = document.getElementById('assistantAnswer');
    const run = async () => { const q = input.value; output.textContent = 'Анализирую данные магазина…'; output.textContent = await answer(q); };
    ask?.addEventListener('click', run);
    input?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run(); } });
    document.querySelectorAll('[data-assistant-prompt]').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.assistantPrompt; run(); }));
  }
  return { answer, bind };
})();
