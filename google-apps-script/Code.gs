/**
 * SWES COLLECTIONS — Unified Google Apps Script Web App
 * ONE Google Spreadsheet with TWO strictly separated sheet tabs:
 *   1. "Orders"           — All existing & new customer orders (never touched by contact messages)
 *   2. "Contact Messages" — All website contact form submissions (never mixed with orders)
 *
 * Deployment steps:
 *   1. Open your existing SWES COLLECTIONS Google Spreadsheet.
 *   2. Go to Extensions -> Apps Script.
 *   3. Replace Code.gs with this file (it preserves all existing rows & headers in "Orders").
 *   4. Click Deploy -> Manage deployments -> Edit (pencil icon) -> Version: New version -> Deploy.
 *      (Execute as: Me | Who has access: Anyone)
 */

const ORDERS_TAB = 'Orders';
const MESSAGES_TAB = 'Contact Messages';

const CONTACT_HEADERS = [
  'Message ID',
  'Customer Name',
  'Email',
  'Phone Number',
  'Message',
  'Submission Date',
  'Submission Time',
  'Message Status',
];

const DEFAULT_ORDER_HEADERS = [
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
];

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function normalizeHeader(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function formatIstDateTime(isoString) {
  const d = isoString ? new Date(isoString) : new Date();
  const validDate = isNaN(d.getTime()) ? new Date() : d;
  return {
    date: Utilities.formatDate(validDate, 'Asia/Kolkata', 'dd MMM yyyy'),
    time: Utilities.formatDate(validDate, 'Asia/Kolkata', 'hh:mm:ss a'),
  };
}

function getOrCreateOrdersSheet(ss) {
  let sheet = ss.getSheetByName(ORDERS_TAB);
  if (!sheet) {
    // Always create a dedicated "Orders" tab — NEVER modify, rename, clear, or write to "Sheet1"
    sheet = ss.insertSheet(ORDERS_TAB);
    sheet.appendRow(DEFAULT_ORDER_HEADERS);
    sheet.getRange(1, 1, 1, DEFAULT_ORDER_HEADERS.length).setFontWeight('bold');
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(DEFAULT_ORDER_HEADERS);
    sheet.getRange(1, 1, 1, DEFAULT_ORDER_HEADERS.length).setFontWeight('bold');
  }
  return sheet;
}

function getOrCreateMessagesSheet(ss) {
  let sheet = ss.getSheetByName(MESSAGES_TAB);
  if (!sheet) {
    sheet = ss.insertSheet(MESSAGES_TAB);
    sheet.appendRow(CONTACT_HEADERS);
    sheet.getRange(1, 1, 1, CONTACT_HEADERS.length).setFontWeight('bold');
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(CONTACT_HEADERS);
    sheet.getRange(1, 1, 1, CONTACT_HEADERS.length).setFontWeight('bold');
  }
  return sheet;
}

function ensureOrderColumn(sheet, headers, desiredName) {
  const wanted = normalizeHeader(desiredName);
  const existingIdx = headers.findIndex((h) => normalizeHeader(h) === wanted);
  if (existingIdx !== -1) return existingIdx;
  const newColIdx = headers.length;
  sheet.getRange(1, newColIdx + 1).setValue(desiredName).setFontWeight('bold');
  headers.push(desiredName);
  return newColIdx;
}

function resolveOrderValue(headerNorm, data) {
  if (headerNorm === 'timestamp' || headerNorm === 'date' || headerNorm === 'order date') {
    return data.timestamp || new Date().toISOString();
  }
  if (headerNorm === 'order id' || headerNorm === 'orderid' || headerNorm === 'order code') {
    return data.orderId || '';
  }
  if (headerNorm === 'customer name' || headerNorm === 'name') {
    return data.customerName || data.name || '';
  }
  if (headerNorm === 'mobile' || headerNorm === 'mobile number' || headerNorm === 'phone' || headerNorm === 'phone number') {
    return data.phone || data.mobile || '';
  }
  if (headerNorm === 'customer email' || headerNorm === 'email' || headerNorm === 'email address') {
    return data['Customer Email'] || data.customerEmail || data.email || '';
  }
  if (headerNorm === 'products' || headerNorm === 'product' || headerNorm === 'product name' || headerNorm === 'items') {
    return data.productName || '';
  }
  if (headerNorm === 'quantity' || headerNorm === 'qty') {
    return data.quantity ?? '';
  }
  if (headerNorm === 'price' || headerNorm === 'price breakdown' || headerNorm === 'item prices') {
    return data.price || '';
  }
  if (headerNorm === 'subtotal') {
    return data.subtotal ?? '';
  }
  if (headerNorm === 'discount') {
    return data.discount ?? 0;
  }
  if (headerNorm === 'delivery' || headerNorm === 'delivery charge' || headerNorm === 'shipping') {
    return data.deliveryCharge ?? 0;
  }
  if (headerNorm === 'total' || headerNorm === 'total amount' || headerNorm === 'order total') {
    return data.total ?? '';
  }
  if (headerNorm === 'full address' || headerNorm === 'address' || headerNorm === 'delivery address') {
    return data['Full Address'] || data.fullAddress || '';
  }
  if (headerNorm === 'house' || headerNorm === 'house address' || headerNorm === 'door no') {
    return data.houseAddress || '';
  }
  if (headerNorm === 'street') {
    return data.street || '';
  }
  if (headerNorm === 'area' || headerNorm === 'address line') {
    return data.addressLine || '';
  }
  if (headerNorm === 'landmark') {
    return data.landmark || '';
  }
  if (headerNorm === 'city') {
    return data.city || '';
  }
  if (headerNorm === 'district') {
    return data.district || '';
  }
  if (headerNorm === 'state') {
    return data.state || 'Tamil Nadu';
  }
  if (headerNorm === 'pincode' || headerNorm === 'pin code' || headerNorm === 'postal code') {
    return data.pincode || '';
  }
  if (headerNorm === 'payment method') {
    return data.paymentMethod || '';
  }
  if (headerNorm === 'payment status') {
    return data.paymentStatus || '';
  }
  if (headerNorm === 'order status' || headerNorm === 'status') {
    return data.orderStatus || '';
  }
  if (headerNorm === 'upi utr' || headerNorm === 'utr' || headerNorm === 'transaction id') {
    return data.upiUtr || '';
  }
  if (headerNorm === 'notes' || headerNorm === 'order notes') {
    return data.notes || '';
  }
  return '';
}

function handleSaveOrder(ss, data) {
  const sheet = getOrCreateOrdersSheet(ss);
  const lastCol = Math.max(1, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);

  // Ensure required columns exist without moving, deleting, or modifying existing Sheet1 data.
  ensureOrderColumn(sheet, headers, 'Customer Email');
  ensureOrderColumn(sheet, headers, 'Full Address');

  const orderId = String(data.orderId || data.orderCode || '').trim();
  if (orderId) {
    const orderIdHeaderIndex = headers.findIndex((header) => {
      const normalized = normalizeHeader(header);
      return normalized === 'order id' || normalized === 'orderid' || normalized === 'order code';
    });
    if (orderIdHeaderIndex >= 0 && sheet.getLastRow() >= 2) {
      const existingIds = sheet.getRange(2, orderIdHeaderIndex + 1, sheet.getLastRow() - 1, 1).getValues();
      for (let i = 0; i < existingIds.length; i++) {
        if (String(existingIds[i][0] || '').trim() === orderId) {
          return jsonResponse({
            ok: true,
            duplicate: true,
            sheetName: ORDERS_TAB,
            orderId,
          });
        }
      }
    }
  }

  const row = headers.map((header) => resolveOrderValue(normalizeHeader(header), data));
  sheet.appendRow(row);

  return jsonResponse({
    ok: true,
    duplicate: false,
    sheetName: ORDERS_TAB,
    orderId,
  });
}

function handleSaveContactMessage(ss, data) {
  const sheet = getOrCreateMessagesSheet(ss);
  const ist = formatIstDateTime(data.timestamp);
  const messageId = String(data['Message ID'] || data.messageId || ('enq_' + new Date().getTime())).trim();
  const name = String(data['Customer Name'] || data.customerName || data.name || '');
  const email = String(data.Email || data.customerEmail || data.email || '');
  const phone = String(data['Phone Number'] || data.phone || data.mobile || '');
  const message = String(data.Message || data.message || '');
  const submissionDate = String(data['Submission Date'] || data.date || ist.date);
  const submissionTime = String(data['Submission Time'] || data.time || ist.time);
  const rawStatus = String(data['Message Status'] || data.status || 'New').trim();
  const status = (rawStatus === 'Read' || rawStatus === 'Replied') ? rawStatus : 'New';

  // Prevent duplicate rows on retries by checking Column A (Message ID)
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2 && messageId) {
    const existingIds = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < existingIds.length; i++) {
      if (String(existingIds[i][0] || '').trim() === messageId) {
        return jsonResponse({
          ok: true,
          duplicate: true,
          sheetName: MESSAGES_TAB,
          messageId: messageId,
        });
      }
    }
  }

  sheet.appendRow([
    messageId,
    name,
    email,
    phone,
    message,
    submissionDate,
    submissionTime,
    status,
  ]);

  return jsonResponse({
    ok: true,
    duplicate: false,
    sheetName: MESSAGES_TAB,
    messageId: messageId,
  });
}

