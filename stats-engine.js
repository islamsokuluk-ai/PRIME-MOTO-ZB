/* PRIME MOTO CRM — pure calculations used by reports and tests. */
(() => {
  const DAY = 864e5;
  const number = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  };
  const isReturn = (sale) => sale?.type === 'return' || sale?.isReturn === true;
  const timestamp = (value) => {
    const n = typeof value === 'number' ? value : Date.parse(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const sum = (items, fn) => items.reduce((total, item) => total + fn(item), 0);

  function summarize(sales, expenses) {
    const rows = (sales || []).filter(Boolean);
    const sold = rows.filter((sale) => !isReturn(sale));
    const returned = rows.filter(isReturn);
    const allExpenses = (expenses || []).filter(Boolean);
    const cleanExpenses = allExpenses.filter((expense) => expense.kind !== 'purchase' && expense.kind !== 'return');
    const orderCount = new Set(sold.map((sale) => sale.orderId || sale.id)).size;
    const returnCount = new Set(returned.map((sale) => sale.returnId || sale.id)).size;
    const grossRevenue = sum(sold, (sale) => number(sale.revenue));
    const returnedRevenue = sum(returned, (sale) => Math.abs(number(sale.revenue)));
    const grossCogs = sum(sold, (sale) => Math.abs(number(sale.cost) * number(sale.qty)));
    const returnedCogs = sum(returned, (sale) => Math.abs(number(sale.cost) * number(sale.qty)));
    const revenue = grossRevenue - returnedRevenue;
    const cogs = grossCogs - returnedCogs;
    const grossProfit = revenue - cogs;
    const opex = sum(cleanExpenses, (expense) => number(expense.amount));

    return {
      grossRevenue, returnedRevenue, revenue, grossCogs, returnedCogs, cogs,
      grossProfit, opex, netProfit: grossProfit - opex,
      purchases: sum(allExpenses.filter((expense) => expense.kind === 'purchase'), (expense) => number(expense.amount)),
      orderCount, returnCount,
      units: sum(rows, (sale) => number(sale.qty)),
      averageCheck: orderCount ? revenue / orderCount : 0
    };
  }

  function period(range, now = Date.now(), custom = null, earliest = null) {
    const today = new Date(now);
    const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    let from = startOfDay, to = now + 1;

    if (range === 'yesterday') {
      from -= DAY;
      to = startOfDay;
    } else if (range === 'week') {
      const weekday = (today.getDay() + 6) % 7;
      from = startOfDay - weekday * DAY;
    } else if (range === 'month') {
      from = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
    } else if (range === 'year') {
      from = new Date(today.getFullYear(), 0, 1).getTime();
    } else if (range === 'custom' && custom) {
      from = new Date(custom.from + 'T00:00:00').getTime();
      to = new Date(custom.to + 'T00:00:00').getTime() + DAY;
    } else if (range === 'all') {
      from = earliest ? new Date(earliest).setHours(0, 0, 0, 0) : startOfDay;
      return { from, to, previous: null, days: Math.max(1, Math.ceil((to - from) / DAY)) };
    }

    if (range === 'today') {
      return { from, to, previous: { from: from - DAY, to: from }, days: 1 };
    }
    const span = to - from;
    return {
      from, to, previous: { from: from - span, to: from },
      days: Math.max(1, Math.ceil(span / DAY))
    };
  }

  function productPerformance(sales, products) {
    const byId = new Map();
    (sales || []).filter(Boolean).forEach((sale) => {
      const id = sale.productId || '';
      const row = byId.get(id) || {
        id, name: String(sale.productName || sale.name || 'Товар'),
        soldUnits: 0, returnedUnits: 0, units: 0, revenue: 0, profit: 0
      };
      if (isReturn(sale)) row.returnedUnits += Math.abs(number(sale.qty));
      else row.soldUnits += Math.max(0, number(sale.qty));
      row.units += number(sale.qty);
      row.revenue += number(sale.revenue);
      row.profit += number(sale.profit);
      byId.set(id, row);
    });

    const performance = (products || []).map((product) => {
      const salesRow = byId.get(product.id);
      return {
        id: product.id,
        name: String(product.name || 'Товар'),
        soldUnits: salesRow?.soldUnits || 0,
        returnedUnits: salesRow?.returnedUnits || 0,
        units: salesRow?.units || 0,
        revenue: salesRow?.revenue || 0,
        profit: salesRow?.profit || 0,
        stock: number(product.qty),
        minQty: number(product.minQty),
        cost: number(product.cost),
        stockValue: number(product.qty) * number(product.cost)
      };
    });
    return {
      products: performance,
      topByUnits: performance.filter((product) => product.soldUnits > 0).sort((a, b) => b.soldUnits - a.soldUnits),
      topByProfit: performance.filter((product) => product.soldUnits > 0).sort((a, b) => b.profit - a.profit),
      notSold: performance.filter((product) => product.stock > 0 && product.soldUnits === 0),
      lowStock: performance.filter((product) => product.stock <= product.minQty)
    };
  }

  function inventoryInsights(sales, products, from, to, targetDays = 14) {
    const days = Math.max(1, (to - from) / DAY);
    const performance = productPerformance(
      (sales || []).filter((sale) => {
        const date = timestamp(sale?.date);
        return date >= from && date < to;
      }),
      products
    ).products.sort((a, b) => Math.max(0, b.revenue) - Math.max(0, a.revenue) || a.name.localeCompare(b.name));
    const totalRevenue = performance.reduce((total, product) => total + Math.max(0, product.revenue), 0);
    let cumulativeRevenue = 0;
    const rows = performance.map((product) => {
      const revenue = Math.max(0, product.revenue);
      const cumulativeBefore = totalRevenue ? cumulativeRevenue / totalRevenue : 0;
      cumulativeRevenue += revenue;
      const share = totalRevenue ? revenue / totalRevenue : 0;
      const cumulativeShare = totalRevenue ? cumulativeRevenue / totalRevenue : 0;
      const netUnits = Math.max(0, product.soldUnits - product.returnedUnits);
      const dailySales = netUnits / days;
      return {
        ...product,
        revenueShare: share,
        cumulativeRevenueShare: cumulativeShare,
        abc: !totalRevenue ? 'C' : cumulativeBefore < 0.8 ? 'A' : cumulativeBefore < 0.95 ? 'B' : 'C',
        dailySales,
        daysOfStock: dailySales > 0 ? product.stock / dailySales : null,
        recommendedPurchase: dailySales > 0 ? Math.max(0, Math.ceil(targetDays * dailySales - product.stock)) : 0
      };
    });
    return {
      days,
      targetDays,
      abc: rows,
      replenishment: rows.filter((product) => product.recommendedPurchase > 0)
        .sort((a, b) => a.daysOfStock - b.daysOfStock || b.dailySales - a.dailySales)
    };
  }

  function bucketStart(timestampValue, grouping) {
    const date = new Date(timestampValue);
    if (grouping === 'week') {
      const weekday = (date.getDay() + 6) % 7;
      return new Date(date.getFullYear(), date.getMonth(), date.getDate() - weekday).getTime();
    }
    if (grouping === 'month') return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  }

  function bucketNext(timestampValue, grouping) {
    const date = new Date(timestampValue);
    if (grouping === 'week') return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7).getTime();
    if (grouping === 'month') return new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime();
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
  }

  function buckets(sales, expenses, from, to, grouping) {
    const map = new Map();
    for (let cursor = bucketStart(from, grouping), guard = 0; cursor < to && guard < 4000; guard++) {
      const date = new Date(cursor);
      const label = grouping === 'month'
        ? date.toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' })
        : date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
      map.set(cursor, {
        from: cursor, to: bucketNext(cursor, grouping), label, revenue: 0,
        profit: 0, expenses: 0, purchases: 0, orders: new Set(), returns: new Set()
      });
      cursor = bucketNext(cursor, grouping);
    }

    (sales || []).forEach((sale) => {
      const row = map.get(bucketStart(timestamp(sale.date), grouping));
      if (!row) return;
      row.revenue += number(sale.revenue);
      row.profit += number(sale.profit);
      if (isReturn(sale)) row.returns.add(sale.returnId || sale.id);
      else row.orders.add(sale.orderId || sale.id);
    });
    (expenses || []).filter(Boolean).forEach((expense) => {
      const row = map.get(bucketStart(timestamp(expense.date), grouping));
      if (!row || expense.kind === 'return') return;
      if (expense.kind === 'purchase') row.purchases += number(expense.amount);
      else row.expenses += number(expense.amount);
    });

    return [...map.values()].map((row) => ({
      ...row, orderCount: row.orders.size, returnCount: row.returns.size
    }));
  }

  window.StatsEngine = Object.freeze({ isReturn, summarize, period, productPerformance, inventoryInsights, buckets });
})();
