import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

// Extend Express Request to retain rawBody for Razorpay webhook HMAC verification
interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

const app = express();

const TAMIL_NADU_PREFIX_DISTRICTS: Record<string, string> = {
  '600': 'Chennai',
  '601': 'Kanchipuram / Tiruvallur',
  '602': 'Tiruvallur',
  '603': 'Chengalpattu / Kanchipuram',
  '604': 'Villupuram / Tiruvannamalai',
  '605': 'Villupuram / Cuddalore',
  '606': 'Tiruvannamalai / Kallakurichi',
  '607': 'Cuddalore',
  '608': 'Cuddalore / Chidambaram',
  '609': 'Mayiladuthurai / Karaikal border',
  '610': 'Thiruvarur',
  '611': 'Nagapattinam',
  '612': 'Thanjavur / Kumbakonam',
  '613': 'Thanjavur',
  '614': 'Pattukkottai / Thiruvarur',
  '620': 'Tiruchirappalli',
  '621': 'Tiruchirappalli / Perambalur / Ariyalur',
  '622': 'Pudukkottai',
  '623': 'Ramanathapuram / Sivaganga',
  '624': 'Dindigul',
  '625': 'Madurai / Theni',
  '626': 'Virudhunagar',
  '627': 'Tirunelveli / Tenkasi',
  '628': 'Thoothukudi',
  '629': 'Kanniyakumari',
  '630': 'Sivaganga',
  '631': 'Kanchipuram / Ranipet',
  '632': 'Vellore / Ranipet',
  '635': 'Krishnagiri / Dharmapuri',
  '636': 'Salem / Dharmapuri',
  '637': 'Namakkal',
  '638': 'Erode',
  '639': 'Karur',
  '641': 'Coimbatore',
  '642': 'Tiruppur / Pollachi',
  '643': 'The Nilgiris',
};

function parsePincodeList(raw: unknown): string[] {
  return Array.from(
    new Set(
      String(raw || '')
        .split(/[\s,;]+/)
        .map((p) => p.trim())
        .filter((p) => /^[1-9][0-9]{5}$/.test(p))
    )
  );
}

function validateTamilNaduPincode(
  rawPincode: string,
  mode = 'manual_review',
  configuredPincodesRaw: unknown = ''
): {
  valid: boolean;
  serviceable: 'yes' | 'check_required' | 'no';
  district?: string;
  suggestedDistrict?: string;
  state: 'Tamil Nadu';
  message: string;
} {
  const cleaned = String(rawPincode || '').trim();
  if (!/^[1-9][0-9]{5}$/.test(cleaned)) {
    return {
      valid: false,
      serviceable: 'no',
      state: 'Tamil Nadu',
      message: 'Please enter a valid 6-digit Indian postal pincode.',
    };
  }
  const numeric = Number(cleaned);
  const inTamilNaduRange = numeric >= 600001 && numeric <= 643253;
  const prefix = cleaned.slice(0, 3);
  const suggestedDistrict = inTamilNaduRange ? TAMIL_NADU_PREFIX_DISTRICTS[prefix] : undefined;
  const allowlist = parsePincodeList(configuredPincodesRaw);

  if (mode === 'allowlist_only') {
    if (allowlist.length === 0) {
      return {
        valid: false,
        serviceable: 'no',
        district: suggestedDistrict,
        suggestedDistrict,
        state: 'Tamil Nadu',
        message: 'Serviceable pincodes have not been configured in Admin Store Settings yet.',
      };
    }
    if (!allowlist.includes(cleaned)) {
      return {
        valid: false,
        serviceable: 'no',
        district: suggestedDistrict,
        suggestedDistrict,
        state: 'Tamil Nadu',
        message: `Delivery is not yet enabled for pincode ${cleaned}. Contact us on WhatsApp to check availability.`,
      };
    }
    return {
      valid: true,
      serviceable: 'yes',
      district: suggestedDistrict,
      suggestedDistrict,
      state: 'Tamil Nadu',
      message: `Delivery confirmed for pincode ${cleaned}${suggestedDistrict ? ` (${suggestedDistrict})` : ''}.`,
    };
  }

  if (!inTamilNaduRange) {
    return {
      valid: false,
      serviceable: 'no',
      state: 'Tamil Nadu',
      message: 'This postal code appears outside Tamil Nadu (600001–643253). We currently deliver within Tamil Nadu.',
    };
  }

  if (allowlist.includes(cleaned)) {
    return {
      valid: true,
      serviceable: 'yes',
      district: suggestedDistrict,
      suggestedDistrict,
      state: 'Tamil Nadu',
      message: `Delivery confirmed for pincode ${cleaned}${suggestedDistrict ? ` (${suggestedDistrict})` : ''}.`,
    };
  }

  if (mode === 'all_tn') {
    return {
      valid: true,
      serviceable: 'yes',
      district: suggestedDistrict,
      suggestedDistrict,
      state: 'Tamil Nadu',
      message: `Tamil Nadu pincode verified${suggestedDistrict ? ` (${suggestedDistrict} region)` : ''}.`,
    };
  }

  return {
    valid: true,
    serviceable: 'check_required',
    district: suggestedDistrict,
    suggestedDistrict,
    state: 'Tamil Nadu',
    message: `Valid 6-digit pincode${suggestedDistrict ? ` (${suggestedDistrict} region)` : ''}. Delivery availability will be verified by our team before dispatch.`,
  };
}

function getRazorpayConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '';
  const configured = Boolean(keyId && keySecret);
  return { keyId, keySecret, webhookSecret, configured };
}

// Server-side only — never exposed to frontend bundles or returned by API routes
const DEFAULT_GOOGLE_SHEETS_WEBAPP_URL =
  'https://script.google.com/macros/s/AKfycbxLuXoh-5YVmWkQRckQ6R-ld-pUsZW2VS5gO-abuoXur140Kpo3H68IZjHHQYJj-sc/exec';

const SHEETS_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const submittedSheetsOrders = new Map<string, { orderId: string; savedAt: number }>();
const inFlightSheetsOrders = new Set<string>();

function getGoogleSheetsUrl(): string | null {
  const raw = (process.env.GOOGLE_SHEETS_WEBAPP_URL || DEFAULT_GOOGLE_SHEETS_WEBAPP_URL).trim();
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'script.google.com' ||
      !parsed.pathname.startsWith('/macros/s/')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

// Prevent spreadsheet formula injection (=, +, -, @, tab, CR)
function sanitizeSheetCell(value: unknown, maxLen = 500): string {
  const s = String(value ?? '').replace(/\0/g, '').trim().slice(0, maxLen);
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function pruneSheetsIdempotencyCache() {
  const now = Date.now();
  for (const [key, entry] of submittedSheetsOrders.entries()) {
    if (now - entry.savedAt > SHEETS_IDEMPOTENCY_TTL_MS) {
      submittedSheetsOrders.delete(key);
    }
  }
  // Keep cache bounded
  if (submittedSheetsOrders.size > 2000) {
    const keys = Array.from(submittedSheetsOrders.keys()).slice(0, 500);
    keys.forEach((k) => submittedSheetsOrders.delete(k));
  }
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeTrackingUrl(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

const RESEND_TEST_SENDER = 'SWES COLLECTIONS <onboarding@resend.dev>';

// Load public Firebase project/database IDs once for single-document order_tracking REST lookups
const firebaseAppletConfig = (() => {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      apiKey?: string;
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    return {
      apiKey: String(raw.apiKey || '').trim(),
      projectId: String(raw.projectId || '').trim(),
      databaseId: String(raw.firestoreDatabaseId || '(default)').trim(),
    };
  } catch {
    return { apiKey: '', projectId: '', databaseId: '(default)' };
  }
})();

async function verifyCustomerBearerToken(authHeader: string | undefined): Promise<{
  ok: boolean;
  uid?: string;
  emailVerified?: boolean;
  status: number;
  message: string;
}> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, message: 'Customer authentication token is required.' };
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length < 20) {
    return { ok: false, status: 401, message: 'Invalid authentication token.' };
  }
  if (!firebaseAppletConfig.projectId || !firebaseAppletConfig.apiKey) {
    return { ok: false, status: 503, message: 'Firebase authentication is unavailable.' };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const lookup = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseAppletConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
      }
    );
    if (!lookup.ok) {
      return { ok: false, status: 401, message: 'Session expired or invalid. Please sign in again.' };
    }
    const result = await lookup.json() as { users?: Array<{ localId?: string; emailVerified?: boolean }> };
    const user = result.users?.[0];
    if (!user?.localId) {
      return { ok: false, status: 401, message: 'Authenticated customer not found.' };
    }
    if (user.emailVerified !== true) {
      return { ok: false, status: 403, message: 'Your email address must be verified before placing an order.' };
    }
    return { ok: true, uid: user.localId, emailVerified: true, status: 200, message: 'Authorized.' };
  } catch {
    return { ok: false, status: 503, message: 'Could not verify customer authentication right now.' };
  } finally {
    clearTimeout(timeout);
  }
}