function handleGetContactMessages(ss) {
  const sheet = getOrCreateMessagesSheet(ss);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return jsonResponse({
      ok: true,
      sheetName: MESSAGES_TAB,
      messages: [],
    });
  }

  const values = sheet.getRange(2, 1, lastRow - 1, CONTACT_HEADERS.length).getValues();
  const messages = values
    .filter((row) => String(row[1] || '').trim() || String(row[4] || '').trim())
    .map((row) => ({
      messageId: String(row[0] || ''),
      name: String(row[1] || ''),
      email: String(row[2] || ''),
      phone: String(row[3] || ''),
      message: String(row[4] || ''),
      date: row[5] instanceof Date
        ? Utilities.formatDate(row[5], 'Asia/Kolkata', 'dd MMM yyyy')
        : String(row[5] || ''),
      time: row[6] instanceof Date
        ? Utilities.formatDate(row[6], 'Asia/Kolkata', 'hh:mm:ss a')
        : String(row[6] || ''),
      status: String(row[7] || 'New'),
    }))
    .reverse();

  return jsonResponse({
    ok: true,
    sheetName: MESSAGES_TAB,
    messages: messages,
  });
}

function handleUpdateContactStatus(ss, data) {
  const sheet = getOrCreateMessagesSheet(ss);
  const targetId = String(data.messageId || data['Message ID'] || '').trim();
  const rawStatus = String(data.status || data['Message Status'] || '').trim();
  const allowed = { new: 'New', read: 'Read', replied: 'Replied' };
  const nextStatus = allowed[rawStatus.toLowerCase()];

  if (!targetId || !nextStatus) {
    return jsonResponse({ ok: false, message: 'Valid messageId and status (New/Read/Replied) are required.' });
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return jsonResponse({ ok: false, message: 'No contact messages found.' });
  }

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || '').trim() === targetId) {
      sheet.getRange(i + 2, 8).setValue(nextStatus);
      return jsonResponse({
        ok: true,
        sheetName: MESSAGES_TAB,
        messageId: targetId,
        status: nextStatus,
      });
    }
  }

  return jsonResponse({ ok: false, message: 'Message ID not found in Contact Messages tab.' });
}

