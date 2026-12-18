const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = {};
context.window = context;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'stats-engine.js'), 'utf8'), context);
const { StatsEngine } = context;

const sales = [
  { id: 's1', orderId: 'order-1', productId: 'p1', date: 1735689600000, qty: 2, cost: 50, revenue: 200, profit: 100 },
  { id: 's2', orderId: 'order-1', productId: 'p1', date: 1735689600000, qty: 1, cost: 20, revenue: 50, profit: 30 },
  { id: 'r1', type: 'return', returnId: 'return-1', returnOf: 's1', productId: 'p1', date: 1735776000000, qty: -1, cost: 50, revenue: -100, profit: -50 }
];

test('net revenue, COGS, profit and order/return counts reconcile returned stock', () => {
  const result = StatsEngine.summarize(sales, [
    { kind: 'opex', amount: 20 },
    { kind: 'purchase', amount: 200 }
  ]);

  assert.equal(result.grossRevenue, 250);
  assert.equal(result.returnedRevenue, 100);
  assert.equal(result.revenue, 150);
  assert.equal(result.grossCogs, 120);
  assert.equal(result.returnedCogs, 50);
  assert.equal(result.cogs, 70);
  assert.equal(result.grossProfit, 80);
  assert.equal(result.opex, 20);
  assert.equal(result.netProfit, 60);
  assert.equal(result.purchases, 200);
  assert.equal(result.orderCount, 1);
  assert.equal(result.returnCount, 1);
  assert.equal(result.units, 2);
  assert.equal(result.averageCheck, 150);
});

test('product analysis nets returns and flags unsold and critically low stock', () => {
  const result = StatsEngine.productPerformance(sales, [
    { id: 'p1', name: 'Фара', qty: 2, minQty: 2, cost: 50 },
    { id: 'p2', name: 'Зеркало', qty: 4, minQty: 1, cost: 30 }
  ]);

  assert.equal(result.products[0].soldUnits, 3);
  assert.equal(result.products[0].returnedUnits, 1);
  assert.equal(result.products[0].units, 2);
  assert.equal(result.products[0].revenue, 150);
  assert.equal(result.products[0].profit, 80);
  assert.deepEqual([...result.lowStock].map((product) => product.id), ['p1']);
  assert.deepEqual([...result.notSold].map((product) => product.id), ['p2']);
});

test('calendar periods use local day boundaries and comparable periods', () => {
  const now = new Date(2025, 2, 5, 13, 30).getTime();
  const result = StatsEngine.period('today', now);
  const midnight = new Date(2025, 2, 5).getTime();

  assert.equal(result.from, midnight);
  assert.equal(result.previous.from, midnight - 864e5);
  assert.equal(result.previous.to, midnight);
  assert.equal(result.days, 1);
});

test('inventory insights classify revenue and calculate replenishment after returns', () => {
  const from = 1000;
  const to = from + 30 * 864e5;
  const result = StatsEngine.inventoryInsights([
    { id: 'a-sale', productId: 'a', productName: 'A', date: from + 100, qty: 30, revenue: 3700, profit: 1000 },
    { id: 'b-sale', productId: 'b', productName: 'B', date: from + 200, qty: 10, revenue: 1000, profit: 500 },
    { id: 'b-return', productId: 'b', productName: 'B', type: 'return', date: from + 300, qty: -1, revenue: -100, profit: -50 }
  ], [
    { id: 'c', name: 'C', qty: 0 },
    { id: 'b', name: 'B', qty: 2 },
    { id: 'a', name: 'A', qty: 2 }
  ], from, to, 14);

  assert.deepEqual(result.abc.map((row) => row.abc), ['A', 'B', 'C']);
  assert.equal(result.replenishment[0].id, 'a');
  assert.equal(result.replenishment[0].daysOfStock, 2);
  assert.equal(result.replenishment[0].recommendedPurchase, 12);
  assert.equal(result.replenishment.find((row) => row.id === 'b').dailySales, 0.3);
  assert.equal(result.replenishment.find((row) => row.id === 'b').recommendedPurchase, 3);
});

