import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type SampleDbId = 'retail_2025' | 'holiday_q4';

export interface SampleDbInfo {
  id: SampleDbId;
  label: string;
  description: string;
  filePath: string;
}

export interface ColumnSchema {
  name: string;
  type: string;
  isPrimaryKey: boolean;
  nullable: boolean;
}

export interface TableSchema {
  name: string;
  rowCount: number;
  columns: ColumnSchema[];
}

export interface HistoryItem {
  id: number;
  question: string;
  sqlQuery: string;
  status: 'success' | 'error';
  rowCount: number;
  executionMs: number;
  mode: 'demo' | 'ai';
  errorMessage: string;
  dbId: SampleDbId;
  createdAt: string;
}

export interface SavedQueryItem {
  id: number;
  title: string;
  question: string;
  sqlQuery: string;
  dbId: SampleDbId;
  createdAt: string;
}

export interface ReportHistoryItem {
  id: number;
  title: string;
  projectName: string;
  authorName: string;
  organizationName: string;
  dbId: SampleDbId;
  queryCount: number;
  exportFormat: string;
  status: string;
  reportJson: string;
  createdAt: string;
}

export interface TelemetrySummary {
  totalQueries: number;
  successfulQueries: number;
  failedQueries: number;
  avgExecutionMs: number;
  avgLlmLatencyMs: number;
  totalTokensUsed: number;
  cacheHits: number;
  cacheMisses: number;
}

export const ALLOWED_TABLES = [
  'regions',
  'customers',
  'products',
  'orders',
  'order_items',
  'payments',
] as const;

const DATA_DIR = path.resolve(process.cwd(), 'data');

export const SAMPLE_DATABASES: Record<SampleDbId, SampleDbInfo> = {
  retail_2025: {
    id: 'retail_2025',
    label: 'Retail Sales 2024–2025 (Default)',
    description:
      'Multi-year 2024–2025 retail analytics dataset across 6 tables (customers, products, orders, order_items, regions, payments).',
    filePath: path.join(DATA_DIR, 'querycart_demo.db'),
  },
  holiday_q4: {
    id: 'holiday_q4',
    label: 'Holiday Peak Q4 2025',
    description:
      'High-volume Q4 2025 promotional snapshot across the same 6-table relational schema.',
    filePath: path.join(DATA_DIR, 'querycart_q4_demo.db'),
  },
};

const HISTORY_DB_PATH = path.join(DATA_DIR, 'querycart_history.db');

export function resolveSampleDbId(raw?: string | null): SampleDbId {
  return raw === 'holiday_q4' ? 'holiday_q4' : 'retail_2025';
}

function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