function doGet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return jsonResponse({
    ok: true,
    service: 'SWES COLLECTIONS Google Sheets Relay',
    tabs: {
      orders: Boolean(ss.getSheetByName(ORDERS_TAB)),
      contactMessages: Boolean(ss.getSheetByName(MESSAGES_TAB)),
    },
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const data = JSON.parse(raw);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const action = String(data.action || data.type || '').trim().toLowerCase();
    const sheetName = String(data.sheetName || '').trim();

    if (action === 'contract_probe') {
      return jsonResponse({
        ok: true,
        probe: true,
        service: 'SWES COLLECTIONS Google Sheets Relay',
        tabs: {
          orders: Boolean(ss.getSheetByName(ORDERS_TAB)),
          contactMessages: Boolean(ss.getSheetByName(MESSAGES_TAB)),
        },
      });
    }

    if (action === 'contact_message' || sheetName === MESSAGES_TAB) {
      if (action === 'get_contact_messages') {
        return handleGetContactMessages(ss);
      }
      if (action === 'update_contact_status') {
        return handleUpdateContactStatus(ss, data);
      }
      return handleSaveContactMessage(ss, data);
    }

    if (action === 'get_contact_messages') {
      return handleGetContactMessages(ss);
    }

    if (action === 'update_contact_status') {
      return handleUpdateContactStatus(ss, data);
    }

    if (action === 'order' || sheetName === ORDERS_TAB || Boolean(data.orderId)) {
      return handleSaveOrder(ss, data);
    }

    return jsonResponse({
      ok: false,
      message: 'Unrecognized request action. Expected "order", "contact_message", "get_contact_messages", or "update_contact_status".',
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      message: err && err.message ? String(err.message) : 'Apps Script error',
    });
  } finally {
    lock.releaseLock();
  }
}
