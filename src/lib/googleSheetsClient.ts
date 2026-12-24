import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from 'firebase/auth';
import { auth } from './firebase';

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

export const ORDERS_TAB_NAME = 'Orders';
export const CONTACT_MESSAGES_TAB_NAME = 'Contact Messages';

export const CONTACT_MESSAGES_HEADERS = [
  'Message ID',
  'Customer Name',
  'Email',
  'Phone Number',
  'Message',
  'Submission Date',
  'Submission Time',
  'Message Status',
] as const;

export const DEFAULT_ORDERS_HEADERS = [
  'Timestamp',
  'Order ID',
  'Customer Name',
  'Mobile Number',
  'Customer Email',
  'Products',
  'Quantity',
  'Price Breakdown',
  'Subtotal',
  'Discount',
  'Delivery Charge',
  'Total Amount',
  'Full Address',
  'District',
  'Pincode',
  'Payment Method',
  'Payment Status',
  'Order Status',
  'UPI UTR',
  'Notes',
] as const;

// Strictly in-memory OAuth access token cache (never localStorage or sessionStorage)
let cachedSheetsAccessToken: string | null = null;
let listenerInitialized = false;

function ensureAuthClearListener() {
  if (listenerInitialized) return;
  listenerInitialized = true;
  onAuthStateChanged(auth, (currentUser) => {
    if (!currentUser) {
      cachedSheetsAccessToken = null;
    }
  });
}

export function getCachedSheetsAccessToken(): string | null {
  ensureAuthClearListener();
  return cachedSheetsAccessToken;
}

export function clearSheetsAccessToken(): void {
  cachedSheetsAccessToken = null;
}

export async function connectGoogleSheetsAccount(): Promise<{
  accessToken: string;
  email: string | null;
}> {
  ensureAuthClearListener();
  const provider = new GoogleAuthProvider();
  provider.addScope(SHEETS_SCOPE);
  provider.setCustomParameters({ prompt: 'select_account' });

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Could not obtain Google Sheets access token. Please try again.');
  }
  cachedSheetsAccessToken = credential.accessToken;
  return {
    accessToken: credential.accessToken,
    email: result.user.email,
  };
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

export interface SheetTabSummary {
  sheetId: number;
  title: string;
  headers: string[];
  dataRowCount: number;
}

export interface SpreadsheetInspection {
  spreadsheetId: string;
  title: string;
  tabs: SheetTabSummary[];
  ordersTab: SheetTabSummary | null;
  contactMessagesTab: SheetTabSummary | null;
}

function encodeA1Sheet(title: string, cellRange: string): string {
  const escaped = title.replace(/'/g, "''");
  return encodeURIComponent(`'${escaped}'!${cellRange}`);
}

async function sheetsFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (resp.status === 401) {
    clearSheetsAccessToken();
    const err = new Error('Your Google Sheets connection expired. Please sign in again.');
    (err as Error & { status?: number }).status = 401;
    throw err;
  }
  return resp;
}

function parseErrorMessage(json: unknown, fallback: string): string {
  const msg = (json as { error?: { message?: string } } | null)?.error?.message;
  return typeof msg === 'string' && msg.trim() ? msg.trim() : fallback;
}

