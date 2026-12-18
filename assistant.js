/* ============================================================
   PRIME MOTO CRM 2.0 — локальный помощник по данным магазина
   Работает без отправки данных во внешние сервисы.
   ============================================================ */
const Assistant = (() => {
  function safeText(value) { return String(value || '').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function bullet(items) { return items.map((item) => `• ${item}`).join('\n'); }
  async function answer(question) {
    const q = String(question || '').trim().toLowerCase();
    if (!q) return 'Напишите вопрос о продажах, прибыли, остатках или закупках.';
    const [products, sales, expenses, replenish] = await Promise.all([
      Products.all(), Sales.all(), Finance.all(), Inventory.replenishment()
    ]);
    const low = products.filter((p) => Products.isLow(p));
    const units = products.reduce((sum, p) => sum + (Number(p.qty) || 0), 0);
    const stockValue = products.reduce((sum, p) => sum + Products.stockValue(p), 0);
    const weekFrom = Date.now() - 7 * 864e5;
    const monthFrom = Date.now() - 30 * 864e5;
    const weekSales = sales.filter((s) => s.date >= weekFrom);
    const weekRevenue = weekSales.reduce((sum, s) => sum + (s.type === 'return' ? 0 : Number(s.revenue) || 0), 0);
    const weekProfit = weekSales.reduce((sum, s) => sum + (Number(s.profit) || 0), 0);
    const opex = expenses.filter((e) => e.kind !== 'purchase' && e.date >= weekFrom).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const monthSales = sales.filter((s) => s.date >= monthFrom);
    const monthRevenue = monthSales.reduce((sum, s) => sum + (s.type === 'return' ? 0 : Number(s.revenue) || 0), 0);
    const monthProfit = monthSales.reduce((sum, s) => sum + (Number(s.profit) || 0), 0);
    const top = Stats.topProducts(sales, 5);
    const weak = products.filter((p) => (Number(p.qty) || 0) > 0 && !sales.some((s) => s.productId === p.id && s.date >= monthFrom)).slice(0, 8);
    if (/докуп|закуп|заканч|низк|остат/.test(q)) {
      if (replenish.length) return `Рекомендовано к закупке ${replenish.length} позиций:\n${bullet(replenish.slice(0, 12).map((p) => `${p.name}: купить ${p.recommend} шт${p.incoming ? `; уже заказано ${p.incoming} шт` : ''}`))}`;
      return low.length ? `Низкий остаток: ${low.length} позиций. Автоматический прогноз сейчас не показывает дополнительной закупки по спросу за 30 дней.` : 'Критической закупки по прогнозу за последние 30 дней нет.';
    }
    if (/склад|запас|товар|каталог/.test(q)) {
      return `В каталоге ${products.length} позиций и ${UI.num(units)} единиц товара. Закупочная стоимость остатков: ${UI.money(stockValue)}. Низкий остаток: ${low.length} позиций.`;
    }
    if (/недел|разбор/.test(q)) {
      return `За последние 7 дней выручка составила ${UI.money(weekRevenue)}, валовая прибыль — ${UI.money(weekProfit)}, учтённые операционные расходы — ${UI.money(opex)}.\nЛидеры продаж:\n${bullet(top.slice(0, 5).map((p) => `${p.name}: ${UI.num(p.units)} шт`))}`;
    }
    if (/теря|убыт|расход|марж|прибыл|выруч|заработ/.test(q)) {
      return `За 30 дней выручка: ${UI.money(monthRevenue)}, валовая прибыль: ${UI.money(monthProfit)}. Проверьте также товары с низкой маржой и незапланированные расходы.\nНет продаж за месяц у ${weak.length} товаров с остатком.${weak.length ? '\n' + bullet(weak.map((p) => p.name)) : ''}`;
    }
    if (/топ|популяр|лучше прода/.test(q)) {
      return top.length ? `Лидеры по проданному количеству:\n${bullet(top.map((p, i) => `${i + 1}. ${p.name} — ${UI.num(p.units)} шт`))}` : 'Пока недостаточно продаж.';
    }
    if (/залеж|не прода/.test(q)) {
      return weak.length ? `Товары с остатком и без продаж за 30 дней:\n${bullet(weak.map((p) => `${p.name}: ${p.qty} шт на ${UI.money((Number(p.cost) || 0) * (Number(p.qty) || 0))}`))}` : 'Залежавшихся товаров с остатком по продажам за 30 дней не найдено.';
    }
    const found = products.filter((p) => p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q)).slice(0, 5);
    if (found.length) return found.map((p) => `${p.name}: остаток ${UI.num(p.qty)} шт, цена ${UI.money(p.price)}, прибыль с единицы ${UI.money(Products.profitPerUnit(p))}.`).join('\n');
    return 'Могу подсказать по остаткам, закупке, прибыли, расходам, залежам и лидерам продаж. Попробуйте: «Что докупить?», «Разбор недели» или «Где я теряю деньги?»';
  }
  function bind() {
    const ask = document.getElementById('assistantAsk');
    const input = document.getElementById('assistantQuestion');
    const output = document.getElementById('assistantAnswer');
    if (!ask || !input || !output) return;
    const run = async () => {
      output.textContent = 'Анализирую данные магазина…';
      output.textContent = await answer(input.value);
    };
    if (!ask.dataset.bound) {
      ask.dataset.bound = '1';
      ask.addEventListener('click', run);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run(); } });
      document.querySelectorAll('[data-assistant-prompt]').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.assistantPrompt; run(); }));
    }
  }
  return { answer, bind };
})();
