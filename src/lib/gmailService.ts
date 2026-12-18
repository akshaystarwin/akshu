import { Order, Product, ReturnRequest, WholesaleClient } from '../types';
import { getStockClassification } from '../config/businessRules';

const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

export interface GmailSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function toBase64Url(text: string): string {
  return utf8ToBase64(text)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function encodeMimeSubject(subject: string): string {
  const clean = sanitizeHeaderValue(subject);
  return `=?UTF-8?B?${utf8ToBase64(clean)}?=`;
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function buildEmailDedupKey(type: string, recipient: string, orderRef: string): string {
  return `${type.trim().toLowerCase()}|${recipient.trim().toLowerCase()}|${orderRef.trim().toLowerCase()}`;
}

export function formatReturnLogReference(ret: Pick<ReturnRequest, 'return_id' | 'order_id'>): string {
  const orderRef = ret.order_id.trim();
  if (orderRef && orderRef.toUpperCase() !== 'DIRECT') {
    return `${ret.return_id} (${orderRef})`;
  }
  return ret.return_id;
}

export async function sendGmailMessage(params: {
  accessToken: string;
  to: string;
  subject: string;
  bodyText: string;
}): Promise<GmailSendResult> {
  const cleanTo = sanitizeHeaderValue(params.to);
  if (!cleanTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
    return {
      ok: false,
      error: `Invalid recipient email address: "${params.to || '(empty)'}".`,
    };
  }

  const mimeMessage = [
    `To: ${cleanTo}`,
    `Subject: ${encodeMimeSubject(params.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    utf8ToBase64(params.bodyText),
  ].join('\r\n');

  try {
    const res = await fetch(GMAIL_SEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        raw: toBase64Url(mimeMessage),
      }),
    });

    if (!res.ok) {
      let errMsg = `Gmail API error (${res.status})`;
      try {
        const body = await res.json();
        if (body?.error?.message) {
          errMsg = body.error.message;
        }
      } catch {
        // ignore JSON parse failure
      }
      if (res.status === 401 || res.status === 403) {
        errMsg = `${errMsg}. Sign out and sign in with Google again to grant Gmail send permission.`;
      }
      return { ok: false, error: errMsg };
    }

    const data = (await res.json()) as { id?: string };
    return { ok: true, messageId: data.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error while sending email via Gmail.',
    };
  }
}

export interface ReceiptLineItem {
  name: string;
  skuBarcode?: string;
  qty: number;
  unitPrice: number;
  gstPercent: number;
  lineTotal: number;
}

/**
 * Client order receipt email. Strictly excludes cost_price, profit, and margin.
 */
export function buildOrderReceiptEmail(params: {
  order: Order;
  client: WholesaleClient;
  lines: ReceiptLineItem[];
}): { subject: string; bodyText: string } {
  const { order, client, lines } = params;
  const itemLines =
    lines.length > 0
      ? lines.map(
          (l, idx) =>
            `${idx + 1}. ${l.name}${l.skuBarcode ? ` (${l.skuBarcode})` : ''} — Qty: ${l.qty} × ${formatInr(
              l.unitPrice
            )} (GST ${l.gstPercent}%) = ${formatInr(l.lineTotal)}`
        )
      : [`Items Summary: ${order.invoice_summary || 'See invoice in Happy Mart'}`];

  const bodyText = [
    `Hello ${client.contact_name || client.business_name},`,
    '',
    `Thank you for your wholesale order with Happy Mart. Your order has been saved and is currently in "${order.status}" status.`,
    '',
    `Order ID: ${order.order_id}`,
    `Order Date: ${order.date}`,
    `Client: ${client.business_name} (${client.client_id})`,
    `Payment Terms: ${client.payment_terms}`,
    '',
    'Order Items:',
    ...itemLines,
    '',
    `Subtotal (excl. GST): ${formatInr(order.subtotal)}`,
    `GST Total: ${formatInr(order.gst_total)}`,
    `Grand Total (incl. GST): ${formatInr(order.grand_total)}`,
    '',
    'Regards,',
    'Happy Mart Wholesale Operations',
  ].join('\n');

  return {
    subject: `Happy Mart Order Receipt — ${order.order_id} (${formatInr(order.grand_total)})`,
    bodyText,
  };
}

export function buildHighValueOrderEmail(params: {
  order: Order;
  client: WholesaleClient;
  staffName: string;
  staffEmail: string;
}): { subject: string; bodyText: string } {
  const { order, client, staffName, staffEmail } = params;
  const staffDisplay =
    staffName && staffEmail && staffName.toLowerCase() !== staffEmail.toLowerCase()
      ? `${staffName} (${staffEmail})`
      : staffName || staffEmail;

  const bodyText = [
    'HIGH VALUE ORDER ALERT',
    '',
    `An order of ${formatInr(order.grand_total)} (≥ ₹50,000 threshold) has been saved in Happy Mart.`,
    '',
    `Order ID: ${order.order_id}`,
    `Order Date: ${order.date}`,
    `Client: ${client.business_name} (${client.client_id}) — ${client.region} Zone`,
    `Grand Total: ${formatInr(order.grand_total)} (Subtotal: ${formatInr(
      order.subtotal
    )}, GST: ${formatInr(order.gst_total)})`,
    `Created By Staff: ${staffDisplay}`,
    '',
    'Please review dispatch and credit terms in Happy Mart.',
  ].join('\n');

  return {
    subject: `[HIGH VALUE] Order ${order.order_id} — ${client.business_name} (${formatInr(
      order.grand_total
    )})`,
    bodyText,
  };
}

export interface LowStockAlertItem {
  product_id: string;
  sku_barcode: string;
  name: string;
  region: string;
  previousStock?: number;
  newStock: number;
}

export function buildLowStockAlertEmail(params: {
  order: Order;
  items: LowStockAlertItem[];
}): { subject: string; bodyText: string } {
  const { order, items } = params;
  const lines = items.map((item) => {
    const cls = getStockClassification(item.newStock);
    const transition =
      item.previousStock !== undefined
        ? `${item.previousStock} → ${item.newStock} units`
        : `${item.newStock} units remaining`;
    return `- ${item.name} (${item.product_id} / ${item.sku_barcode}, ${item.region} Zone): ${transition} [${cls.label}]`;
  });

  const bodyText = [
    'LOW STOCK ALERT (CRITICAL THRESHOLD < 10)',
    '',
    `Order ${order.order_id} (${order.date}) pushed the following product(s) below 10 units:`,
    '',
    ...lines,
    '',
    'Please schedule a warehouse restock in Happy Mart.',
  ].join('\n');

  return {
    subject: `[LOW STOCK] Order ${order.order_id} pushed ${items.length} SKU${
      items.length === 1 ? '' : 's'
    } below 10 units`,
    bodyText,
  };
}

export function buildReturnRequestedEmail(params: {
  ret: ReturnRequest;
  client?: WholesaleClient;
  product?: Product;
  requestedByName: string;
}): { subject: string; bodyText: string } {
  const { ret, client, product, requestedByName } = params;
  const bodyText = [
    'NEW CREDIT RETURN REQUEST',
    '',
    'A credit return request has been submitted and is awaiting Admin approval:',
    '',
    `Return ID: ${ret.return_id}`,
    `Order Reference: ${ret.order_id || 'DIRECT'}`,
    `Date: ${ret.date}`,
    `Client: ${client ? `${client.business_name} (${client.client_id})` : ret.client_id}`,
    `Product: ${product ? `${product.name} (${product.product_id})` : ret.product_id}`,
    `Quantity: ${ret.qty} units`,
    `Reason: ${ret.reason}`,
    `Estimated Credit Amount: ${formatInr(ret.credit_amount)}`,
    `Submitted By: ${requestedByName}`,
    ...(ret.proof_url ? [`Proof URL: ${ret.proof_url}`] : []),
    '',
    'Open Returns Approval in Happy Mart to approve or reject this request.',
  ].join('\n');

  return {
    subject: `[Return Requested] ${ret.return_id} — ${
      client?.business_name ?? ret.client_id
    } (${formatInr(ret.credit_amount)})`,
    bodyText,
  };
}

export function buildReturnDecisionEmail(params: {
  ret: ReturnRequest;
  client: WholesaleClient;
  product?: Product;
  outcome: 'Approved' | 'Rejected';
  handledByName: string;
  updatedOutstanding?: number;
}): { subject: string; bodyText: string } {
  const { ret, client, product, outcome, handledByName, updatedOutstanding } = params;
  const isApproved = outcome === 'Approved';

  const bodyText = [
    `Hello ${client.contact_name || client.business_name},`,
    '',
    isApproved
      ? `Your credit return request ${ret.return_id} has been APPROVED. The credit note amount has been applied to your account.`
      : `Your credit return request ${ret.return_id} has been REJECTED after review.`,
    '',
    `Return ID: ${ret.return_id}`,
    `Order Reference: ${ret.order_id || 'DIRECT'}`,
    `Product: ${product ? `${product.name} (${product.product_id})` : ret.product_id}`,
    `Quantity: ${ret.qty} units`,
    `Reason: ${ret.reason}`,
    `Credit Amount: ${formatInr(ret.credit_amount)}`,
    `Status: ${outcome}`,
    ...(isApproved && updatedOutstanding !== undefined
      ? [`Updated Account Outstanding: ${formatInr(updatedOutstanding)}`]
      : []),
    `Reviewed By: ${handledByName}`,
    '',
    'Regards,',
    'Happy Mart Wholesale Operations',
  ].join('\n');

  return {
    subject: `Happy Mart Credit Return ${outcome} — ${ret.return_id}`,
    bodyText,
  };
}