export async function inspectSpreadsheet(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetInspection> {
  const metaResp = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=properties.title,sheets(properties(sheetId,title,index))`,
    accessToken
  );
  const metaJson = (await metaResp.json().catch(() => null)) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  } | null;

  if (!metaResp.ok || !metaJson) {
    throw new Error(
      parseErrorMessage(metaJson, `Could not read spreadsheet (HTTP ${metaResp.status}).`)
    );
  }

  const rawTabs = metaJson.sheets || [];
  const tabs: SheetTabSummary[] = [];

  for (const t of rawTabs) {
    const title = String(t.properties?.title || '');
    const sheetId = Number(t.properties?.sheetId ?? 0);
    if (!title) continue;

    // Fetch row 1 headers
    const hdrResp = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeA1Sheet(title, 'A1:ZZ1')}`,
      accessToken
    );
    const hdrJson = (await hdrResp.json().catch(() => null)) as { values?: string[][] } | null;
    const headers = (hdrJson?.values?.[0] || []).map((h) => String(h || '').trim());

    // Fetch all rows in columns A:H to accurately count non-empty data rows below header
    const rowsResp = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeA1Sheet(title, 'A2:ZZ')}`,
      accessToken
    );
    const rowsJson = (await rowsResp.json().catch(() => null)) as { values?: unknown[][] } | null;
    const dataRowCount = (rowsJson?.values || []).filter((r) =>
      Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== '')
    ).length;

    tabs.push({ sheetId, title, headers, dataRowCount });
  }

  const ordersTab =
    tabs.find((t) => t.title.trim().toLowerCase() === ORDERS_TAB_NAME.toLowerCase()) || null;
  const contactMessagesTab =
    tabs.find(
      (t) => t.title.trim().toLowerCase() === CONTACT_MESSAGES_TAB_NAME.toLowerCase()
    ) || null;

  return {
    spreadsheetId,
    title: String(metaJson.properties?.title || 'Google Spreadsheet'),
    tabs,
    ordersTab,
    contactMessagesTab,
  };
}

export async function configureStoreTabsPreservingData(
  spreadsheetId: string,
  accessToken: string,
  current: SpreadsheetInspection
): Promise<SpreadsheetInspection> {
  const requests: Record<string, unknown>[] = [];

  // 1. Create "Orders" tab if missing
  if (!current.ordersTab) {
    requests.push({
      addSheet: {
        properties: { title: ORDERS_TAB_NAME },
      },
    });
  }

  // 2. Create "Contact Messages" tab if missing
  if (!current.contactMessagesTab) {
    requests.push({
      addSheet: {
        properties: { title: CONTACT_MESSAGES_TAB_NAME },
      },
    });
  }

  if (requests.length > 0) {
    const batchResp = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      }
    );
    const batchJson = await batchResp.json().catch(() => null);
    if (!batchResp.ok) {
      throw new Error(
        parseErrorMessage(batchJson, `Could not create tabs (HTTP ${batchResp.status}).`)
      );
    }
  }

  // 3. Re-read titles so exact tab casing is used (hard guard: NEVER touch Sheet1 or any other tab)
  const ordersTitle = current.ordersTab?.title || ORDERS_TAB_NAME;
  const messagesTitle = current.contactMessagesTab?.title || CONTACT_MESSAGES_TAB_NAME;
  if (
    ordersTitle.trim().toLowerCase() !== ORDERS_TAB_NAME.toLowerCase() ||
    messagesTitle.trim().toLowerCase() !== CONTACT_MESSAGES_TAB_NAME.toLowerCase()
  ) {
    throw new Error('Safety check blocked update: only "Orders" and "Contact Messages" tabs may be modified.');
  }

  // 4. Preserve existing Orders headers (or create default ones), ensuring Customer Email & Full Address exist
  const existingOrderHeaders = (current.ordersTab?.headers || []).filter((h) => h.length > 0);
  const nextOrderHeaders =
    existingOrderHeaders.length > 0 ? [...existingOrderHeaders] : [...DEFAULT_ORDERS_HEADERS];
  for (const requiredCol of ['Customer Email', 'Full Address']) {
    const hasCol = nextOrderHeaders.some(
      (h) => h.trim().toLowerCase() === requiredCol.toLowerCase()
    );
    if (!hasCol) nextOrderHeaders.push(requiredCol);
  }

  // 5. Write/add headers without clearing or modifying any existing data rows.
  const writeHeaders = async (title: string, headers: string[]) => {
    const putResp = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeA1Sheet(title, 'A1')}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [headers] }),
      }
    );
    const putJson = await putResp.json().catch(() => null);
    if (!putResp.ok) {
      throw new Error(
        parseErrorMessage(putJson, `Could not update headers in "${title}" (HTTP ${putResp.status}).`)
      );
    }
  };

  await writeHeaders(ordersTitle, nextOrderHeaders);
  await writeHeaders(messagesTitle, [...CONTACT_MESSAGES_HEADERS]);

  // 7. Re-inspect actual spreadsheet to strictly verify both tabs & zero leftover rows
  return inspectSpreadsheet(spreadsheetId, accessToken);
}
