import type { TableSchema } from './db.ts';

export interface SchemaRetrievalResult {
  relevantTables: string[];
  joinPaths: string[];
  relevanceScore: number;
  contextPrompt: string;
}

const TABLE_KEYWORDS: Record<string, string[]> = {
  regions: ['region', 'regions', 'territory', 'geography', 'country', 'manager', 'na', 'eu', 'apac', 'latam', 'mea'],
  customers: ['customer', 'customers', 'buyer', 'client', 'vip', 'segment', 'city', 'cities', 'account', 'user'],
  products: ['product', 'products', 'sku', 'item', 'category', 'categories', 'price', 'cost', 'margin', 'stock', 'inventory', 'declining'],
  orders: ['order', 'orders', 'sale', 'sales', 'revenue', 'monthly', 'year', '2024', '2025', 'q1', 'q2', 'q3', 'q4', 'aov', 'average', 'trend', 'status', 'return', 'cancel'],
  order_items: ['product', 'category', 'quantity', 'unit', 'units', 'line_total', 'top', 'best', 'selling', 'declining', 'basket'],
  payments: ['payment', 'payments', 'paid', 'refund', 'refunded', 'paypal', 'card', 'wire', 'apple pay', 'method', 'billing'],
};

const RELATIONSHIPS = [
  'customers.region_id -> regions.id',
  'orders.customer_id -> customers.id',
  'orders.region_id -> regions.id',
  'order_items.order_id -> orders.id',
  'order_items.product_id -> products.id',
  'payments.order_id -> orders.id',
];

export function retrieveSchemaContext(question: string, allTables: TableSchema[]): SchemaRetrievalResult {
  const tokens = question
    .toLowerCase()
    .replace(/[^a-z0-9_\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const scored = allTables.map((table) => {
    const keywords = TABLE_KEYWORDS[table.name] ?? [];
    let hits = 0;
    for (const tok of tokens) {
      if (keywords.includes(tok)) hits += 2;
      if (table.columns.some((c) => c.name.toLowerCase() === tok)) hits += 2;
      if (table.name.toLowerCase().includes(tok)) hits += 2;
    }
    return { table, hits };
  });

  const matched = scored.filter((s) => s.hits > 0).map((s) => s.table.name);
  const selectedSet = new Set<string>(matched);

  // Pull bridging tables automatically so multi-hop joins stay valid
  if (selectedSet.has('products') && (selectedSet.has('orders') || tokens.some((t) => ['revenue', 'sales', 'top', 'declining'].includes(t)))) {
    selectedSet.add('order_items');
    selectedSet.add('orders');
  }
  if (selectedSet.has('customers') && tokens.some((t) => ['revenue', 'spend', 'spent', 'orders', 'valuable', 'top'].includes(t))) {
    selectedSet.add('orders');
  }
  if (selectedSet.has('regions') && !selectedSet.has('orders') && !selectedSet.has('customers')) {
    selectedSet.add('orders');
  }
  if (selectedSet.has('payments') && tokens.some((t) => ['customer', 'region', 'revenue'].includes(t))) {
    selectedSet.add('orders');
  }

  // Fallback to core tables if nothing matched specifically
  if (selectedSet.size === 0) {
    for (const t of allTables) selectedSet.add(t.name);
  }

  const relevantTables = allTables.filter((t) => selectedSet.has(t.name)).map((t) => t.name);
  const joinPaths = RELATIONSHIPS.filter((rel) => {
    const parts = rel.split('->').map((p) => p.trim().split('.')[0]!);
    return parts.every((tbl) => selectedSet.has(tbl));
  });

  const schemaBlocks = allTables
    .filter((t) => selectedSet.has(t.name))
    .map((t) => {
      const cols = t.columns
        .map((c) => `  - ${c.name} (${c.type}${c.isPrimaryKey ? ', PK' : ''})`)
        .join('\n');
      return `Table "${t.name}" (${t.rowCount} rows):\n${cols}`;
    })
    .join('\n\n');

  const contextPrompt = [
    schemaBlocks,
    joinPaths.length > 0 ? `Foreign-Key Join Paths:\n${joinPaths.map((j) => `  - ${j}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const maxPossibleHits = Math.max(1, tokens.length * 2);
  const totalHits = scored.reduce((sum, s) => sum + s.hits, 0);
  const relevanceScore = Math.min(1, Math.round((totalHits / maxPossibleHits) * 100) / 100);

  return {
    relevantTables,
    joinPaths,
    relevanceScore,
    contextPrompt,
  };
}