function createSchemaTables(db: DatabaseSync): void {
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS regions (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      manager TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      segment TEXT NOT NULL,
      city TEXT NOT NULL,
      region_id INTEGER NOT NULL REFERENCES regions(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      unit_price REAL NOT NULL,
      unit_cost REAL NOT NULL,
      stock_qty INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      region_id INTEGER NOT NULL REFERENCES regions(id),
      order_date TEXT NOT NULL,
      status TEXT NOT NULL,
      total_amount REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES orders(id),
      product_id INTEGER NOT NULL REFERENCES products(id),
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      line_total REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES orders(id),
      method TEXT NOT NULL,
      status TEXT NOT NULL,
      amount REAL NOT NULL,
      paid_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(order_date);
    CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
    CREATE INDEX IF NOT EXISTS idx_orders_region ON orders(region_id);
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items(product_id);
    CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
  `);
}

function seedSampleDb(
  filePath: string,
  options: {
    seed: number;
    customerCount: number;
    productCount: number;
    orderCount: number;
    q4Only: boolean;
    multiYear: boolean;
  },
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new DatabaseSync(filePath);

  try {
    createSchemaTables(db);
    const existingOrders = db.prepare('SELECT COUNT(*) AS cnt FROM orders').get() as { cnt: number };
    const existingPayments = db.prepare('SELECT COUNT(*) AS cnt FROM payments').get() as { cnt: number };
    const has2024 = options.multiYear
      ? ((db.prepare("SELECT COUNT(*) AS cnt FROM orders WHERE order_date LIKE '2024-%'").get() as { cnt: number }).cnt > 0)
      : true;

    if (existingOrders.cnt >= options.orderCount && existingPayments.cnt >= options.orderCount && has2024) {
      return;
    }

    db.exec(
      'DELETE FROM payments; DELETE FROM order_items; DELETE FROM orders; DELETE FROM products; DELETE FROM customers; DELETE FROM regions;',
    );

    const rng = createRng(options.seed);

    const regions = [
      { id: 1, name: 'North America', code: 'NA', manager: 'Elena Rostova' },
      { id: 2, name: 'Europe', code: 'EU', manager: 'Marcus Vance' },
      { id: 3, name: 'Asia Pacific', code: 'APAC', manager: 'Kenji Takahashi' },
      { id: 4, name: 'Latin America', code: 'LATAM', manager: 'Sofia Morales' },
      { id: 5, name: 'Middle East & Africa', code: 'MEA', manager: 'Tariq Al-Mansoor' },
    ];
    const regionWeights = [0.36, 0.25, 0.21, 0.1, 0.08];

    const insertRegion = db.prepare('INSERT INTO regions (id, name, code, manager) VALUES (?, ?, ?, ?)');
    for (const r of regions) {
      insertRegion.run(r.id, r.name, r.code, r.manager);
    }

    const firstNames = [
      'Liam', 'Maya', 'Noah', 'Aria', 'Ethan', 'Zoe', 'Lucas', 'Nadia', 'Oliver', 'Hannah',
      'Caleb', 'Priya', 'Julian', 'Chloe', 'Mateo', 'Sana', 'Daniel', 'Amara', 'Leo', 'Clara',
    ];
    const lastNames = [
      'Carter', 'Patel', 'Nguyen', 'Kim', 'Rivera', 'Bennett', 'Okafor', 'Chen', 'Brooks', 'Singh',
      'Kowalski', 'Santos', 'Wright', 'Alvarez', 'Foster', 'Shah', 'Morita', 'Diaz', 'Hayes', 'Lin',
    ];
    const segments = ['Consumer', 'VIP', 'Small Business', 'Enterprise'];
    const citiesByRegion: Record<number, string[]> = {
      1: ['New York', 'San Francisco', 'Austin', 'Toronto', 'Chicago', 'Seattle'],
      2: ['London', 'Berlin', 'Paris', 'Amsterdam', 'Madrid', 'Zurich'],
      3: ['Tokyo', 'Singapore', 'Sydney', 'Seoul', 'Bengaluru', 'Melbourne'],
      4: ['Sao Paulo', 'Mexico City', 'Bogota', 'Santiago', 'Buenos Aires'],
      5: ['Dubai', 'Riyadh', 'Cairo', 'Cape Town', 'Nairobi'],
    };

    const insertCustomer = db.prepare(
      'INSERT INTO customers (id, name, email, segment, city, region_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const customerRegionMap = new Map<number, number>();
    for (let i = 1; i <= options.customerCount; i++) {
      const fn = pick(rng, firstNames);
      const ln = pick(rng, lastNames);
      const regionRoll = rng();
      let regionId = 1;
      let acc = 0;
      for (let rIdx = 0; rIdx < regionWeights.length; rIdx++) {
        acc += regionWeights[rIdx]!;
        if (regionRoll <= acc) {
          regionId = regions[rIdx]!.id;
          break;
        }
      }
      customerRegionMap.set(i, regionId);
      const segRoll = rng();
      const segment =
        segRoll < 0.52 ? segments[0]! : segRoll < 0.74 ? segments[1]! : segRoll < 0.9 ? segments[2]! : segments[3]!;
      const city = pick(rng, citiesByRegion[regionId]!);
      const month = String(1 + Math.floor(rng() * 12)).padStart(2, '0');
      const day = String(1 + Math.floor(rng() * 28)).padStart(2, '0');
      insertCustomer.run(
        i,
        `${fn} ${ln}`,
        `${fn.toLowerCase()}.${ln.toLowerCase()}${i}@example.com`,
        segment,
        city,
        regionId,
        `2023-${month}-${day}`,
      );
    }

    const catalogTemplates: Array<[string, string, number, number]> = [
      ['Electronics', 'Wireless Noise-Canceling Headphones', 229.99, 108.0],
      ['Electronics', '4K USB-C Smart Monitor 27"', 389.0, 210.0],
      ['Electronics', 'Mechanical Tactile Keyboard', 139.5, 58.0],
      ['Electronics', 'Portable NVMe SSD 2TB', 169.99, 89.0],
      ['Electronics', 'Smart Home Wi-Fi 7 Router', 249.0, 132.0],
      ['Electronics', 'Ergonomic Vertical Mouse', 79.99, 28.0],
      ['Electronics', 'GaN Fast Charger 140W', 64.99, 24.0],
      ['Electronics', 'Bluetooth Studio Speaker', 189.0, 86.0],
      ['Home & Kitchen', 'Espresso Barista Machine', 449.0, 230.0],
      ['Home & Kitchen', 'Ceramic Nonstick Cookware Set', 199.5, 92.0],
      ['Home & Kitchen', 'HEPA Air Purifier Pro', 219.0, 104.0],
      ['Home & Kitchen', 'Programmable Precision Kettle', 89.99, 34.0],
      ['Home & Kitchen', 'Cast Iron Dutch Oven 6Qt', 149.0, 62.0],
      ['Home & Kitchen', 'Stainless Vacuum Blender', 179.0, 84.0],
      ['Home & Kitchen', 'Smart LED Desk Lamp', 69.99, 25.0],
      ['Home & Kitchen', 'Linen Weighted Throw Blanket', 94.5, 39.0],
      ['Apparel', 'Merino Wool Crewneck Sweater', 118.0, 44.0],
      ['Apparel', 'Waterproof Trail Shell Jacket', 184.0, 76.0],
      ['Apparel', 'Stretch Commuter Chinos', 88.0, 31.0],
      ['Apparel', 'Organic Cotton Oxford Shirt', 74.0, 26.0],
      ['Apparel', 'Thermal Running Half-Zip', 79.0, 29.0],
      ['Apparel', 'Recycled Fleece Pullover', 92.0, 35.0],
      ['Apparel', 'Canvas Weekender Tote', 110.0, 41.0],
      ['Apparel', 'Leather Everyday Belt', 54.0, 18.0],
      ['Sports & Outdoors', 'Carbon Fiber Trekking Poles', 129.0, 52.0],
      ['Sports & Outdoors', 'Insulated Titanium Bottle 32oz', 48.0, 16.0],
      ['Sports & Outdoors', 'All-Weather Daypack 28L', 145.0, 59.0],
      ['Sports & Outdoors', 'Cork Alignment Yoga Mat', 84.0, 30.0],
      ['Sports & Outdoors', 'Adjustable Dumbbell Pair', 279.0, 145.0],
      ['Sports & Outdoors', 'Ultralight Camping Lantern', 59.0, 21.0],
      ['Sports & Outdoors', 'Cycling Commuter Helmet', 115.0, 46.0],
      ['Sports & Outdoors', 'Foam Recovery Roller', 39.0, 12.0],
      ['Office & Books', 'Standing Desk Converter', 259.0, 128.0],
      ['Office & Books', 'Lumbar Mesh Task Chair', 329.0, 165.0],
      ['Office & Books', 'Dotted Hardcover Field Journal', 24.5, 6.5],
      ['Office & Books', 'Fountain Pen Gift Set', 68.0, 24.0],
      ['Office & Books', 'SQL & Analytics Handbook', 49.99, 14.0],
      ['Office & Books', 'Dual Monitor Gas Arm', 109.0, 42.0],
      ['Office & Books', 'Acoustic Desk Divider', 89.0, 34.0],
      ['Office & Books', 'Magnetic Glass Whiteboard', 134.0, 55.0],
    ];

    const insertProduct = db.prepare(
      'INSERT INTO products (id, sku, name, category, unit_price, unit_cost, stock_qty) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const productsList: Array<{ id: number; unitPrice: number }> = [];
    for (let i = 1; i <= options.productCount; i++) {
      const tmpl = catalogTemplates[(i - 1) % catalogTemplates.length]!;
      const suffix = i > catalogTemplates.length ? ` v${Math.ceil(i / catalogTemplates.length)}` : '';
      const sku = `QC-${String(1000 + i)}`;
      const stockQty = 8 + Math.floor(rng() * 180);
      insertProduct.run(i, sku, `${tmpl[1]}${suffix}`, tmpl[0], tmpl[2], tmpl[3], stockQty);
      productsList.push({ id: i, unitPrice: tmpl[2] });
    }

    const monthWeights = options.q4Only
      ? [
          { month: 10, weight: 0.25 },
          { month: 11, weight: 0.36 },
          { month: 12, weight: 0.39 },
        ]
      : [
          { month: 1, weight: 0.055 },
          { month: 2, weight: 0.055 },
          { month: 3, weight: 0.07 },
          { month: 4, weight: 0.075 },
          { month: 5, weight: 0.08 },
          { month: 6, weight: 0.082 },
          { month: 7, weight: 0.08 },
          { month: 8, weight: 0.083 },
          { month: 9, weight: 0.085 },
          { month: 10, weight: 0.095 },
          { month: 11, weight: 0.115 },
          { month: 12, weight: 0.125 },
        ];

    const pickMonth = () => {
      const roll = rng();
      let acc = 0;
      for (const m of monthWeights) {
        acc += m.weight;
        if (roll <= acc) return m.month;
      }
      return monthWeights[monthWeights.length - 1]!.month;
    };

    const insertOrder = db.prepare(
      'INSERT INTO orders (id, customer_id, region_id, order_date, status, total_amount) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const insertItem = db.prepare(
      'INSERT INTO order_items (id, order_id, product_id, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const insertPayment = db.prepare(
      'INSERT INTO payments (id, order_id, method, status, amount, paid_at) VALUES (?, ?, ?, ?, ?, ?)',
    );

    const paymentMethods = ['Card', 'PayPal', 'Apple Pay', 'Wire Transfer'] as const;
    // Products 35..40 intentionally sell more in 2024 and decline in 2025 so declining-sales queries have genuine findings
    const decliningProductIds = new Set([35, 36, 37, 38, 39, 40]);

    db.exec('BEGIN TRANSACTION');
    let nextItemId = 1;
    for (let orderId = 1; orderId <= options.orderCount; orderId++) {
      const customerId =
        rng() < 0.38
          ? 1 + Math.floor(rng() * Math.min(25, options.customerCount))
          : 1 + Math.floor(rng() * options.customerCount);
      const regionId = customerRegionMap.get(customerId) ?? 1;

      const year = options.multiYear && orderId <= Math.floor(options.orderCount * 0.32) ? 2024 : 2025;
      const month = pickMonth();
      const maxDay = month === 2 ? 28 : [4, 6, 9, 11].includes(month) ? 30 : 31;
      const day = 1 + Math.floor(rng() * maxDay);
      const orderDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

      const statusRoll = rng();
      const status =
        statusRoll < 0.72
          ? 'completed'
          : statusRoll < 0.84
            ? 'shipped'
            : statusRoll < 0.9
              ? 'processing'
              : statusRoll < 0.95
                ? 'returned'
                : 'cancelled';

      const itemCount = 2 + Math.floor(rng() * 3);
      let orderTotal = 0;
      const pendingItems: Array<[number, number, number, number, number, number]> = [];
      for (let k = 0; k < itemCount; k++) {
        let prodIdx: number;
        if (year === 2024 && rng() < 0.35) {
          // Boost declining products in 2024 so 2025 shows authentic year-over-year drop
          prodIdx = Math.min(productsList.length - 1, 34 + Math.floor(rng() * 6));
        } else if (rng() < 0.3) {
          prodIdx = Math.floor(rng() * Math.min(8, productsList.length));
        } else {
          prodIdx = Math.floor(rng() * productsList.length);
          if (year === 2025 && decliningProductIds.has(prodIdx + 1) && rng() < 0.75) {
            prodIdx = Math.floor(rng() * 16);
          }
        }
        const prod = productsList[prodIdx]!;
        const qty = year === 2024 && decliningProductIds.has(prod.id) ? 2 + Math.floor(rng() * 3) : 1 + Math.floor(rng() * 3);
        const lineTotal = Math.round(qty * prod.unitPrice * 100) / 100;
        orderTotal = Math.round((orderTotal + lineTotal) * 100) / 100;
        pendingItems.push([nextItemId++, orderId, prod.id, qty, prod.unitPrice, lineTotal]);
      }

      // Inject 2 realistic seasonal/anomaly spikes in Nov 2025 so statistical anomaly detection finds real signal
      if (!options.q4Only && year === 2025 && month === 11 && orderId % 55 === 0) {
        const anchorProd = productsList[8]!; // Espresso machine
        const extraLine = Math.round(6 * anchorProd.unitPrice * 100) / 100;
        orderTotal = Math.round((orderTotal + extraLine) * 100) / 100;
        pendingItems.push([nextItemId++, orderId, anchorProd.id, 6, anchorProd.unitPrice, extraLine]);
      }

      insertOrder.run(orderId, customerId, regionId, orderDate, status, orderTotal);
      for (const item of pendingItems) {
        insertItem.run(...item);
      }

      const method = pick(rng, paymentMethods);
      const payStatus =
        status === 'returned' || status === 'cancelled'
          ? 'refunded'
          : status === 'processing'
            ? 'pending'
            : 'paid';
      insertPayment.run(orderId, orderId, method, payStatus, orderTotal, orderDate);
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

function ensureHistoryDb(): DatabaseSync {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(HISTORY_DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS query_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question TEXT NOT NULL,
      sql_query TEXT NOT NULL,
      status TEXT NOT NULL,
      row_count INTEGER NOT NULL DEFAULT 0,
      execution_ms REAL NOT NULL DEFAULT 0,
      mode TEXT NOT NULL DEFAULT 'demo',
      error_message TEXT NOT NULL DEFAULT '',
      db_id TEXT NOT NULL DEFAULT 'retail_2025',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS saved_queries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      question TEXT NOT NULL,
      sql_query TEXT NOT NULL,
      db_id TEXT NOT NULL DEFAULT 'retail_2025',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS generated_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      project_name TEXT NOT NULL,
      author_name TEXT NOT NULL,
      organization_name TEXT NOT NULL,
      db_id TEXT NOT NULL DEFAULT 'retail_2025',
      query_count INTEGER NOT NULL DEFAULT 0,
      export_format TEXT NOT NULL DEFAULT 'Preview',
      status TEXT NOT NULL DEFAULT 'Ready',
      report_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS telemetry_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      latency_ms REAL NOT NULL DEFAULT 0,
      tokens_used INTEGER NOT NULL DEFAULT 0,
      cache_hit INTEGER NOT NULL DEFAULT 0,
      success INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
  `);
  return db;
}

export function ensureDatabasesReady(): void {
  seedSampleDb(SAMPLE_DATABASES.retail_2025.filePath, {
    seed: 42,
    customerCount: 150,
    productCount: 40,
    orderCount: 820,
    q4Only: false,
    multiYear: true,
  });
  seedSampleDb(SAMPLE_DATABASES.holiday_q4.filePath, {
    seed: 99,
    customerCount: 120,
    productCount: 40,
    orderCount: 520,
    q4Only: true,
    multiYear: false,
  });
  const hdb = ensureHistoryDb();
  hdb.close();
}

export function openReadOnlyDb(dbId: SampleDbId): DatabaseSync {
  ensureDatabasesReady();
  const info = SAMPLE_DATABASES[dbId];
  return new DatabaseSync(info.filePath, { readOnly: true });
}

export function inspectSchema(dbId: SampleDbId): TableSchema[] {
  const db = openReadOnlyDb(dbId);
  try {
    const tables: TableSchema[] = [];
    for (const tableName of ALLOWED_TABLES) {
      const colRows = db.prepare(`PRAGMA table_info("${tableName}")`).all() as Array<{
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }>;
      const cntRow = db.prepare(`SELECT COUNT(*) AS cnt FROM "${tableName}"`).get() as { cnt: number };
      tables.push({
        name: tableName,
        rowCount: Number(cntRow.cnt ?? 0),
        columns: colRows.map((c) => ({
          name: String(c.name),
          type: String(c.type),
          isPrimaryKey: Number(c.pk) > 0,
          nullable: Number(c.notnull) === 0,
        })),
      });
    }
    return tables;
  } finally {
    db.close();
  }
}

export function previewTableRows(dbId: SampleDbId, tableName: string, limit = 10): { columns: string[]; rows: Array<Record<string, unknown>> } {
  if (!(ALLOWED_TABLES as readonly string[]).includes(tableName)) {
    throw new Error(`Table '${tableName}' is not in the allowed schema.`);
  }
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 50);
  const db = openReadOnlyDb(dbId);
  try {
    const rows = db.prepare(`SELECT * FROM "${tableName}" LIMIT ?`).all(safeLimit) as Array<Record<string, unknown>>;
    const columns = rows.length > 0 ? Object.keys(rows[0]!) : [];
    return { columns, rows };
  } finally {
    db.close();
  }
}

