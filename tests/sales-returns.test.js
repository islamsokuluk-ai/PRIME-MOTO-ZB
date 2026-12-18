const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function createSalesModule({ failAdd = false } = {}) {
  const sale = {
    id: 'sale-1', orderId: 'order-1', productId: 'product-1',
    productName: 'Фара', qty: 2, cost: 50, revenue: 200, profit: 100,
    discountAmount: 10, date: 1000
  };
  const records = [sale];
  const calls = [];
  let nextId = 0;
  const context = {
    DB: {
      STORES: { sales: 'sales' },
      get: async (_store, id) => records.find((row) => row.id === id),
      getAll: async () => records,
      add: async (_store, row) => {
        if (failAdd) throw new Error('write failed');
        records.push(row);
      },
      remove: async (_store, id) => {
        const index = records.findIndex((row) => row.id === id);
        if (index >= 0) records.splice(index, 1);
      },
      uid: (prefix) => `${prefix}-${++nextId}`
    },
    Products: {
      byId: async () => ({ id: 'product-1' }),
      restock: async (...args) => { calls.push(['restock', ...args]); },
      decrease: async (...args) => { calls.push(['decrease', ...args]); }
    },
    UI: {},
    App: {},
    document: {}
  };
  vm.createContext(context);
  const source = fs.readFileSync(path.join(__dirname, '..', 'sales.js'), 'utf8') + '\nglobalThis.testSales = Sales;';
  vm.runInContext(source, context);
  return { Sales: context.testSales, records, calls };
}

test('return creates one negative reversal and restores the returned quantity', async () => {
  const { Sales, records, calls } = createSalesModule();

  const result = await Sales.returnSale('sale-1');
  const reversal = records.find((row) => row.type === 'return');

  assert.equal(result.status, 'returned');
  assert.equal(reversal.returnOf, 'sale-1');
  assert.equal(reversal.qty, -2);
  assert.equal(reversal.revenue, -200);
  assert.equal(reversal.profit, -100);
  assert.deepEqual(calls[0], ['restock', 'product-1', 2, null, false]);
  assert.equal((await Sales.returnSale('sale-1')).status, 'already-returned');
  assert.equal(records.filter((row) => row.type === 'return').length, 1);
  assert.equal(calls.length, 1);
});

test('failed return write rolls the stock restoration back', async () => {
  const { Sales, calls } = createSalesModule({ failAdd: true });

  await assert.rejects(Sales.returnSale('sale-1'), /write failed/);
  assert.equal(calls[0][0], 'restock');
  assert.equal(calls[1][0], 'decrease');
  assert.equal(calls[1][2], 2);
});
