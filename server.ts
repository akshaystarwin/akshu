import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GEMINI_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    (err as Error & { status?: number }).status = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getErrorInfo(err: unknown): { status: number; message: string } {
  const rawStatus =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : 500;
  const status = Number.isFinite(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
  const rawMsg = err instanceof Error ? err.message : 'Unexpected Gemini API error.';

  if (rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('PERMISSION_DENIED')) {
    return {
      status: status === 500 ? 403 : status,
      message: 'Gemini API key is invalid or unauthorized. Please check Settings > Secrets.',
    };
  }
  if (rawMsg.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return {
      status: 429,
      message: 'Gemini API rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  return { status, message: rawMsg };
}

function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

const TOKEN_CACHE_TTL_MS = 60_000;
const verifiedTokenCache = new Map<string, { expiresAt: number; email: string }>();

async function requireWorkspaceAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const accessToken = match?.[1]?.trim() ?? '';

  if (!accessToken) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }

  const tokenHash = crypto.createHash('sha256').update(accessToken).digest('hex');
  const now = Date.now();
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    next();
    return;
  }

  try {
    const infoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!infoRes.ok) {
      verifiedTokenCache.delete(tokenHash);
      res.status(401).json({ error: 'Invalid or expired Google session. Please sign in again.' });
      return;
    }

    const info = (await infoRes.json()) as {
      email?: string;
      expires_in?: string | number;
      scope?: string;
    };
    const expiresInSec = Number(info.expires_in ?? 0);
    const scopeStr = String(info.scope ?? '');
    const hasSheetsScope = scopeStr.includes('https://www.googleapis.com/auth/spreadsheets');

    if (!info.email || !Number.isFinite(expiresInSec) || expiresInSec <= 0 || !hasSheetsScope) {
      res.status(403).json({
        error: 'Google account token is missing required Workspace permissions.',
      });
      return;
    }

    const ttlMs = Math.min(TOKEN_CACHE_TTL_MS, Math.max(5_000, expiresInSec * 1000));
    verifiedTokenCache.set(tokenHash, {
      expiresAt: now + ttlMs,
      email: info.email,
    });
    if (verifiedTokenCache.size > 200) {
      for (const [key, val] of verifiedTokenCache.entries()) {
        if (val.expiresAt <= now) verifiedTokenCache.delete(key);
      }
    }
    next();
  } catch {
    res.status(503).json({ error: 'Unable to verify Google session right now. Please try again.' });
  }
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api/gemini', requireWorkspaceAuth);

  // 1. Write Product Description (40 to 60 words from name, category, attributes)
  app.post('/api/gemini/product-description', async (req: Request, res: Response) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const category = String(req.body?.category ?? '').trim();
      const attributes = String(req.body?.attributes ?? '').trim();
      const region = String(req.body?.region ?? '').trim();

      if (!name || !category) {
        res.status(400).json({ error: 'Product name and category are required.' });
        return;
      }

      const ai = getGeminiClient();
      const prompt = [
        'Write a factual, professional B2B wholesale product description for Happy Mart.',
        `Product Name: ${name}`,
        `Category: ${category}`,
        attributes ? `Attributes: ${attributes}` : 'Attributes: Standard wholesale pack',
        region ? `Distribution Region: ${region}` : '',
        '',
        'Strict rules:',
        '- Length MUST be between 40 and 60 words.',
        '- Use ONLY the facts provided above (name, category, attributes, region).',
        '- Do NOT invent or mention any prices, rupee amounts, discounts, GST rates, or stock quantities.',
        '- Write plain prose only (no markdown, no bullet points, no quotes, no headings).',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: prompt,
        system_instruction:
          'You are a concise B2B wholesale catalog copywriter. Strictly output 40 to 60 words of plain text using only the supplied product attributes, with zero fabricated prices or stock figures.',
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const description = (interaction.output_text ?? '').trim().replace(/^["']|["']$/g, '');
      if (!description) {
        res.status(502).json({ error: 'Gemini returned an empty description. Please try again.' });
        return;
      }

      res.json({
        description,
        wordCount: countWords(description),
      });
    } catch (err) {
      const info = getErrorInfo(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // 2. Smart Search (Natural language query over live sheet products only)
  app.post('/api/gemini/smart-search', async (req: Request, res: Response) => {
    try {
      const query = String(req.body?.query ?? '').trim();
      const rawProducts = Array.isArray(req.body?.products) ? req.body.products : [];
      const rawCategories = Array.isArray(req.body?.categories) ? req.body.categories : [];
      const thresholds = req.body?.stockThresholds ?? {
        outOfStockMax: 0,
        criticalBelow: 10,
        lowBelow: 25,
      };

      if (!query) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }

      interface CompactProduct {
        product_id: string;
        sku_barcode: string;
        name: string;
        category: string;
        region: string;
        attributes: string;
        description: string;
        stock_qty: number;
      }

      const compactProducts: CompactProduct[] = rawProducts
        .filter((p: unknown) => typeof p === 'object' && p !== null && (p as { is_active?: boolean }).is_active !== false)
        .slice(0, 250)
        .map((p: Record<string, unknown>) => ({
          product_id: String(p.product_id ?? ''),
          sku_barcode: String(p.sku_barcode ?? ''),
          name: String(p.name ?? ''),
          category: String(p.category ?? ''),
          region: String(p.region ?? ''),
          attributes: String(p.attributes ?? ''),
          description: String(p.description ?? '').slice(0, 140),
          stock_qty: Number(p.stock_qty ?? 0),
        }))
        .filter((p: CompactProduct) => Boolean(p.product_id));

      const validIds = new Set(compactProducts.map((p) => p.product_id));
      const validCategories = new Set(
        rawCategories
          .map((c: unknown) => String(c ?? '').trim())
          .filter(Boolean)
      );

      const ai = getGeminiClient();
      const prompt = [
        `User Smart Search Query: "${query}"`,
        '',
        'Stock Classification Rules in Happy Mart:',
        `- OUT OF STOCK: stock_qty <= ${thresholds.outOfStockMax ?? 0}`,
        `- CRITICAL STATUS: stock_qty > 0 and stock_qty < ${thresholds.criticalBelow ?? 10}`,
        `- LOW: stock_qty >= ${thresholds.criticalBelow ?? 10} and stock_qty < ${thresholds.lowBelow ?? 25}`,
        `- Needs Restocking: stock_qty < ${thresholds.criticalBelow ?? 10} (critical or out of stock)`,
        `- Low Stock (general natural-language meaning "low stock" / "running low"): stock_qty < ${thresholds.lowBelow ?? 25}`,
        `- OK: stock_qty >= ${thresholds.lowBelow ?? 25}`,
        '',
        `Available Categories in Sheet: ${Array.from(validCategories).join(', ') || 'None'}`,
        `Available Regions in Sheet: North, South, West`,
        '',
        'Live Products from Google Sheet (JSON):',
        JSON.stringify(compactProducts),
        '',
        'Instructions:',
        '- Match ONLY product_ids that actually appear in the Live Products JSON above.',
        '- Never invent product IDs, names, prices, or stock quantities.',
        '- If the user mentions a region (e.g., South, North, West), set region accordingly and only match products in that region.',
        '- If the user asks for "low stock", match items where stock_qty < 25 (including critical & out-of-stock unless they explicitly asked only for critical or out of stock).',
        '- Explain in one short sentence strictly referencing the query and live sheet data.',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: prompt,
        system_instruction:
          'You are a wholesale inventory search interpreter. You strictly filter the provided live Google Sheet product list without ever inventing products, prices, or stock numbers.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              matchedProductIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exact product_id values from the provided Live Products list.',
              },
              region: {
                type: 'string',
                description: 'One of: all, North, South, West',
              },
              category: {
                type: 'string',
                description: 'Matched category name from sheet or all',
              },
              stockHint: {
                type: 'string',
                description: 'One of: all, needs-restock, out-of-stock, critical, low, ok',
              },
              explanation: {
                type: 'string',
                description: 'Brief 1-sentence summary of what was matched from the live sheet.',
              },
            },
            required: ['matchedProductIds', 'region', 'category', 'stockHint', 'explanation'],
          },
        },
      });

      const rawJson = (interaction.output_text ?? '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'Smart search returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as {
        matchedProductIds?: unknown[];
        region?: string;
        category?: string;
        stockHint?: string;
        explanation?: string;
      };

      const matchedProductIds = Array.isArray(parsed.matchedProductIds)
        ? parsed.matchedProductIds
            .map((id) => String(id ?? '').trim())
            .filter((id) => validIds.has(id))
        : [];

      const allowedRegions = new Set(['all', 'North', 'South', 'West']);
      const region = allowedRegions.has(String(parsed.region ?? ''))
        ? String(parsed.region)
        : 'all';

      const rawCategory = String(parsed.category ?? 'all').trim();
      const category =
        rawCategory === 'all' || validCategories.has(rawCategory) ? rawCategory : 'all';

      const allowedStockHints = new Set([
        'all',
        'needs-restock',
        'out-of-stock',
        'critical',
        'low',
        'ok',
      ]);
      const stockHint = allowedStockHints.has(String(parsed.stockHint ?? ''))
        ? String(parsed.stockHint)
        : 'all';

      res.json({
        matchedProductIds,
        region,
        category,
        stockHint,
        explanation: String(parsed.explanation ?? '').trim() || `Smart match for "${query}"`,
      });
    } catch (err) {
      const info = getErrorInfo(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // 3. Barcode / SKU Vision Reader (for camera capture or label photo fallback)
  app.post('/api/gemini/read-barcode', async (req: Request, res: Response) => {
    try {
      const imageBase64 = String(req.body?.imageBase64 ?? '').trim();
      const mimeType = String(req.body?.mimeType ?? 'image/jpeg').trim();
      const validSkus = Array.isArray(req.body?.validSkus)
        ? req.body.validSkus.map((s: unknown) => String(s ?? '').trim()).filter(Boolean).slice(0, 100)
        : [];

      if (!imageBase64) {
        res.status(400).json({ error: 'Camera frame image data is required.' });
        return;
      }

      const ai = getGeminiClient();
      const instructionText = [
        'Inspect this image for a barcode, QR code value, or printed SKU code.',
        validSkus.length > 0
          ? `Known sheet SKUs / product IDs for reference: ${validSkus.join(', ')}`
          : '',
        'Return the exact code read from the image in detectedCode, or empty string if unreadable.',
        'Do not guess or fabricate a code if none is clearly visible.',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: [
          {
            type: 'image',
            mime_type: mimeType.startsWith('image/') ? mimeType : 'image/jpeg',
            data: imageBase64,
          },
          {
            type: 'text',
            text: instructionText,
          },
        ],
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedCode: { type: 'string' },
              notes: { type: 'string' },
            },
            required: ['detectedCode', 'notes'],
          },
        },
      });

      const rawJson = (interaction.output_text ?? '').trim();
      const parsed = JSON.parse(rawJson || '{}') as { detectedCode?: string; notes?: string };
      res.json({
        detectedCode: String(parsed.detectedCode ?? '').trim(),
        notes: String(parsed.notes ?? '').trim(),
      });
    } catch (err) {
      const info = getErrorInfo(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // 4. Invoice Summary (exact 3-line summary saved to Orders.invoice_summary)
  app.post('/api/gemini/invoice-summary', async (req: Request, res: Response) => {
    try {
      const order = req.body?.order;
      const client = req.body?.client;
      const items = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!order || !order.order_id) {
        res.status(400).json({ error: 'Valid live order data from the sheet is required.' });
        return;
      }

      const ai = getGeminiClient();
      const payloadForModel = {
        order: {
          order_id: String(order.order_id),
          date: String(order.date ?? ''),
          status: String(order.status ?? ''),
          subtotal: Number(order.subtotal ?? 0),
          gst_total: Number(order.gst_total ?? 0),
          grand_total: Number(order.grand_total ?? 0),
        },
        client: client
          ? {
              business_name: String(client.business_name ?? ''),
              region: String(client.region ?? ''),
              payment_terms: String(client.payment_terms ?? ''),
              gstin: String(client.gstin ?? ''),
            }
          : { client_id: String(order.client_id ?? '') },
        items: items.map((li: Record<string, unknown>) => ({
          product_id: String(li.product_id ?? ''),
          name: String(li.name ?? li.product_id ?? ''),
          qty: Number(li.qty ?? 0),
          unit_price: Number(li.unit_price ?? 0),
          line_total: Number(li.line_total ?? 0),
        })),
      };

      const prompt = [
        'Write an Invoice Summary in EXACTLY 3 lines for this wholesale order.',
        'Line 1: Order ID, Date, Status, and Client business name/region.',
        'Line 2: Products ordered with exact quantities from the items list.',
        'Line 3: Subtotal, GST, Grand Total (in ₹), and payment terms.',
        '',
        'Strict grounding rules:',
        '- Output EXACTLY 3 lines separated by newline characters (no bullets, no numbering, no blank lines, no markdown).',
        '- Use ONLY numbers, names, and terms present in the Sheet Data JSON below.',
        '- Never invent prices, discounts, tax rates, dates, or stock counts.',
        '',
        'Sheet Data JSON:',
        JSON.stringify(payloadForModel),
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: prompt,
        system_instruction:
          'You summarize B2B wholesale invoices in exactly 3 crisp plain-text lines using strictly the supplied Google Sheet data.',
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const rawText = (interaction.output_text ?? '').trim();
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, 3);

      if (lines.length === 0) {
        res.status(502).json({ error: 'Gemini returned an empty invoice summary.' });
        return;
      }

      res.json({
        summary: lines.join('\n'),
        lineCount: lines.length,
      });
    } catch (err) {
      const info = getErrorInfo(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // In Vite 8 middlewareMode with HMR/WS disabled, @vite/client still calls
    // transport.connect() against hardcoded port 24678, throwing an unhandled
    // "WebSocket closed without opened." rejection in the browser console.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in middleware mode */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return undefined;'
          );
        res.setHeader('Cache-Control', 'no-store');
        res.type('application/javascript').send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Happy Mart server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