export function getDashboardMetrics(dbId: SampleDbId) {
  const db = openReadOnlyDb(dbId);
  try {
    const kpiRow = db
      .prepare(
        `
        SELECT
          ROUND(COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_amount ELSE 0 END), 0), 2) AS totalRevenue,
          COALESCE(COUNT(CASE WHEN status != 'cancelled' THEN 1 END), 0) AS totalOrders,
          ROUND(COALESCE(AVG(CASE WHEN status != 'cancelled' THEN total_amount END), 0), 2) AS averageOrderValue
        FROM orders
      `,
      )
      .get() as { totalRevenue: number; totalOrders: number; averageOrderValue: number };

    const custRow = db.prepare('SELECT COUNT(*) AS totalCustomers FROM customers').get() as {
      totalCustomers: number;
    };

    const monthlyRevenue = db
      .prepare(
        `
        SELECT
          strftime('%Y-%m', order_date) AS month,
          ROUND(SUM(total_amount), 2) AS revenue,
          COUNT(*) AS orders
        FROM orders
        WHERE status != 'cancelled'
        GROUP BY strftime('%Y-%m', order_date)
        ORDER BY month ASC
      `,
      )
      .all() as Array<{ month: string; revenue: number; orders: number }>;

    const revenueByCategory = db
      .prepare(
        `
        SELECT
          p.category AS category,
          ROUND(SUM(oi.line_total), 2) AS revenue,
          SUM(oi.quantity) AS units
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        JOIN products p ON p.id = oi.product_id
        WHERE o.status != 'cancelled'
        GROUP BY p.category
        ORDER BY revenue DESC
      `,
      )
      .all() as Array<{ category: string; revenue: number; units: number }>;

    const topProducts = db
      .prepare(
        `
        SELECT
          p.name AS product,
          p.category AS category,
          ROUND(SUM(oi.line_total), 2) AS revenue,
          SUM(oi.quantity) AS unitsSold
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        JOIN products p ON p.id = oi.product_id
        WHERE o.status != 'cancelled'
        GROUP BY p.id, p.name, p.category
        ORDER BY revenue DESC
        LIMIT 8
      `,
      )
      .all() as Array<{ product: string; category: string; revenue: number; unitsSold: number }>;

    const revenueByRegion = db
      .prepare(
        `
        SELECT
          r.name AS region,
          ROUND(SUM(o.total_amount), 2) AS revenue,
          COUNT(o.id) AS orders
        FROM orders o
        JOIN regions r ON r.id = o.region_id
        WHERE o.status != 'cancelled'
        GROUP BY r.id, r.name
        ORDER BY revenue DESC
      `,
      )
      .all() as Array<{ region: string; revenue: number; orders: number }>;

    const paymentBreakdown = db
      .prepare(
        `
        SELECT
          method,
          COUNT(*) AS paymentCount,
          ROUND(SUM(amount), 2) AS totalAmount
        FROM payments
        WHERE status = 'paid'
        GROUP BY method
        ORDER BY totalAmount DESC
      `,
      )
      .all() as Array<{ method: string; paymentCount: number; totalAmount: number }>;

    return {
      dbId,
      dbLabel: SAMPLE_DATABASES[dbId].label,
      kpis: {
        totalRevenue: Number(kpiRow.totalRevenue ?? 0),
        totalOrders: Number(kpiRow.totalOrders ?? 0),
        totalCustomers: Number(custRow.totalCustomers ?? 0),
        averageOrderValue: Number(kpiRow.averageOrderValue ?? 0),
      },
      monthlyRevenue,
      revenueByCategory,
      topProducts,
      revenueByRegion,
      paymentBreakdown,
    };
  } finally {
    db.close();
  }
}