async function verifyAdminBearerToken(authHeader: string | undefined): Promise<{
  ok: boolean;
  uid?: string;
  email?: string;
  status: number;
  message: string;
}> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, message: 'Admin authentication token is required.' };
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length < 20) {
    return { ok: false, status: 401, message: 'Invalid authentication token.' };
  }
  if (!firebaseAppletConfig.projectId) {
    return { ok: false, status: 503, message: 'Firebase configuration is unavailable.' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    // Firestore strictly enforces `allow list: if isSignedIn() && isAdmin();` on /enquiries
    const probeUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseAppletConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseAppletConfig.databaseId
    )}/documents/enquiries?pageSize=1`;
    const probeResp = await fetch(probeUrl, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    if (probeResp.status === 401) {
      return { ok: false, status: 401, message: 'Session expired. Please sign in again.' };
    }
    if (probeResp.status === 403 || !probeResp.ok) {
      return { ok: false, status: 403, message: 'Admin access denied.' };
    }
    return { ok: true, status: 200, message: 'Authorized.' };
  } catch {
    return { ok: false, status: 503, message: 'Could not verify admin session right now.' };
  } finally {
    clearTimeout(timeout);
  }
}

interface LiveProductStockRecord {
  id: string;
  sku: string;
  name: string;
  priceInr: number;
  discountPriceInr: number;
  stock: number;
  isActive: boolean;
  manualOutOfStock: boolean;
}

function parseFirestoreProductDoc(docObj: {
  name?: string;
  fields?: Record<string, {
    stringValue?: string;
    integerValue?: string;
    doubleValue?: number;
    booleanValue?: boolean;
  }>;
}): LiveProductStockRecord | null {
  if (!docObj?.fields || !docObj?.name) return null;
  const f = docObj.fields;
  const id = docObj.name.split('/').pop() || '';
  if (!id) return null;
  const stockRaw = f.stock?.integerValue ?? f.stock?.doubleValue ?? 0;
  return {
    id,
    sku: String(f.sku?.stringValue || '').trim(),
    name: String(f.name?.stringValue || id).trim(),
    stock: Number.isFinite(Number(stockRaw)) ? Math.max(0, Math.round(Number(stockRaw))) : 0,
    isActive: f.isActive?.booleanValue !== false,
    manualOutOfStock: Boolean(f.manualOutOfStock?.booleanValue),
    priceInr: Number(f.priceInr?.integerValue ?? f.priceInr?.doubleValue ?? 0),
    discountPriceInr: Number(f.discountPriceInr?.integerValue ?? f.discountPriceInr?.doubleValue ?? 0),
  };
}

async function fetchLiveOrderById(
  orderId: string,
  idToken: string
): Promise<{ found: boolean; unavailable?: boolean; ownerId?: string; idempotencyKey?: string }> {
  if (!firebaseAppletConfig.projectId || !/^[a-zA-Z0-9_-]{4,128}$/.test(orderId)) {
    return { found: false };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseAppletConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseAppletConfig.databaseId
    )}/documents/orders/${encodeURIComponent(orderId)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    if (resp.status === 404) return { found: false };
    if (!resp.ok) return { found: false, unavailable: true };
    const json = (await resp.json()) as {
      fields?: Record<string, { stringValue?: string }>;
    };
    return {
      found: true,
      ownerId: json.fields?.ownerId?.stringValue,
      idempotencyKey: json.fields?.idempotencyKey?.stringValue,
    };
  } catch {
    return { found: false, unavailable: true };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchLiveProductById(productId: string): Promise<{
  found: boolean;
  unavailable?: boolean;
  product?: LiveProductStockRecord;
}> {
  if (!firebaseAppletConfig.projectId || !/^[a-zA-Z0-9_-]{1,128}$/.test(productId)) {
    return { found: false };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseAppletConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseAppletConfig.databaseId
    )}/documents/products/${encodeURIComponent(productId)}`;
    const resp = await fetch(url, { signal: controller.signal });
    if (resp.status === 404) return { found: false };
    if (!resp.ok) return { found: false, unavailable: true };
    const json = (await resp.json()) as Parameters<typeof parseFirestoreProductDoc>[0];
    const parsed = parseFirestoreProductDoc(json);
    return parsed ? { found: true, product: parsed } : { found: false };
  } catch {
    return { found: false, unavailable: true };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchLiveProductBySkuOrName(sku: string, name: string): Promise<{
  found: boolean;
  unavailable?: boolean;
  product?: LiveProductStockRecord;
}> {
  if (!firebaseAppletConfig.projectId) return { found: false };
  const cleanSku = sku.trim();
  const cleanName = name.trim();
  if (!cleanSku && !cleanName) return { found: false };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseAppletConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseAppletConfig.databaseId
    )}/documents:runQuery`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'products' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'isActive' },
              op: 'EQUAL',
              value: { booleanValue: true },
            },
          },
          limit: 100,
        },
      }),
      signal: controller.signal,
    });
    if (!resp.ok) return { found: false, unavailable: true };
    const rows = (await resp.json()) as Array<{
      document?: Parameters<typeof parseFirestoreProductDoc>[0];
    }>;
    const skuLower = cleanSku.toLowerCase();
    const nameLower = cleanName.toLowerCase();
    for (const row of rows) {
      if (!row?.document) continue;
      const p = parseFirestoreProductDoc(row.document);
      if (!p) continue;
      if (skuLower && p.sku.toLowerCase() === skuLower) return { found: true, product: p };
      if (nameLower && p.name.toLowerCase() === nameLower) return { found: true, product: p };
    }
    return { found: false };
  } catch {
    return { found: false, unavailable: true };
  } finally {
    clearTimeout(timeout);
  }
}

function classifyAppsScriptResponse(
  httpOk: boolean,
  httpStatus: number,
  contentType: string,
  rawText: string,
  responseType: 'sheet' | 'contract_probe' = 'sheet'
): { ok: boolean; parsed: Record<string, unknown> | null; reason: string } {
  if (!httpOk) {
    return { ok: false, parsed: null, reason: `Google Sheets relay returned HTTP ${httpStatus}.` };
  }
  const trimmed = rawText.trim();
  const lower = trimmed.toLowerCase();
  const looksLikeHtml =
    contentType.toLowerCase().includes('text/html') ||
    lower.startsWith('<!doctype') ||
    lower.startsWith('<html') ||
    lower.startsWith('<head');

  if (
    lower.includes('script function not found') ||
    lower.includes('typeerror:') ||
    lower.includes('referenceerror:') ||
    lower.includes('syntaxerror:') ||
    lower.includes('exception:') ||
    lower.includes('sorry, unable to open the file') ||
    lower.includes('sign in - google accounts') ||
    (looksLikeHtml && (lower.includes('google accounts') || lower.includes('error') || lower.includes('login')))
  ) {
    return {
      ok: false,
      parsed: null,
      reason: 'Google Apps Script returned an error or sign-in page. Check script code and Web App access ("Anyone").',
    };
  }

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (
        ('success' in parsed && !('ok' in parsed) && !('sheetName' in parsed)) ||
        parsed.ok === false ||
        parsed.success === false ||
        parsed.status === 'error' ||
        parsed.result === 'error' ||
        Boolean(parsed.error)
      ) {
        const scriptErr = String(parsed.message || parsed.error || 'Apps Script error').slice(0, 140);
        return { ok: false, parsed, reason: `Google Apps Script error: ${scriptErr}` };
      }
      if (responseType === 'contract_probe') {
        const tabs = parsed.tabs;
        if (
          parsed.ok === true &&
          parsed.probe === true &&
          typeof tabs === 'object' &&
          tabs !== null &&
          'orders' in tabs &&
          tabs.orders === true &&
          'contactMessages' in tabs &&
          tabs.contactMessages === true
        ) {
          return { ok: true, parsed, reason: 'Google Sheets contract probe confirmed both tabs.' };
        }
        return {
          ok: false,
          parsed,
          reason: 'Google Apps Script contract probe did not confirm both required tabs.',
        };
      }
      if (!('sheetName' in parsed) && !('tab' in parsed)) {
        return {
          ok: false,
          parsed,
          reason: 'Legacy Google Apps Script response without sheet confirmation. Redeploy the latest Apps Script code.',
        };
      }
      return { ok: true, parsed, reason: 'Saved to Google Sheets.' };
    } catch {
      return { ok: false, parsed: null, reason: 'Google Apps Script returned invalid JSON.' };
    }
  }

  if (looksLikeHtml) {
    return {
      ok: false,
      parsed: null,
      reason: 'Google Apps Script returned HTML instead of JSON. Re-deploy your Apps Script Web App.',
    };
  }

  return {
    ok: false,
    parsed: null,
    reason: 'Google Apps Script returned an unrecognized response. No sheet write can be confirmed.',
  };
}

async function postAppsScriptWithRetry(
  sheetsUrl: string,
  payload: Record<string, unknown>
): Promise<{
  httpOk: boolean;
  httpStatus: number;
  rawText: string;
  contentType: string;
}> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(sheetsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'follow',
        signal: controller.signal,
      });
      const rawText = await response.text();
      const contentType = response.headers.get('content-type') || '';
      const classified = classifyAppsScriptResponse(response.ok, response.status, contentType, rawText);
      if (classified.ok || response.status < 500) {
        return { httpOk: response.ok, httpStatus: response.status, rawText, contentType };
      }
      lastError = new Error(classified.reason);
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timeout);
    }
    if (attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Google Sheets relay retry failed.');
}

function getWhatsAppAdminConfig() {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  const adminNumberRaw = (process.env.ADMIN_WHATSAPP_NUMBER || '').replace(/\D/g, '').trim();
  const adminNumber = /^[1-9][0-9]{9,14}$/.test(adminNumberRaw) ? adminNumberRaw : '';
  return {
    accessToken,
    phoneNumberId,
    adminNumber,
    configured: Boolean(accessToken && phoneNumberId && adminNumber),
    accessTokenPresent: Boolean(accessToken),
    phoneNumberIdPresent: Boolean(phoneNumberId),
    adminNumberPresent: Boolean(adminNumber),
  };
}

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = rateLimitStore.get(bucketKey);
  if (!existing || now >= existing.resetAt) {
    rateLimitStore.set(bucketKey, { count: 1, resetAt: now + windowMs });
    if (rateLimitStore.size > 4000) {
      for (const [k, v] of rateLimitStore.entries()) {
        if (now >= v.resetAt) rateLimitStore.delete(k);
      }
    }
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

function getFirestoreString(fields: Record<string, Record<string, unknown>>, key: string): string {
  const v = fields[key]?.stringValue;
  return typeof v === 'string' ? v : '';
}

function getEmailConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim() || '';
  const configuredFrom = process.env.ORDER_FROM_EMAIL?.trim() || '';
  const useCustomFrom = process.env.RESEND_USE_CUSTOM_FROM?.trim().toLowerCase() === 'true';
  const validCustomFrom =
    Boolean(configuredFrom) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
      configuredFrom.replace(/.*<([^>]+)>.*/, '$1').trim()
    );
  const customFromAddress = validCustomFrom
    ? configuredFrom.replace(/.*<([^>]+)>.*/, '$1').trim()
    : '';
  const customFromDomain = customFromAddress.includes('@')
    ? customFromAddress.split('@')[1].toLowerCase()
    : '';
  // Default to Resend's verified test sender during testing so unverified ORDER_FROM_EMAIL domains don't cause 403
  const fromEmail =
    useCustomFrom && validCustomFrom ? configuredFrom : RESEND_TEST_SENDER;
  const usingTestSender = fromEmail === RESEND_TEST_SENDER;
  const readyForAllCustomers = Boolean(apiKey && !usingTestSender);
  return {
    apiKey,
    fromEmail,
    configuredFrom,
    customFromDomain,
    validCustomFrom,
    usingTestSender,
    readyForAllCustomers,
    configured: Boolean(apiKey),
  };
}

const sentNotificationsCache = new Map<string, { emailSent: boolean; at: number }>();
const inFlightNotifications = new Set<string>();

function pruneNotificationsCache() {
  const now = Date.now();
  for (const [key, entry] of sentNotificationsCache.entries()) {
    if (now - entry.at > SHEETS_IDEMPOTENCY_TTL_MS) {
      sentNotificationsCache.delete(key);
    }
  }
  if (sentNotificationsCache.size > 2000) {
    Array.from(sentNotificationsCache.keys())
      .slice(0, 500)
      .forEach((k) => sentNotificationsCache.delete(k));
  }
}

async function startServer() {
  app.set('trust proxy', 1);

  // Capture raw body for webhook HMAC verification while parsing JSON
  app.use(
    express.json({
      limit: '1mb',
      verify: (req: RawBodyRequest, _res, buf) => {
        req.rawBody = Buffer.from(buf);
      },
    })
  );

  // Minimal security headers for browser delivery
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'swes-collections' });
  });

  // Safe integration setup flags (never leaks secret values or URLs)
  app.get('/api/integrations/status', (_req: Request, res: Response) => {
    const emailCfg = getEmailConfig();
    const rzpCfg = getRazorpayConfig();
    res.json({
      googleSheets: {
        configured: Boolean(getGoogleSheetsUrl()),
        requiredEnvVars: ['GOOGLE_SHEETS_WEBAPP_URL'],
      },
      email: {
        provider: 'Resend',
        configured: emailCfg.configured,
        apiKeyPresent: Boolean(emailCfg.apiKey),
        fromEmailPresent: Boolean(emailCfg.configuredFrom),
        customFromDomain: emailCfg.customFromDomain || undefined,
        activeSender: emailCfg.fromEmail,
        usingTestSender: emailCfg.usingTestSender,
        readyForAllCustomers: emailCfg.readyForAllCustomers,
        requiredEnvVars: ['RESEND_API_KEY', 'ORDER_FROM_EMAIL'],
      },
      whatsappAdmin: (() => {
        const waCfg = getWhatsAppAdminConfig();
        return {
          configured: waCfg.configured,
          accessTokenPresent: waCfg.accessTokenPresent,
          phoneNumberIdPresent: waCfg.phoneNumberIdPresent,
          adminNumberPresent: waCfg.adminNumberPresent,
          requiredEnvVars: [
            'WHATSAPP_ACCESS_TOKEN',
            'WHATSAPP_PHONE_NUMBER_ID',
            'ADMIN_WHATSAPP_NUMBER',
          ],
        };
      })(),
      razorpay: {
        configured: rzpCfg.configured,
      },
    });
  });

  // Check Resend sender domain verification status (never returns API key or secret values)
  app.get('/api/integrations/email/domain-status', async (_req: Request, res: Response) => {
    const emailCfg = getEmailConfig();
    if (!emailCfg.apiKey) {
      res.status(200).json({
        configured: false,
        usingTestSender: emailCfg.usingTestSender,
        activeSender: emailCfg.fromEmail,
        customFromDomain: emailCfg.customFromDomain || null,
        domains: [],
        message: 'RESEND_API_KEY is not configured in server secrets.',
      });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch('https://api.resend.com/domains', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${emailCfg.apiKey}`,
        },
        signal: controller.signal,
      });
      const rawText = await resp.text();
      let parsed: { data?: Array<{ name?: string; status?: string; region?: string }>; message?: string; name?: string } = {};
      try {
        parsed = rawText ? (JSON.parse(rawText) as typeof parsed) : {};
      } catch {
        parsed = {};
      }
      if (!resp.ok) {
        const safeErr = String(parsed.message || parsed.name || `HTTP ${resp.status}`)
          .replace(/re_[A-Za-z0-9_]+/g, '[redacted]')
          .slice(0, 180);
        res.status(200).json({
          configured: true,
          usingTestSender: emailCfg.usingTestSender,
          activeSender: emailCfg.fromEmail,
          customFromDomain: emailCfg.customFromDomain || null,
          domainsChecked: false,
          httpStatus: resp.status,
          domains: [],
          message: safeErr,
        });
        return;
      }
      const domains = Array.isArray(parsed.data)
        ? parsed.data.map((d) => ({
            name: String(d.name || ''),
            status: String(d.status || 'unknown'),
            region: String(d.region || ''),
          }))
        : [];
      res.status(200).json({
        configured: true,
        usingTestSender: emailCfg.usingTestSender,
        readyForAllCustomers: emailCfg.readyForAllCustomers,
        activeSender: emailCfg.fromEmail,
        customFromDomain: emailCfg.customFromDomain || null,
        domainsChecked: true,
        domains,
      });
    } catch {
      res.status(200).json({
        configured: true,
        usingTestSender: emailCfg.usingTestSender,
        activeSender: emailCfg.fromEmail,
        customFromDomain: emailCfg.customFromDomain || null,
        domainsChecked: false,
        domains: [],
        message: 'Could not reach Resend domains API.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Send real Order Confirmation Email (Resend)
  // Called ONLY after the order is successfully saved to Google Sheets and Firestore
  app.post('/api/notifications/order-confirmation', async (req: Request, res: Response) => {
    const ownerId = typeof req.body?.ownerId === 'string' ? req.body.ownerId.trim() : '';
    const customerAuth = await verifyCustomerBearerToken(req.header('authorization'));
    let authorized = customerAuth.ok && Boolean(ownerId) && ownerId === customerAuth.uid;
    if (!authorized) {
      const adminAuth = await verifyAdminBearerToken(req.header('authorization'));
      authorized = adminAuth.ok;
    }
    if (!authorized) {
      res.status(401).json({ ok: false, message: 'Authentication is required to send an order confirmation.' });
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    const orderDate =
      typeof body.orderDate === 'string' && body.orderDate.trim()
        ? body.orderDate.trim().slice(0, 64)
        : new Date().toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          });
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 100) : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 140) : '';
    const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const phone = rawPhone.replace(/^\+?91/, '').replace(/\D/g, '');
    const paymentMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod.trim().slice(0, 64) : 'Cash on Delivery';
    const paymentStatusRaw = typeof body.paymentStatus === 'string' ? body.paymentStatus.trim().slice(0, 64) : '';
    const paymentStatus = paymentStatusRaw || (paymentMethod.toLowerCase().includes('gpay') || paymentMethod.toLowerCase().includes('upi') ? 'Verification Pending' : 'Payment Pending');
    const total = Number(body.total ?? 0);
    const deliveryAddress =
      typeof body.deliveryAddress === 'string'
        ? body.deliveryAddress.trim().replace(/\s+/g, ' ').slice(0, 600)
        : '';
    const rawItems = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
    const emailItems = rawItems
      .map((entry) => {
        const it = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
        const name = typeof it.name === 'string' ? it.name.trim().slice(0, 120) : '';
        const sku = typeof it.sku === 'string' ? it.sku.trim().slice(0, 40) : '';
        const quantity = Number(it.quantity);
        const unitPriceRaw = Number(it.unitPriceInr ?? it.unitPrice ?? 0);
        if (
          !name ||
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          quantity > 100 ||
          !Number.isFinite(unitPriceRaw) ||
          unitPriceRaw < 0 ||
          unitPriceRaw > 1000000
        ) {
          return null;
        }
        const unitPriceInr = unitPriceRaw;
        const lineTotalRaw = Number(it.lineTotalInr ?? it.lineTotal ?? unitPriceInr * quantity);
        const lineTotalInr =
          Number.isFinite(lineTotalRaw) && lineTotalRaw >= 0 && lineTotalRaw <= 5000000
            ? lineTotalRaw
            : unitPriceInr * quantity;
        return { name, sku, quantity, unitPriceInr, lineTotalInr };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    const totalQuantity = emailItems.reduce((sum, i) => sum + i.quantity, 0);
    const websiteUrl =
      sanitizeTrackingUrl(body.websiteUrl) ||
      sanitizeTrackingUrl(process.env.APP_URL) ||
      sanitizeTrackingUrl(body.trackUrl) ||
      'https://swescollections.com';
    const trackUrl = sanitizeTrackingUrl(body.trackUrl) || `${websiteUrl.replace(/\/$/, '')}/?track=${encodeURIComponent(orderId)}`;

    if (!/^SWES-[A-Z0-9-]{4,32}$/.test(orderId)) {
      res.status(400).json({ ok: false, message: 'Invalid order ID format.' });
      return;
    }
    if (!customerName || !/^[6-9][0-9]{9}$/.test(phone) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ ok: false, message: 'Valid customer name, Indian mobile number, and email are required.' });
      return;
    }
    if (!Number.isFinite(total) || total < 0 || total > 5000000) {
      res.status(400).json({ ok: false, message: 'Invalid order total.' });
      return;
    }

    type NotifyStatus = 'sent' | 'failed' | 'not_configured';
    const emailCfg = getEmailConfig();

    pruneNotificationsCache();
    const cached = sentNotificationsCache.get(orderId);
    if (cached && cached.emailSent) {
      res.json({
        ok: true,
        duplicate: true,
        orderId,
        email: {
          configured: emailCfg.configured,
          sent: true,
          status: 'sent' as NotifyStatus,
          message: 'Order confirmation email was already sent.',
        },
      });
      return;
    }

    if (inFlightNotifications.has(orderId)) {
      res.status(409).json({
        ok: false,
        duplicate: true,
        orderId,
        message: 'Confirmation email is already being processed for this order.',
      });
      return;
    }

    inFlightNotifications.add(orderId);

    const formattedTotal = Number.isInteger(total) ? String(total) : total.toFixed(2);

    const emailResult: { configured: boolean; sent: boolean; status: NotifyStatus; message: string } = {
      configured: emailCfg.configured,
      sent: Boolean(cached?.emailSent),
      status: cached?.emailSent ? 'sent' : emailCfg.configured ? 'failed' : 'not_configured',
      message: cached?.emailSent ? 'Order confirmation email already sent.' : '',
    };

    try {
      // 1. Real Email via Resend API
      if (!emailResult.sent) {
        if (!emailCfg.configured) {
          emailResult.status = 'not_configured';
          emailResult.message =
            'Missing RESEND_API_KEY or ORDER_FROM_EMAIL in server secrets.';
        } else {
          const emailSubject = 'Your SWES COLLECTIONS Order is Confirmed!';
          const fmtInr = (val: number) => (Number.isInteger(val) ? String(val) : val.toFixed(2));
          const itemsTextLines = emailItems.map(
            (i) =>
              `- ${i.name}${i.sku ? ` (${i.sku})` : ''} × ${i.quantity} = ₹${fmtInr(i.lineTotalInr)}`
          );
          const emailText = [
            `Hi ${customerName},`,
            '',
            'Thank you for shopping with SWES COLLECTIONS!',
            '',
            'Your order has been received and saved successfully.',
            '',
            `Order ID: ${orderId}`,
            `Order Date: ${orderDate}`,
            totalQuantity > 0 ? `Total Quantity: ${totalQuantity}` : '',
            `Order Amount: ₹${formattedTotal}`,
            `Payment Method: ${paymentMethod}`,
            `Payment Status: ${paymentStatus}`,
            deliveryAddress ? `Delivery Address: ${deliveryAddress}` : '',
            '',
            ...(itemsTextLines.length > 0 ? ['Products Ordered:', ...itemsTextLines, ''] : []),
            'Estimated Delivery: 3–4 days (estimated delivery, not a guaranteed date).',
            '',
            `Visit Store: ${websiteUrl}`,
            trackUrl ? `Track Your Order: ${trackUrl}` : '',
            '',
            'You can track your order anytime using your Order ID and registered mobile number on our website.',
            '',
            'Thank you for choosing SWES COLLECTIONS.',
            'With love,',
            'SWES COLLECTIONS',
          ]
            .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
            .join('\n');

          const itemsHtmlBlock =
            emailItems.length > 0
              ? `
                  <div style="margin:16px 0;">
                    <p style="font-size:12px;text-transform:uppercase;letter-spacing:0.1em;color:#8D3A51;margin:0 0 8px;font-weight:600;">Products Ordered (${totalQuantity})</p>
                    <table style="width:100%;border-collapse:collapse;font-size:13px;border:1px solid #E6D3D8;">
                      <thead>
                        <tr style="background:#FCF9F7;text-align:left;color:#6B555B;">
                          <th style="padding:8px 10px;border-bottom:1px solid #E6D3D8;font-weight:600;">Item</th>
                          <th style="padding:8px 10px;border-bottom:1px solid #E6D3D8;font-weight:600;text-align:center;">Qty</th>
                          <th style="padding:8px 10px;border-bottom:1px solid #E6D3D8;font-weight:600;text-align:right;">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${emailItems
                          .map(
                            (i) => `
                          <tr>
                            <td style="padding:8px 10px;border-bottom:1px solid #F0E3E7;color:#2D2226;">
                              ${escapeHtml(i.name)}${
                                i.sku
                                  ? `<br/><span style="font-size:11px;color:#7D656C;">SKU: ${escapeHtml(i.sku)}</span>`
                                  : ''
                              }
                              <br/><span style="font-size:11px;color:#7D656C;">₹${escapeHtml(fmtInr(i.unitPriceInr))} each</span>
                            </td>
                            <td style="padding:8px 10px;border-bottom:1px solid #F0E3E7;text-align:center;color:#4A383E;">${i.quantity}</td>
                            <td style="padding:8px 10px;border-bottom:1px solid #F0E3E7;text-align:right;color:#2D2226;white-space:nowrap;">₹${escapeHtml(fmtInr(i.lineTotalInr))}</td>
                          </tr>`
                          )
                          .join('')}
                      </tbody>
                    </table>
                  </div>`
              : '';

          const deliveryAddressHtml = deliveryAddress
            ? `<strong style="color:#2D2226;">Delivery Address:</strong> ${escapeHtml(deliveryAddress)}<br/>`
            : '';

          const emailHtml = `
            <div style="font-family:Georgia,serif;background:#FCF9F7;padding:24px;color:#2D2226;">
              <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E6D3D8;padding:32px;">
                <p style="font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#8D3A51;margin:0 0 8px;">SWES COLLECTIONS</p>
                <h1 style="font-size:24px;font-weight:500;margin:0 0 18px;color:#2D2226;">Your Order is Confirmed!</h1>
                <div style="font-family:sans-serif;font-size:14px;color:#4A383E;line-height:1.7;">
                  <p style="margin:0 0 14px;">Hi ${escapeHtml(customerName)},</p>
                  <p style="margin:0 0 14px;">Thank you for shopping with SWES COLLECTIONS!</p>
                  <p style="margin:0 0 16px;">Your order has been received and saved successfully.</p>
                  <div style="background:#F8E9EC;border:1px solid #E6D3D8;padding:16px 18px;margin:16px 0;font-size:13px;line-height:1.8;">
                    <strong style="color:#2D2226;">Order ID:</strong> ${escapeHtml(orderId)}<br/>
                    <strong style="color:#2D2226;">Order Date:</strong> ${escapeHtml(orderDate)}<br/>
                    ${totalQuantity > 0 ? `<strong style="color:#2D2226;">Total Quantity:</strong> ${totalQuantity}<br/>` : ''}
                    <strong style="color:#2D2226;">Total Amount:</strong> ₹${escapeHtml(formattedTotal)}<br/>
                    <strong style="color:#2D2226;">Payment Method:</strong> ${escapeHtml(paymentMethod)}<br/>
                    <strong style="color:#2D2226;">Payment Status:</strong> ${escapeHtml(paymentStatus)}<br/>
                    ${deliveryAddressHtml}
                  </div>
                  ${itemsHtmlBlock}
                  <p style="margin:14px 0;">Estimated delivery: <strong>3–4 days</strong> <span style="font-size:12px;color:#6B555B;">(estimated delivery, not a guaranteed date)</span>.</p>
                  <p style="margin:14px 0;">You can track your order anytime using your Order ID and registered mobile number on our website.</p>
                  <p style="margin:22px 0;text-align:center;">
                    <a href="${escapeHtml(trackUrl)}" style="display:inline-block;padding:11px 24px;background:#A94B65;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:500;">Track Your Order</a>
                  </p>
                  <p style="margin:0 0 16px;text-align:center;font-size:12px;">
                    <a href="${escapeHtml(websiteUrl)}" style="color:#8D3A51;text-decoration:underline;">Visit SWES COLLECTIONS Store</a>
                  </p>
                  <p style="margin:14px 0 4px;">Thank you for choosing SWES COLLECTIONS.</p>
                  <p style="margin:0;">With love,<br/><strong>SWES COLLECTIONS</strong></p>
                </div>
                <p style="font-family:sans-serif;font-size:11px;color:#7D656C;margin:24px 0 0;padding-top:14px;border-top:1px solid #F0E3E7;text-align:center;">
                  Your Style. Your Collection. Your Identity. · WhatsApp Support: +91 8870315002
                </p>
              </div>
            </div>
          `;

          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 10000);
          try {
            console.log('Sending order confirmation email via Resend:', {
              orderId,
              from: emailCfg.fromEmail,
              toDomain: email.split('@')[1] || '',
              usingTestSender: emailCfg.usingTestSender,
            });
            const resp = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${emailCfg.apiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: emailCfg.fromEmail,
                to: [email],
                subject: emailSubject,
                html: emailHtml,
                text: emailText,
              }),
              signal: controller.signal,
            });
            const rawBody = await resp.text();
            let parsedBody: { id?: string; name?: string; message?: string } = {};
            try {
              parsedBody = rawBody ? (JSON.parse(rawBody) as typeof parsedBody) : {};
            } catch {
              parsedBody = {};
            }

            if (resp.ok && typeof parsedBody.id === 'string' && parsedBody.id.trim()) {
              emailResult.sent = true;
              emailResult.status = 'sent';
              emailResult.message = `Accepted by Resend (ID: ${parsedBody.id.slice(0, 40)}) for ${email}.`;
              console.log('Resend email accepted:', {
                orderId,
                resendId: parsedBody.id,
                from: emailCfg.fromEmail,
                status: resp.status,
              });
            } else {
              const safeErrName = String(parsedBody.name || 'resend_error').slice(0, 40);
              const safeErrMsg = String(
                parsedBody.message || rawBody || 'Email provider rejected the request.'
              )
                .replace(/re_[A-Za-z0-9_]+/g, '[redacted]')
                .replace(/[^\s@()<>]+@[^\s@()<>]+\.[^\s@()<>]+/g, '[email]')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 180);
              const isTestSenderRestriction =
                resp.status === 403 &&
                emailCfg.usingTestSender &&
                /only send testing emails/i.test(safeErrMsg);
              if (isTestSenderRestriction) {
                console.warn('Resend test-sender restriction (custom domain required for customer emails):', {
                  orderId,
                  status: resp.status,
                  from: emailCfg.fromEmail,
                  toDomain: email.split('@')[1] || '',
                });
                emailResult.sent = false;
                emailResult.status = 'failed';
                emailResult.message =
                  'Test sender (onboarding@resend.dev) cannot send to external customers. Verify a domain at resend.com/domains, update ORDER_FROM_EMAIL, and set RESEND_USE_CUSTOM_FROM=true, then click Retry.';
              } else {
                console.error('Resend email rejected:', {
                  orderId,
                  status: resp.status,
                  errorName: safeErrName,
                  errorMessage: safeErrMsg,
                  from: emailCfg.fromEmail,
                });
                emailResult.sent = false;
                emailResult.status = 'failed';
                const testSenderHint =
                  resp.status === 403 && emailCfg.usingTestSender
                    ? ' Verify your custom domain in Resend and set RESEND_USE_CUSTOM_FROM=true to deliver to customers.'
                    : '';
                emailResult.message = `Resend HTTP ${resp.status} (${safeErrName}): ${safeErrMsg}${testSenderHint}`.slice(0, 240);
              }
            }
          } catch (err) {
            const errName = err instanceof Error ? err.name : 'NetworkError';
            console.error('Resend email network error:', { orderId, errName });
            emailResult.sent = false;
            emailResult.status = 'failed';
            emailResult.message =
              errName === 'AbortError'
                ? 'Resend API request timed out after 10 seconds.'
                : 'Could not reach Resend email service.';
          } finally {
            clearTimeout(timeout);
          }
        }
      }

      // Only cache orders actually accepted by Resend so failed deliveries can always be retried
      if (emailResult.sent) {
        sentNotificationsCache.set(orderId, {
          emailSent: true,
          at: Date.now(),
        });
      }

      res.status(200).json({
        ok: emailResult.sent,
        orderId,
        email: emailResult,
      });
    } finally {
      inFlightNotifications.delete(orderId);
    }
  });

  const syncedContactMessages = new Map<string, number>();

  async function pushContactMessageToSheets(payload: {
    messageId: string;
    name: string;
    email: string;
    phone: string;
    message: string;
    dateText: string;
    timeText: string;
    statusLabel: 'New' | 'Read' | 'Replied';
    timestampIso: string;
  }): Promise<{ saved: boolean; duplicate?: boolean; status: 'saved' | 'failed' | 'not_configured'; message: string }> {
    const cachedAt = syncedContactMessages.get(payload.messageId);
    if (cachedAt && Date.now() - cachedAt < 24 * 60 * 60 * 1000) {
      return {
        saved: true,
        duplicate: true,
        status: 'saved',
        message: 'Already synced to Google Sheets "Contact Messages" tab.',
      };
    }

    const sheetsUrl = getGoogleSheetsUrl();
    if (!sheetsUrl) {
      return {
        saved: false,
        status: 'not_configured',
        message: 'Google Sheets URL is not configured on the server.',
      };
    }

    try {
      const { httpOk, httpStatus, rawText, contentType } = await postAppsScriptWithRetry(sheetsUrl, {
        action: 'contact_message',
        type: 'contact_message',
        sheetName: 'Contact Messages',
        messageId: payload.messageId,
        'Message ID': payload.messageId,
        timestamp: payload.timestampIso,
        date: sanitizeSheetCell(payload.dateText, 32),
        'Submission Date': sanitizeSheetCell(payload.dateText, 32),
        time: sanitizeSheetCell(payload.timeText, 32),
        'Submission Time': sanitizeSheetCell(payload.timeText, 32),
        customerName: sanitizeSheetCell(payload.name, 100),
        name: sanitizeSheetCell(payload.name, 100),
        'Customer Name': sanitizeSheetCell(payload.name, 100),
        email: sanitizeSheetCell(payload.email, 140),
        customerEmail: sanitizeSheetCell(payload.email, 140),
        Email: sanitizeSheetCell(payload.email, 140),
        phone: sanitizeSheetCell(payload.phone, 24),
        mobile: sanitizeSheetCell(payload.phone, 24),
        'Phone Number': sanitizeSheetCell(payload.phone, 24),
        message: sanitizeSheetCell(payload.message, 1000),
        Message: sanitizeSheetCell(payload.message, 1000),
        status: payload.statusLabel,
        'Message Status': payload.statusLabel,
      });
      const classified = classifyAppsScriptResponse(
        httpOk,
        httpStatus,
        contentType,
        rawText
      );
      if (!classified.ok) {
        console.warn('Contact message Google Sheets relay rejected:', {
          messageId: payload.messageId,
            httpStatus,
          contentType,
          reason: classified.reason,
        });
        return { saved: false, status: 'failed', message: classified.reason };
      }

      const reportedSheet = String(
        classified.parsed?.sheetName || classified.parsed?.tab || ''
      ).trim();
      const explicitlyConfirmed =
        classified.parsed?.ok === true && reportedSheet === 'Contact Messages';

      if (!explicitlyConfirmed) {
        const legacyMsg = reportedSheet
          ? `Apps Script wrote to "${reportedSheet}" instead of "Contact Messages". Redeploy /google-apps-script/Code.gs as a New version.`
          : 'Deployed Google Apps Script returned a legacy response without confirming the "Contact Messages" tab (no sheetName returned). Paste /google-apps-script/Code.gs in Apps Script and deploy a New version (Execute as: Me, Who has access: Anyone).';
        console.warn('Contact message Google Sheets tab not confirmed:', {
          messageId: payload.messageId,
          httpStatus,
          contentType,
          bodyPreview: rawText.trim().slice(0, 140),
          reportedSheet: reportedSheet || null,
        });
        return { saved: false, status: 'failed', message: legacyMsg };
      }

      if (syncedContactMessages.size > 500) {
        const oldestKey = syncedContactMessages.keys().next().value;
        if (oldestKey) syncedContactMessages.delete(oldestKey);
      }
      syncedContactMessages.set(payload.messageId, Date.now());

      const isDup = Boolean(classified.parsed?.duplicate);
      return {
        saved: true,
        duplicate: isDup,
        status: 'saved',
        message: isDup
          ? 'Already present in Google Sheets "Contact Messages" tab (duplicate prevented).'
          : 'Saved to Google Sheets "Contact Messages" tab.',
      };
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      console.warn('Contact message Google Sheets relay failed:', {
        messageId: payload.messageId,
        isTimeout,
      });
      return {
        saved: false,
        status: 'failed',
        message: isTimeout
          ? 'Google Sheets request timed out.'
          : 'Could not reach Google Sheets right now.',
      };
    } finally {
      // The shared retry helper owns timeout cleanup.
    }
  }

  // Save customer contact message to Google Sheets ("Contact Messages" tab) & alert Admin on WhatsApp Cloud API
  app.post('/api/contact/message', async (req: Request, res: Response) => {
    const customerAuth = await verifyCustomerBearerToken(req.header('authorization'));
    if (!customerAuth.ok || !customerAuth.uid) {
      res.status(customerAuth.status).json({ ok: false, message: customerAuth.message });
      return;
    }

    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
    if (!checkRateLimit(`contact:${clientIp}`, 10, 10 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        message: 'Too many messages sent recently. Please wait a few minutes and try again.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const ownerId = typeof body.ownerId === 'string' ? body.ownerId.trim() : '';
    if (!ownerId || ownerId !== customerAuth.uid) {
      res.status(403).json({ ok: false, message: 'Contact owner does not match the authenticated customer.' });
      return;
    }
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 140) : '';
    const phoneRaw = typeof body.phone === 'string' ? body.phone.trim() : '';
    const phone = phoneRaw.replace(/[^\d+\s-]/g, '').slice(0, 24);
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1000) : '';
    const providedId = typeof body.messageId === 'string' ? body.messageId.trim() : '';
    const messageId = /^enq_[a-zA-Z0-9_-]{4,64}$/.test(providedId)
      ? providedId
      : `enq_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    if (name.length < 2) {
      res.status(400).json({ ok: false, message: 'Please enter your full name.' });
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ ok: false, message: 'Please enter a valid email address.' });
      return;
    }
    if (message.length < 5) {
      res.status(400).json({ ok: false, message: 'Please enter a message (at least 5 characters).' });
      return;
    }

    const now = new Date();
    const dateText = now.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
    const timeText = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'Asia/Kolkata',
    });

    // Step 1: Save to separate "Contact Messages" sheet via Google Apps Script relay (with strict tab confirmation & dedupe)
    const sheetsResult = await pushContactMessageToSheets({
      messageId,
      name,
      email,
      phone,
      message,
      dateText,
      timeText,
      statusLabel: 'New',
      timestampIso: now.toISOString(),
    });

    // Step 2: Send server-side WhatsApp Cloud API notification to Admin (never fakes success)
    const waCfg = getWhatsAppAdminConfig();
    const fallbackAdminDigits = String(body.adminWhatsAppNumber || '')
      .replace(/\D/g, '')
      .trim();
    const targetAdminNumber =
      waCfg.adminNumber || (/^[1-9][0-9]{9,14}$/.test(fallbackAdminDigits) ? fallbackAdminDigits : '');
    const waResult: {
      configured: boolean;
      sent: boolean;
      status: 'sent' | 'failed' | 'not_configured';
      message: string;
    } = {
      configured: Boolean(waCfg.accessToken && waCfg.phoneNumberId && targetAdminNumber),
      sent: false,
      status: 'not_configured',
      message: '',
    };

    if (!waCfg.accessToken || !waCfg.phoneNumberId || !targetAdminNumber) {
      const missing: string[] = [];
      if (!waCfg.accessToken) missing.push('WHATSAPP_ACCESS_TOKEN');
      if (!waCfg.phoneNumberId) missing.push('WHATSAPP_PHONE_NUMBER_ID');
      if (!targetAdminNumber) missing.push('ADMIN_WHATSAPP_NUMBER');
      waResult.status = 'not_configured';
      waResult.message = `Missing server secrets: ${missing.join(', ')}.`;
    } else {
      const waBodyText = [
        'New SWES COLLECTIONS Contact Message',
        `Message ID: ${messageId}`,
        `Name: ${name}`,
        `Email: ${email}`,
        phone ? `Mobile: ${phone}` : '',
        `Time: ${dateText}, ${timeText}`,
        '',
        `Message:\n${message}`,
      ]
        .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
        .join('\n')
        .slice(0, 1500);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const waResp = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(waCfg.phoneNumberId)}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${waCfg.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: targetAdminNumber,
              type: 'text',
              text: { body: waBodyText },
            }),
            signal: controller.signal,
          }
        );
        const rawWa = await waResp.text();
        let parsedWa: { messages?: Array<{ id?: string }>; error?: { message?: string; code?: number } } = {};
        try {
          parsedWa = rawWa ? (JSON.parse(rawWa) as typeof parsedWa) : {};
        } catch {
          parsedWa = {};
        }
        if (waResp.ok && Array.isArray(parsedWa.messages) && parsedWa.messages[0]?.id) {
          waResult.sent = true;
          waResult.status = 'sent';
          waResult.message = `WhatsApp alert accepted (ID: ${String(parsedWa.messages[0].id).slice(0, 40)}).`;
        } else {
          const safeMsg = String(parsedWa.error?.message || `HTTP ${waResp.status}`)
            .replace(/EAA[A-Za-z0-9]+/g, '[redacted]')
            .slice(0, 180);
          console.warn('WhatsApp Cloud API notification rejected:', {
            messageId,
            status: waResp.status,
            error: safeMsg,
          });
          waResult.sent = false;
          waResult.status = 'failed';
          waResult.message = `WhatsApp API rejected (${safeMsg}).`;
        }
      } catch (err) {
        const isTimeout = err instanceof Error && err.name === 'AbortError';
        console.warn('WhatsApp Cloud API network error:', { messageId, isTimeout });
        waResult.sent = false;
        waResult.status = 'failed';
        waResult.message = isTimeout
          ? 'WhatsApp Cloud API timed out.'
          : 'Could not reach WhatsApp Cloud API.';
      } finally {
        clearTimeout(timeout);
      }
    }

    res.status(200).json({
      ok: sheetsResult.saved,
      messageId,
      date: dateText,
      time: timeText,
      sheets: sheetsResult,
      whatsapp: waResult,
    });
  });

  // Protected Admin endpoint: pull/reconcile rows from Google Sheets "Contact Messages" tab without exposing relay URL
  app.post('/api/admin/contact-messages/sync', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminBearerToken(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ ok: false, message: authCheck.message });
      return;
    }

    const sheetsUrl = getGoogleSheetsUrl();
    if (!sheetsUrl) {
      res.status(200).json({
        ok: true,
        configured: false,
        sheetsFetchStatus: 'not_configured',
        messages: [],
        message: 'Google Sheets URL is not configured on the server.',
      });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const sheetsResp = await fetch(sheetsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'get_contact_messages',
          sheetName: 'Contact Messages',
        }),
        redirect: 'follow',
        signal: controller.signal,
      });
      const rawText = await sheetsResp.text();
      const contentType = sheetsResp.headers.get('content-type') || '';
      const classified = classifyAppsScriptResponse(
        sheetsResp.ok,
        sheetsResp.status,
        contentType,
        rawText
      );
      if (!classified.ok || !classified.parsed || !Array.isArray(classified.parsed.messages)) {
        res.status(200).json({
          ok: false,
          configured: true,
          sheetsFetchStatus: 'unsupported',
          messages: [],
          message:
            'Your Google Apps Script does not yet return Contact Messages rows (update doPost for action === "get_contact_messages"). Showing live Firestore inbox messages.',
        });
        return;
      }

      const normalized = classified.parsed.messages
        .slice(0, 200)
        .map((item) => {
          const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
          const rawStatus = String(rec.status || rec['Message Status'] || 'new').trim().toLowerCase();
          const status = rawStatus === 'read' || rawStatus === 'replied' ? rawStatus : 'new';
          const dateVal = String(rec.date || rec['Submission Date'] || '').trim();
          const timeVal = String(rec.time || rec['Submission Time'] || '').trim();
          const createdAtText = [dateVal, timeVal].filter(Boolean).join(', ') || undefined;
          const id = String(rec.messageId || rec['Message ID'] || rec.id || '').trim();
          const name = String(rec.name || rec.customerName || rec['Customer Name'] || '').trim().slice(0, 100);
          const email = String(rec.email || rec.customerEmail || rec.Email || '').trim().slice(0, 140);
          const phone = String(rec.phone || rec.mobile || rec['Phone Number'] || '').trim().slice(0, 24);
          const message = String(rec.message || rec.Message || '').trim().slice(0, 1000);
          if (!name || !message) return null;
          return {
            id: id || `sheet_${crypto.createHash('sha256').update(`${name}|${email}|${createdAtText}|${message}`).digest('hex').slice(0, 12)}`,
            name,
            email,
            phone,
            message,
            status,
            createdAtText,
            timestamp: String(rec.timestamp || '').trim() || undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      res.status(200).json({
        ok: true,
        configured: true,
        sheetsFetchStatus: 'synced',
        messages: normalized,
        message: `Synced ${normalized.length} message${normalized.length === 1 ? '' : 's'} from Google Sheets "Contact Messages".`,
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      res.status(200).json({
        ok: false,
        configured: true,
        sheetsFetchStatus: 'failed',
        messages: [],
        message: isTimeout
          ? 'Google Sheets sync timed out.'
          : 'Could not reach Google Sheets right now.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Protected Admin endpoint: retry syncing a saved contact message to Google Sheets "Contact Messages" tab
  app.post('/api/admin/contact-messages/retry', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminBearerToken(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ ok: false, message: authCheck.message });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const messageId = typeof body.messageId === 'string' ? body.messageId.trim().slice(0, 80) : '';
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 140) : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim().replace(/[^\d+\s-]/g, '').slice(0, 24) : '';
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1000) : '';
    const rawStatus = typeof body.status === 'string' ? body.status.trim().toLowerCase() : 'new';
    const statusLabel: 'New' | 'Read' | 'Replied' =
      rawStatus === 'read' ? 'Read' : rawStatus === 'replied' ? 'Replied' : 'New';

    if (!messageId || name.length < 2 || !email || message.length < 1) {
      res.status(400).json({ ok: false, message: 'Incomplete contact message details for retry.' });
      return;
    }

    const now = new Date();
    const dateText =
      typeof body.date === 'string' && body.date.trim()
        ? body.date.trim().slice(0, 32)
        : now.toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            timeZone: 'Asia/Kolkata',
          });
    const timeText =
      typeof body.time === 'string' && body.time.trim()
        ? body.time.trim().slice(0, 32)
        : now.toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            timeZone: 'Asia/Kolkata',
          });

    const result = await pushContactMessageToSheets({
      messageId,
      name,
      email,
      phone,
      message,
      dateText,
      timeText,
      statusLabel,
      timestampIso: now.toISOString(),
    });

    res.status(200).json({
      ok: result.saved,
      messageId,
      sheets: result,
    });
  });

  // Protected Admin endpoint: mirror New/Read/Replied status update to Google Sheets "Contact Messages" tab
  app.post('/api/admin/contact-messages/status', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminBearerToken(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ ok: false, message: authCheck.message });
      return;
    }

    const sheetsUrl = getGoogleSheetsUrl();
    if (!sheetsUrl) {
      res.status(200).json({ ok: false, status: 'not_configured' });
      return;
    }

    const messageId = typeof req.body?.messageId === 'string' ? req.body.messageId.trim().slice(0, 80) : '';
    const statusRaw = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';
    if (!messageId || !['new', 'read', 'replied'].includes(statusRaw)) {
      res.status(400).json({ ok: false, message: 'Valid messageId and status are required.' });
      return;
    }
    const statusLabel = statusRaw === 'replied' ? 'Replied' : statusRaw === 'read' ? 'Read' : 'New';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(sheetsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_contact_status',
          sheetName: 'Contact Messages',
          messageId,
          status: statusLabel,
        }),
        redirect: 'follow',
        signal: controller.signal,
      });
      const rawText = await resp.text();
      const classified = classifyAppsScriptResponse(
        resp.ok,
        resp.status,
        resp.headers.get('content-type') || '',
        rawText
      );
      res.status(200).json({ ok: classified.ok, status: classified.ok ? 'updated' : 'unsupported' });
    } catch {
      res.status(200).json({ ok: false, status: 'failed' });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Backend-mediated Order ID-only tracking lookup (single-doc read, rate-limited, PII-stripped)
  app.post('/api/orders/track', async (req: Request, res: Response) => {
    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
    if (!checkRateLimit(`track:${clientIp}`, 30, 5 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        message: 'Too many tracking attempts. Please wait a couple of minutes and try again.',
      });
      return;
    }

    const rawOrderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim().toUpperCase() : '';
    if (!/^SWES-[A-Z0-9-]{4,32}$/.test(rawOrderId)) {
      res.status(400).json({
        ok: false,
        message: 'Please enter a valid Order ID (starting with SWES-).',
      });
      return;
    }

    const authHeader = req.header('authorization');
    if (authHeader) {
      const customerAuth = await verifyCustomerBearerToken(authHeader);
      if (!customerAuth.ok) {
        res.status(customerAuth.status).json({ ok: false, message: customerAuth.message });
        return;
      }
    }

    if (!firebaseAppletConfig.projectId) {
      res.status(503).json({
        ok: false,
        message: 'Order tracking service is temporarily unavailable.',
      });
      return;
    }

    const trackingKey = crypto
      .createHash('sha256')
      .update(rawOrderId.toLowerCase())
      .digest('hex');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseAppletConfig.projectId
      )}/databases/${encodeURIComponent(
        firebaseAppletConfig.databaseId
      )}/documents/order_tracking/${trackingKey}`;
      const resp = await fetch(url, {
        headers: authHeader ? { Authorization: authHeader } : undefined,
        signal: controller.signal,
      });
      if (resp.status === 404 || resp.status === 403) {
        res.status(404).json({
          ok: false,
          message: 'No order found with that Order ID. Please double-check and try again.',
        });
        return;
      }
      if (!resp.ok) {
        res.status(502).json({
          ok: false,
          message: 'Could not look up your order right now. Please try again shortly.',
        });
        return;
      }
      const docJson = (await resp.json()) as { fields?: Record<string, Record<string, unknown>> };
      const fields = docJson.fields;
      if (!fields) {
        res.status(404).json({
          ok: false,
          message: 'No order found with that Order ID.',
        });
        return;
      }

      const storedOrderCode = getFirestoreString(fields, 'orderCode');
      if (storedOrderCode.trim().toUpperCase() !== rawOrderId) {
        res.status(404).json({
          ok: false,
          message: 'No order found with that Order ID. Please double-check and try again.',
        });
        return;
      }

      // Return only the customer-facing tracking projection, even for authenticated reads.
      res.status(200).json({
        ok: true,
        order: {
          orderCode: storedOrderCode,
          orderDateText: getFirestoreString(fields, 'orderDateText'),
          status: getFirestoreString(fields, 'status') || 'pending_payment',
          paymentMethod: getFirestoreString(fields, 'paymentMethod') || 'cod',
          paymentStatus: getFirestoreString(fields, 'paymentStatus') || 'unpaid',
          expectedDeliveryDate: getFirestoreString(fields, 'expectedDeliveryDate'),
          courierName: getFirestoreString(fields, 'courierName'),
          courierTrackingId: getFirestoreString(fields, 'courierTrackingId'),
          courierTrackingUrl: sanitizeTrackingUrl(getFirestoreString(fields, 'courierTrackingUrl')),
        },
      });
    } catch {
      res.status(502).json({
        ok: false,
        message: 'Could not reach the order tracking service. Please try again shortly.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Server-side Tamil Nadu pincode validation (respects configurable serviceability mode)
  app.post('/api/pincodes/validate', (req: Request, res: Response) => {
    const pincode = typeof req.body?.pincode === 'string' ? req.body.pincode : '';
    const mode = typeof req.body?.mode === 'string' ? req.body.mode : 'manual_review';
    const configuredPincodes = req.body?.serviceablePincodes ?? '';
    const result = validateTamilNaduPincode(pincode, mode, configuredPincodes);
    res.status(result.valid ? 200 : 400).json(result);
  });

  // Server-side Google Sheets order relay (hides Apps Script URL, validates payload, prevents duplicates)
  app.get('/api/sheets/contract-status', async (_req: Request, res: Response) => {
    const sheetsUrl = getGoogleSheetsUrl();
    if (!sheetsUrl) {
      res.status(503).json({
        ok: false,
        message: 'Google Sheets Web App URL is not configured or is invalid.',
      });
      return;
    }
    try {
      const result = await postAppsScriptWithRetry(sheetsUrl, {
        action: 'contract_probe',
        probe: true,
        timestamp: new Date().toISOString(),
      });
      const classified = classifyAppsScriptResponse(
        result.httpOk,
        result.httpStatus,
        result.contentType,
        result.rawText,
        'contract_probe'
      );
      if (!classified.ok) {
        res.status(502).json({
          ok: false,
          legacyDeployment: Boolean(classified.parsed?.success),
          message: classified.reason,
        });
        return;
      }
      res.json({
        ok: true,
        probe: true,
        tabs: classified.parsed?.tabs || null,
      });
    } catch (error) {
      res.status(502).json({
        ok: false,
        message: error instanceof Error ? error.message : 'Google Sheets contract probe failed.',
      });
    }
  });

  app.post('/api/sheets/order', async (req: Request, res: Response) => {
    const customerAuth = await verifyCustomerBearerToken(req.header('authorization'));
    if (!customerAuth.ok || !customerAuth.uid) {
      res.status(customerAuth.status).json({ ok: false, message: customerAuth.message });
      return;
    }

    const sheetsUrl = getGoogleSheetsUrl();
    if (!sheetsUrl) {
      res.status(503).json({
        ok: false,
        error: 'SHEETS_URL_INVALID',
        message: 'Google Sheets integration URL is not properly configured on the server.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const ownerId = typeof body.ownerId === 'string' ? body.ownerId.trim() : '';
    if (!ownerId || ownerId !== customerAuth.uid) {
      res.status(403).json({ ok: false, message: 'Order owner does not match the authenticated customer.' });
      return;
    }
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim().slice(0, 120)
        : orderId;
    const liveOrderId = orderId.toLowerCase();
    const liveOrder = await fetchLiveOrderById(
      liveOrderId,
      req.header('authorization')!.slice('Bearer '.length).trim()
    );
    if (liveOrder.unavailable) {
      res.status(503).json({
        ok: false,
        error: 'ORDER_LOOKUP_UNAVAILABLE',
        message: 'Could not verify the saved order right now. Please try again.',
      });
      return;
    }
    if (!liveOrder.found) {
      res.status(404).json({
        ok: false,
        error: 'ORDER_NOT_FOUND',
        message: 'This order must be saved successfully before Google Sheets synchronization.',
      });
      return;
    }
    if (liveOrder.ownerId !== customerAuth.uid) {
      res.status(403).json({ ok: false, message: 'The saved order belongs to another authenticated customer.' });
      return;
    }
    if (liveOrder.idempotencyKey && liveOrder.idempotencyKey !== idempotencyKey) {
      res.status(409).json({ ok: false, error: 'IDEMPOTENCY_MISMATCH', message: 'Order idempotency key mismatch.' });
      return;
    }
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawCustomerEmail = typeof body.customerEmail === 'string' ? body.customerEmail.trim().toLowerCase() : '';
    const effectiveEmail = email || rawCustomerEmail;
    const houseAddress = typeof body.houseAddress === 'string' ? body.houseAddress.trim() : '';
    const street = typeof body.street === 'string' ? body.street.trim() : '';
    const addressLine = typeof body.addressLine === 'string' ? body.addressLine.trim() : '';
    const landmark = typeof body.landmark === 'string' ? body.landmark.trim() : '';
    const rawFullAddress = typeof body.fullAddress === 'string' ? body.fullAddress.trim() : '';
    const city = typeof body.city === 'string' ? body.city.trim() : '';
    const district = typeof body.district === 'string' ? body.district.trim() : '';
    const state = typeof body.state === 'string' ? body.state.trim() : 'Tamil Nadu';
    const pincode = typeof body.pincode === 'string' ? body.pincode.trim() : '';
    const addressParts = [
      houseAddress,
      street,
      addressLine,
      landmark ? `Landmark: ${landmark}` : '',
    ].filter(Boolean);
    const streetSummary = addressParts.length > 0 ? addressParts.join(', ') : rawFullAddress;
    const localityParts = [city, district, state && pincode ? `${state} - ${pincode}` : state || pincode].filter(Boolean);
    const fullAddress = (() => {
      if (rawFullAddress && (!district || rawFullAddress.toLowerCase().includes(district.toLowerCase())) && (!pincode || rawFullAddress.includes(pincode))) {
        return rawFullAddress;
      }
      return [streetSummary, localityParts.join(', ')].filter(Boolean).join(', ');
    })();
    const paymentMethodRaw = typeof body.paymentMethod === 'string' ? body.paymentMethod.trim().toLowerCase() : '';
    const upiUtr = typeof body.upiUtr === 'string' ? body.upiUtr.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 22) : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (!/^SWES-[A-Z0-9-]{4,32}$/.test(orderId)) {
      res.status(400).json({ ok: false, message: 'Invalid order ID format.' });
      return;
    }
    if (customerName.length < 2 || customerName.length > 100) {
      res.status(400).json({ ok: false, message: 'Please enter a valid customer name.' });
      return;
    }
    if (!/^[6-9][0-9]{9}$/.test(phone)) {
      res.status(400).json({ ok: false, message: 'Please enter a valid 10-digit Indian mobile number.' });
      return;
    }
    if (!effectiveEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(effectiveEmail)) {
      res.status(400).json({ ok: false, message: 'A valid email address is required for order confirmation.' });
      return;
    }
    if (fullAddress.length < 4 || district.length < 2) {
      res.status(400).json({ ok: false, message: 'Complete delivery address and district are required.' });
      return;
    }
    if (!/^[1-9][0-9]{5}$/.test(pincode)) {
      res.status(400).json({ ok: false, message: 'Please enter a valid 6-digit Indian pincode.' });
      return;
    }
    if (paymentMethodRaw !== 'cod' && paymentMethodRaw !== 'gpay') {
      res.status(400).json({ ok: false, message: 'Payment method must be Cash on Delivery or GPay.' });
      return;
    }
    if (rawItems.length === 0 || rawItems.length > 100) {
      res.status(400).json({ ok: false, message: 'Order must include at least one product.' });
      return;
    }

    const sanitizedItems = rawItems
      .map((entry) => {
        const it = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
        const name = sanitizeSheetCell(it.name, 120);
        const sku = sanitizeSheetCell(it.sku, 40);
        const productId = typeof it.productId === 'string' ? it.productId.trim().slice(0, 128) : '';
        const quantity = Number(it.quantity);
        const unitPrice = Number(it.unitPrice);
        if (!name || !Number.isInteger(quantity) || quantity < 1 || quantity > 100 || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1000000) {
          return null;
        }
        return {
          productId,
          sku,
          name,
          quantity,
          unitPrice,
          lineTotal: unitPrice * quantity,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (sanitizedItems.length === 0) {
      res.status(400).json({ ok: false, message: 'Invalid product items in order.' });
      return;
    }

    // Strict server-side live Firestore stock & Out-of-Stock enforcement (blocks direct API bypass)
    for (const item of sanitizedItems) {
      const lookup = item.productId
        ? await fetchLiveProductById(item.productId)
        : await fetchLiveProductBySkuOrName(item.sku, item.name);
      if (lookup.unavailable) {
        res.status(503).json({
          ok: false,
          error: 'STOCK_CHECK_UNAVAILABLE',
          message: 'Could not verify live product stock right now. Please try again in a moment.',
        });
        return;
      }
      if (!lookup.found || !lookup.product) {
        res.status(404).json({
          ok: false,
          error: 'INVALID_PRODUCT',
          message: `The product "${item.name}" is no longer available in the catalog.`,
        });
        return;
      }
      if (lookup.found && lookup.product) {
        const liveProd = lookup.product;
        if (!liveProd.isActive || liveProd.manualOutOfStock || liveProd.stock <= 0) {
          res.status(409).json({
            ok: false,
            error: 'OUT_OF_STOCK',
            productId: liveProd.id,
            message: `"${liveProd.name}" is currently OUT OF STOCK and cannot be ordered.`,
          });
          return;
        }
        if (item.quantity > liveProd.stock) {
          res.status(409).json({
            ok: false,
            error: 'INSUFFICIENT_STOCK',
            productId: liveProd.id,
            availableStock: liveProd.stock,
            message: `Only ${liveProd.stock} unit(s) of "${liveProd.name}" are currently available.`,
          });
          return;
        }
        const liveUnitPrice = liveProd.discountPriceInr > 0 && liveProd.discountPriceInr < liveProd.priceInr
          ? liveProd.discountPriceInr
          : liveProd.priceInr;
        item.unitPrice = liveUnitPrice;
        item.lineTotal = liveUnitPrice * item.quantity;
      }
    }

    const subtotal = sanitizedItems.reduce((sum, i) => sum + i.lineTotal, 0);
    const deliveryCharge = Number(body.deliveryCharge ?? 0);
    const discount = Number(body.discount ?? 0);
    if (!Number.isFinite(deliveryCharge) || deliveryCharge < 0 || deliveryCharge > 10000) {
      res.status(400).json({ ok: false, message: 'Invalid delivery charge.' });
      return;
    }
    const safeDiscount = Number.isFinite(discount) && discount >= 0 && discount <= 5000000 ? discount : 0;
    const total = subtotal + deliveryCharge;

    // Duplicate prevention across retries / double-clicks
    pruneSheetsIdempotencyCache();
    const existingEntry = submittedSheetsOrders.get(idempotencyKey) || submittedSheetsOrders.get(orderId);
    if (existingEntry) {
      res.status(200).json({ ok: true, duplicate: true, orderId: existingEntry.orderId });
      return;
    }
    if (inFlightSheetsOrders.has(idempotencyKey) || inFlightSheetsOrders.has(orderId)) {
      res.status(409).json({
        ok: false,
        error: 'DUPLICATE_IN_FLIGHT',
        message: 'Your order is already being submitted. Please wait a moment.',
      });
      return;
    }

    // Strict server-enforced payment & order statuses (never auto-mark Paid!)
    const paymentMethodLabel = paymentMethodRaw === 'cod' ? 'Cash on Delivery' : 'GPay';
    const paymentStatusLabel = paymentMethodRaw === 'cod' ? 'Payment Pending' : 'Verification Pending';
    const orderStatusLabel = paymentMethodRaw === 'cod' ? 'Payment Pending' : 'Verification Pending';

    const sheetPayload = {
      action: 'order',
      sheetName: 'Orders',
      orderId,
      timestamp: new Date().toISOString(),
      customerName: sanitizeSheetCell(customerName, 100),
      phone: sanitizeSheetCell(phone, 15),
      mobile: sanitizeSheetCell(phone, 15),
      email: sanitizeSheetCell(effectiveEmail, 140),
      customerEmail: sanitizeSheetCell(effectiveEmail, 140),
      'Customer Email': sanitizeSheetCell(effectiveEmail, 140),
      productName: sanitizeSheetCell(
        sanitizedItems.map((i) => `${i.name} (x${i.quantity})`).join(', '),
        1000
      ),
      quantity: sanitizedItems.reduce((sum, i) => sum + i.quantity, 0),
      price: sanitizeSheetCell(
        sanitizedItems.map((i) => `₹${i.unitPrice} x ${i.quantity} = ₹${i.lineTotal}`).join(', '),
        600
      ),
      subtotal,
      discount: safeDiscount,
      deliveryCharge,
      total,
      fullAddress: sanitizeSheetCell(fullAddress, 600),
      'Full Address': sanitizeSheetCell(fullAddress, 600),
      houseAddress: sanitizeSheetCell(houseAddress, 200),
      street: sanitizeSheetCell(street, 200),
      addressLine: sanitizeSheetCell(addressLine, 240),
      landmark: sanitizeSheetCell(landmark, 160),
      city: sanitizeSheetCell(city, 80),
      district: sanitizeSheetCell(district, 80),
      state: sanitizeSheetCell(state, 40),
      pincode: sanitizeSheetCell(pincode, 10),
      paymentMethod: paymentMethodLabel,
      paymentStatus: paymentStatusLabel,
      orderStatus: orderStatusLabel,
      upiUtr: sanitizeSheetCell(upiUtr, 22),
      notes: sanitizeSheetCell(notes, 400),
      items: sanitizedItems,
    };

    inFlightSheetsOrders.add(idempotencyKey);
    inFlightSheetsOrders.add(orderId);

    try {
      const { httpOk, httpStatus, rawText, contentType } = await postAppsScriptWithRetry(sheetsUrl, sheetPayload);
      const classified = classifyAppsScriptResponse(
        httpOk,
        httpStatus,
        contentType,
        rawText
      );
      if (!classified.ok) {
        console.error('Google Sheets order relay rejected request:', {
          status: httpStatus,
          orderId,
          reason: classified.reason,
        });
        res.status(502).json({
          ok: false,
          error: 'SHEETS_SCRIPT_ERROR',
          message: 'Could not save order to Google Sheets Orders tab right now. Please try again.',
        });
        return;
      }

      const reportedSheet = String(classified.parsed?.sheetName || classified.parsed?.tab || '').trim();
      if (reportedSheet !== 'Orders') {
        console.error('Google Sheets order tab was not confirmed:', { orderId, reportedSheet });
        res.status(502).json({
          ok: false,
          error: 'SHEETS_WRONG_TAB',
          message: reportedSheet
            ? `Apps Script routed order to "${reportedSheet}" instead of "Orders".`
            : 'Google Apps Script did not confirm the "Orders" tab. Redeploy the latest Apps Script.',
        });
        return;
      }

      const now = Date.now();
      submittedSheetsOrders.set(idempotencyKey, { orderId, savedAt: now });
      submittedSheetsOrders.set(orderId, { orderId, savedAt: now });

      res.status(200).json({
        ok: true,
        orderId,
        sheetName: reportedSheet || 'Orders',
        paymentMethod: paymentMethodLabel,
        paymentStatus: paymentStatusLabel,
        orderStatus: orderStatusLabel,
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      console.error('Google Sheets relay network failure:', { orderId, isTimeout });
      res.status(504).json({
        ok: false,
        error: isTimeout ? 'SHEETS_TIMEOUT' : 'SHEETS_NETWORK_ERROR',
        message: isTimeout
          ? 'Google Sheets took too long to respond. Please try placing the order again.'
          : 'Unable to reach Google Sheets right now. Please check your connection and try again.',
      });
    } finally {
      inFlightSheetsOrders.delete(idempotencyKey);
      inFlightSheetsOrders.delete(orderId);
    }
  });

  // Razorpay setup status (never leaks secret values!)
  app.get('/api/payments/razorpay/status', (_req: Request, res: Response) => {
    const cfg = getRazorpayConfig();
    res.json({
      configured: cfg.configured,
      keyIdPresent: Boolean(cfg.keyId),
      secretPresent: Boolean(cfg.keySecret),
      webhookSecretPresent: Boolean(cfg.webhookSecret),
      mode: cfg.configured ? 'configured' : 'disabled_setup_required',
      message: cfg.configured
        ? 'Razorpay server credentials are present. Complete a live test transaction before launching.'
        : 'Razorpay is not configured yet. Online payments remain disabled until RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are added to server secrets.',
    });
  });

  // Create Razorpay order securely on the server (disabled until keys are configured)
  app.post('/api/payments/razorpay/create-order', async (req: Request, res: Response) => {
    const customerAuth = await verifyCustomerBearerToken(req.header('authorization'));
    if (!customerAuth.ok) {
      res.status(customerAuth.status).json({ ok: false, message: customerAuth.message });
      return;
    }
    const ownerId = typeof req.body?.ownerId === 'string' ? req.body.ownerId.trim() : '';
    if (!ownerId || ownerId !== customerAuth.uid) {
      res.status(403).json({ ok: false, message: 'Payment owner does not match the authenticated customer.' });
      return;
    }
    const cfg = getRazorpayConfig();
    if (!cfg.configured) {
      res.status(503).json({
        error: 'RAZORPAY_NOT_CONFIGURED',
        message:
          'Online payment is disabled because Razorpay credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) are not configured on the server.',
      });
      return;
    }

    const amountInr = Number(req.body?.amountInr);
    const receipt = typeof req.body?.orderCode === 'string' ? req.body.orderCode.trim() : '';
    const pincode = typeof req.body?.pincode === 'string' ? req.body.pincode.trim() : '';

    if (!Number.isFinite(amountInr) || amountInr <= 0 || amountInr > 500000) {
      res.status(400).json({ error: 'INVALID_AMOUNT', message: 'Order amount must be a valid positive INR value.' });
      return;
    }
    if (!/^SWES-[A-Z0-9-]{4,32}$/.test(receipt)) {
      res.status(400).json({ error: 'INVALID_RECEIPT', message: 'A valid SWES order code is required.' });
      return;
    }
    const pinCheck = validateTamilNaduPincode(pincode);
    if (!pinCheck.valid) {
      res.status(400).json({ error: 'UNSUPPORTED_PINCODE', message: pinCheck.message });
      return;
    }

    try {
      const amountPaise = Math.round(amountInr * 100);
      const authHeader = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
      const rzpResponse = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt,
          notes: {
            brand: 'SWES COLLECTIONS',
            district: pinCheck.district || 'Tamil Nadu',
            pincode,
          },
        }),
      });

      if (!rzpResponse.ok) {
        res.status(502).json({
          error: 'RAZORPAY_ORDER_FAILED',
          message: 'Unable to create payment order with Razorpay. Verify your server credentials and mode.',
        });
        return;
      }

      const data = (await rzpResponse.json()) as { id?: string; amount?: number; currency?: string };
      res.status(201).json({
        razorpayOrderId: data.id,
        amount: data.amount,
        currency: data.currency || 'INR',
        keyId: cfg.keyId,
      });
    } catch {
      res.status(502).json({
        error: 'RAZORPAY_NETWORK_ERROR',
        message: 'Could not reach Razorpay API.',
      });
    }
  });

  // Verify Razorpay checkout signature on the server using timing-safe HMAC-SHA256
  app.post('/api/payments/razorpay/verify', async (req: Request, res: Response) => {
    const cfg = getRazorpayConfig();
    if (!cfg.configured) {
      res.status(503).json({
        error: 'RAZORPAY_NOT_CONFIGURED',
        message: 'Payment verification is disabled until Razorpay credentials are configured.',
      });
      return;
    }
    const customerAuth = await verifyCustomerBearerToken(req.header('authorization'));
    if (!customerAuth.ok || !customerAuth.uid) {
      res.status(customerAuth.status).json({ ok: false, message: customerAuth.message });
      return;
    }

    const razorpayOrderId = typeof req.body?.razorpay_order_id === 'string' ? req.body.razorpay_order_id.trim() : '';
    const razorpayPaymentId =
      typeof req.body?.razorpay_payment_id === 'string' ? req.body.razorpay_payment_id.trim() : '';
    const razorpaySignature =
      typeof req.body?.razorpay_signature === 'string' ? req.body.razorpay_signature.trim() : '';

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      res.status(400).json({ error: 'MISSING_SIGNATURE_FIELDS', message: 'Missing Razorpay verification fields.' });
      return;
    }

    const expectedHex = crypto
      .createHmac('sha256', cfg.keySecret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    const receivedBuf = Buffer.from(razorpaySignature, 'utf8');
    const verified =
      expectedBuf.length === receivedBuf.length && crypto.timingSafeEqual(expectedBuf, receivedBuf);

    if (!verified) {
      res.status(400).json({ verified: false, error: 'INVALID_SIGNATURE', message: 'Payment signature mismatch.' });
      return;
    }

    res.json({
      verified: true,
      razorpayOrderId,
      razorpayPaymentId,
      verifiedAt: new Date().toISOString(),
    });
  });

  // Razorpay Webhook receiver (raw body HMAC verification)
  app.post('/api/payments/razorpay/webhook', (req: RawBodyRequest, res: Response) => {
    const cfg = getRazorpayConfig();
    if (!cfg.webhookSecret) {
      res.status(503).json({ error: 'WEBHOOK_SECRET_NOT_CONFIGURED' });
      return;
    }
    const signature = req.header('X-Razorpay-Signature') || '';
    const rawBody = req.rawBody || Buffer.from('');
    const expected = crypto.createHmac('sha256', cfg.webhookSecret).update(rawBody).digest('hex');

    const expectedBuf = Buffer.from(expected, 'utf8');
    const receivedBuf = Buffer.from(signature, 'utf8');
    if (expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
      res.status(401).json({ error: 'INVALID_WEBHOOK_SIGNATURE' });
      return;
    }

    res.status(200).json({ received: true });
  });

  // Serve Vite middleware in dev or static dist/ in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  if (!process.env.VERCEL) {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`SWES COLLECTIONS server running on http://localhost:${PORT}`);
    });
  }
}

export const serverReady = startServer();

export default app;
