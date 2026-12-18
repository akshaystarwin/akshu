import { Order, OrderItem, Product, WholesaleClient } from '../types';
import { BUSINESS_RULES } from '../config/businessRules';
import { getAccessToken } from './googleAuth';

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const token = getAccessToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Unable to reach the AI service. The rest of the app continues to work normally.');
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // ignore non-JSON body
  }

  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `AI service returned status ${res.status}.`;
    throw new Error(errMsg);
  }

  return data as T;
}

export async function generateProductDescription(params: {
  name: string;
  category: string;
  attributes: string;
  region?: string;
}): Promise<{ description: string; wordCount: number }> {
  return postJson('/api/gemini/product-description', params);
}

export interface SmartSearchResponse {
  matchedProductIds: string[];
  region: 'all' | 'North' | 'South' | 'West';
  category: string;
  stockHint: 'all' | 'needs-restock' | 'out-of-stock' | 'critical' | 'low' | 'ok';
  explanation: string;
}

export async function runSmartProductSearch(params: {
  query: string;
  products: Product[];
  categories: string[];
}): Promise<SmartSearchResponse> {
  return postJson('/api/gemini/smart-search', {
    query: params.query,
    products: params.products.map((p) => ({
      product_id: p.product_id,
      sku_barcode: p.sku_barcode,
      name: p.name,
      category: p.category,
      region: p.region,
      attributes: p.attributes,
      description: p.description,
      stock_qty: p.stock_qty,
      is_active: p.is_active,
    })),
    categories: params.categories,
    stockThresholds: BUSINESS_RULES.stock,
  });
}

export async function readBarcodeFromImage(params: {
  imageBase64: string;
  mimeType: string;
  validSkus: string[];
}): Promise<{ detectedCode: string; notes: string }> {
  return postJson('/api/gemini/read-barcode', params);
}

export async function generateInvoiceSummary(params: {
  order: Order;
  client?: WholesaleClient;
  items: OrderItem[];
  products: Product[];
}): Promise<{ summary: string; lineCount: number }> {
  const enrichedItems = params.items.map((li) => {
    const prod = params.products.find((p) => p.product_id === li.product_id);
    return {
      product_id: li.product_id,
      name: prod?.name ?? li.product_id,
      qty: li.qty,
      unit_price: li.unit_price,
      line_total: li.line_total,
    };
  });

  return postJson('/api/gemini/invoice-summary', {
    order: params.order,
    client: params.client,
    items: enrichedItems,
  });
}