export function recordQueryHistory(entry: {
  question: string;
  sqlQuery: string;
  status: 'success' | 'error';
  rowCount: number;
  executionMs: number;
  mode: 'demo' | 'ai';
  errorMessage?: string;
  dbId: SampleDbId;
}): number {
  const db = ensureHistoryDb();
  try {
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const info = db
      .prepare(
        `
        INSERT INTO query_history
          (question, sql_query, status, row_count, execution_ms, mode, error_message, db_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        entry.question,
        entry.sqlQuery,
        entry.status,
        entry.rowCount,
        entry.executionMs,
        entry.mode,
        entry.errorMessage ?? '',
        entry.dbId,
        nowIso,
      );
    return Number(info.lastInsertRowid);
  } finally {
    db.close();
  }
}

export function listQueryHistory(limit = 50): HistoryItem[] {
  const db = ensureHistoryDb();
  try {
    const rows = db
      .prepare(
        `
        SELECT id, question, sql_query, status, row_count, execution_ms, mode, error_message, db_id, created_at
        FROM query_history
        ORDER BY id DESC
        LIMIT ?
      `,
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: Number(r.id),
      question: String(r.question),
      sqlQuery: String(r.sql_query),
      status: r.status === 'error' ? 'error' : 'success',
      rowCount: Number(r.row_count ?? 0),
      executionMs: Number(r.execution_ms ?? 0),
      mode: r.mode === 'ai' ? 'ai' : 'demo',
      errorMessage: String(r.error_message ?? ''),
      dbId: resolveSampleDbId(String(r.db_id ?? 'retail_2025')),
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function getHistoryItemsByIds(ids: number[]): HistoryItem[] {
  if (ids.length === 0) return [];
  const db = ensureHistoryDb();
  try {
    const placeholders = ids.map(() => '?').join(',');
    const rows = db
      .prepare(
        `
        SELECT id, question, sql_query, status, row_count, execution_ms, mode, error_message, db_id, created_at
        FROM query_history
        WHERE id IN (${placeholders})
        ORDER BY id ASC
      `,
      )
      .all(...ids) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: Number(r.id),
      question: String(r.question),
      sqlQuery: String(r.sql_query),
      status: r.status === 'error' ? 'error' : 'success',
      rowCount: Number(r.row_count ?? 0),
      executionMs: Number(r.execution_ms ?? 0),
      mode: r.mode === 'ai' ? 'ai' : 'demo',
      errorMessage: String(r.error_message ?? ''),
      dbId: resolveSampleDbId(String(r.db_id ?? 'retail_2025')),
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function deleteHistoryItem(id: number): void {
  const db = ensureHistoryDb();
  try {
    db.prepare('DELETE FROM query_history WHERE id = ?').run(id);
  } finally {
    db.close();
  }
}

export function saveQueryRecord(entry: {
  title: string;
  question: string;
  sqlQuery: string;
  dbId: SampleDbId;
}): SavedQueryItem {
  const db = ensureHistoryDb();
  try {
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const info = db
      .prepare(
        `
        INSERT INTO saved_queries (title, question, sql_query, db_id, created_at)
        VALUES (?, ?, ?, ?, ?)
      `,
      )
      .run(entry.title, entry.question, entry.sqlQuery, entry.dbId, nowIso);
    return {
      id: Number(info.lastInsertRowid),
      title: entry.title,
      question: entry.question,
      sqlQuery: entry.sqlQuery,
      dbId: entry.dbId,
      createdAt: nowIso,
    };
  } finally {
    db.close();
  }
}

export function listSavedQueries(): SavedQueryItem[] {
  const db = ensureHistoryDb();
  try {
    const rows = db
      .prepare('SELECT id, title, question, sql_query, db_id, created_at FROM saved_queries ORDER BY id DESC LIMIT 100')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      question: String(r.question),
      sqlQuery: String(r.sql_query),
      dbId: resolveSampleDbId(String(r.db_id ?? 'retail_2025')),
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function deleteSavedQuery(id: number): void {
  const db = ensureHistoryDb();
  try {
    db.prepare('DELETE FROM saved_queries WHERE id = ?').run(id);
  } finally {
    db.close();
  }
}

export function saveReportHistory(entry: {
  title: string;
  projectName: string;
  authorName: string;
  organizationName: string;
  dbId: SampleDbId;
  queryCount: number;
  exportFormat: string;
  status: string;
  reportJson: string;
}): number {
  const db = ensureHistoryDb();
  try {
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const info = db
      .prepare(
        `
        INSERT INTO generated_reports
          (title, project_name, author_name, organization_name, db_id, query_count, export_format, status, report_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        entry.title,
        entry.projectName,
        entry.authorName,
        entry.organizationName,
        entry.dbId,
        entry.queryCount,
        entry.exportFormat,
        entry.status,
        entry.reportJson,
        nowIso,
      );
    return Number(info.lastInsertRowid);
  } finally {
    db.close();
  }
}

export function updateReportHistoryFormat(id: number, exportFormat: string): void {
  const db = ensureHistoryDb();
  try {
    db.prepare('UPDATE generated_reports SET export_format = ? WHERE id = ?').run(exportFormat, id);
  } finally {
    db.close();
  }
}

export function listReportHistory(limit = 50): ReportHistoryItem[] {
  const db = ensureHistoryDb();
  try {
    const rows = db
      .prepare(
        `
        SELECT id, title, project_name, author_name, organization_name, db_id, query_count, export_format, status, report_json, created_at
        FROM generated_reports
        ORDER BY id DESC
        LIMIT ?
      `,
      )
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      projectName: String(r.project_name),
      authorName: String(r.author_name),
      organizationName: String(r.organization_name),
      dbId: resolveSampleDbId(String(r.db_id ?? 'retail_2025')),
      queryCount: Number(r.query_count ?? 0),
      exportFormat: String(r.export_format ?? 'Preview'),
      status: String(r.status ?? 'Ready'),
      reportJson: String(r.report_json ?? '{}'),
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function deleteReportHistory(id: number): void {
  const db = ensureHistoryDb();
  try {
    db.prepare('DELETE FROM generated_reports WHERE id = ?').run(id);
  } finally {
    db.close();
  }
}

export function recordTelemetryEvent(entry: {
  eventType: 'sql_gen' | 'sql_exec';
  latencyMs: number;
  tokensUsed?: number;
  cacheHit?: boolean;
  success: boolean;
}): void {
  const db = ensureHistoryDb();
  try {
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    db.prepare(
      `
      INSERT INTO telemetry_events (event_type, latency_ms, tokens_used, cache_hit, success, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `,
    ).run(
      entry.eventType,
      entry.latencyMs,
      entry.tokensUsed ?? 0,
      entry.cacheHit ? 1 : 0,
      entry.success ? 1 : 0,
      nowIso,
    );
  } finally {
    db.close();
  }
}

export function getTelemetrySummary(): TelemetrySummary {
  const db = ensureHistoryDb();
  try {
    const qRow = db
      .prepare(
        `
        SELECT
          COUNT(*) AS totalQueries,
          COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS successfulQueries,
          COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS failedQueries,
          ROUND(COALESCE(AVG(execution_ms), 0), 2) AS avgExecutionMs
        FROM query_history
      `,
      )
      .get() as Record<string, unknown>;

    const tRow = db
      .prepare(
        `
        SELECT
          ROUND(COALESCE(AVG(CASE WHEN event_type = 'sql_gen' AND cache_hit = 0 THEN latency_ms END), 0), 1) AS avgLlmLatencyMs,
          COALESCE(SUM(tokens_used), 0) AS totalTokensUsed,
          COALESCE(SUM(CASE WHEN event_type = 'sql_gen' AND cache_hit = 1 THEN 1 ELSE 0 END), 0) AS cacheHits,
          COALESCE(SUM(CASE WHEN event_type = 'sql_gen' AND cache_hit = 0 THEN 1 ELSE 0 END), 0) AS cacheMisses
        FROM telemetry_events
      `,
      )
      .get() as Record<string, unknown>;

    return {
      totalQueries: Number(qRow.totalQueries ?? 0),
      successfulQueries: Number(qRow.successfulQueries ?? 0),
      failedQueries: Number(qRow.failedQueries ?? 0),
      avgExecutionMs: Number(qRow.avgExecutionMs ?? 0),
      avgLlmLatencyMs: Number(tRow.avgLlmLatencyMs ?? 0),
      totalTokensUsed: Number(tRow.totalTokensUsed ?? 0),
      cacheHits: Number(tRow.cacheHits ?? 0),
      cacheMisses: Number(tRow.cacheMisses ?? 0),
    };
  } finally {
    db.close();
  }
}
