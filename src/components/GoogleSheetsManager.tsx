import { useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Trash2, X } from 'lucide-react';
import {
  clearSheetsAccessToken,
  connectGoogleSheetsAccount,
  CONTACT_MESSAGES_HEADERS,
  CONTACT_MESSAGES_TAB_NAME,
  extractSpreadsheetId,
  getCachedSheetsAccessToken,
  inspectSpreadsheet,
  ORDERS_TAB_NAME,
  configureStoreTabsPreservingData,
  type SpreadsheetInspection,
} from '../lib/googleSheetsClient';

export function GoogleSheetsManager() {
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    getCachedSheetsAccessToken()
  );
  const [connectedEmail, setConnectedEmail] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [sheetInput, setSheetInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [inspection, setInspection] = useState<SpreadsheetInspection | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleConnect = async () => {
    setError(null);
    setSuccessMessage(null);
    setConnecting(true);
    try {
      const { accessToken: token, email } = await connectGoogleSheetsAccount();
      setAccessToken(token);
      setConnectedEmail(email);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google Sheets connection was cancelled or blocked. Please allow pop-ups and try again.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = () => {
    clearSheetsAccessToken();
    setAccessToken(null);
    setConnectedEmail(null);
    setInspection(null);
    setConfirmOpen(false);
  };

  const handleInspect = async () => {
    setError(null);
    setSuccessMessage(null);
    const id = extractSpreadsheetId(sheetInput);
    if (!id) {
      setError('Paste a valid Google Sheets URL or Spreadsheet ID.');
      return;
    }
    if (!accessToken) {
      setError('Please sign in with Google to connect Google Sheets first.');
      return;
    }
    setLoading(true);
    try {
      const result = await inspectSpreadsheet(id, accessToken);
      setInspection(result);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        setAccessToken(null);
        setConnectedEmail(null);
      }
      setError(err instanceof Error ? err.message : 'Could not inspect spreadsheet.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async () => {
    if (!inspection || !accessToken) return;
    setError(null);
    setSuccessMessage(null);
    setResetting(true);
    try {
      const verified = await configureStoreTabsPreservingData(
        inspection.spreadsheetId,
        accessToken,
        inspection
      );
      setInspection(verified);
      setConfirmOpen(false);
      if (verified.ordersTab && verified.contactMessagesTab) {
        setSuccessMessage(
          `Verified on "${verified.title}": "${verified.ordersTab.title}" and "${verified.contactMessagesTab.title}" exist, with existing rows preserved.`
        );
      } else {
        setError(
          'Configuration finished, but live verification detected a missing tab. Please inspect the table below.'
        );
      }
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        setAccessToken(null);
        setConnectedEmail(null);
      }
      setConfirmOpen(false);
      setError(err instanceof Error ? err.message : 'Configuration failed.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="bg-white border border-[#E6D3D8] p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#F0E3E7] pb-4">
        <div className="space-y-1">
          <h3 className="font-serif text-xl font-medium text-[#2D2226]">
            Direct Google Sheets Setup
          </h3>
          <p className="text-xs text-[#6B555B] leading-relaxed">
            Connect Google Sheets to inspect your live spreadsheet, create missing{' '}
            <strong>{ORDERS_TAB_NAME}</strong> / <strong>{CONTACT_MESSAGES_TAB_NAME}</strong> tabs,
            preserve all existing rows, and verify the result live. No data-reset operation is
            available.
          </p>
        </div>
        {accessToken && (
          <button
            type="button"
            onClick={handleDisconnect}
            className="text-xs font-medium text-[#6B555B] underline hover:text-[#2D2226] shrink-0 cursor-pointer"
          >
            Disconnect
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 bg-[#FFF1F2] border border-[#F5C6CE] text-xs text-[#8D3A51] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-3 bg-[#F2F8F5] border border-[#C6E0D3] text-xs text-[#2D6A4F] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{successMessage}</span>
        </div>
      )}

      {!accessToken ? (
        <div className="bg-[#FCF9F7] border border-[#E6D3D8] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#2D2226]">Connect your Google Sheets account</p>
            <p className="text-xs text-[#6B555B]">
              Uses an in-memory session only to read, create tabs, and clear rows with your
              explicit confirmation.
            </p>
          </div>
          <button
            type="button"
            disabled={connecting}
            onClick={() => void handleConnect()}
            className="inline-flex items-center gap-3 px-4 py-2.5 bg-white border border-[#747775] text-[#1F1F1F] text-sm font-medium hover:bg-[#F8F9FA] disabled:opacity-60 cursor-pointer shrink-0"
          >
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              className="w-4 h-4 shrink-0"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>{connecting ? 'Connecting...' : 'Sign in with Google'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {connectedEmail && (
            <p className="text-[11px] text-[#2D6A4F]">Connected as {connectedEmail}</p>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={sheetInput}
              onChange={(e) => setSheetInput(e.target.value)}
              placeholder="Paste your Google Spreadsheet URL or ID"
              className="flex-1 px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-xs font-mono text-[#2D2226] focus:outline-none focus:border-[#A94B65]"
            />
            <button
              type="button"
              disabled={loading || !sheetInput.trim()}
              onClick={() => void handleInspect()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#2D2226] text-white text-xs font-medium hover:bg-[#A94B65] disabled:opacity-50 cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Checking...' : 'Inspect Spreadsheet'}
            </button>
          </div>

          {inspection && (
            <div className="border border-[#E6D3D8] bg-[#FCF9F7] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-[#6B555B]">Live Spreadsheet</p>
                  <p className="font-serif text-lg font-medium text-[#2D2226]">
                    {inspection.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  disabled={resetting}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Configure Both Tabs
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="bg-white border border-[#E6D3D8] p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#2D2226]">{ORDERS_TAB_NAME}</span>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-medium border ${
                        inspection.ordersTab
                          ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                          : 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51]'
                      }`}
                    >
                      {inspection.ordersTab ? 'Exists' : 'Missing'}
                    </span>
                  </div>
                  <p className="text-[#6B555B]">
                    Data rows: <strong className="font-mono">{inspection.ordersTab?.dataRowCount ?? 0}</strong>
                  </p>
                  {inspection.ordersTab && (
                    <p className="text-[11px] text-[#5A464C] break-words">
                      Headers: {inspection.ordersTab.headers.join(', ') || 'None yet'}
                    </p>
                  )}
                </div>

                <div className="bg-white border border-[#E6D3D8] p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#2D2226]">{CONTACT_MESSAGES_TAB_NAME}</span>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-medium border ${
                        inspection.contactMessagesTab
                          ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                          : 'bg-[#FBF6EB] border-[#E6D6B8] text-[#8D6E2E]'
                      }`}
                    >
                      {inspection.contactMessagesTab ? 'Exists' : 'Will Be Created'}
                    </span>
                  </div>
                  <p className="text-[#6B555B]">
                    Data rows:{' '}
                    <strong className="font-mono">
                      {inspection.contactMessagesTab?.dataRowCount ?? 0}
                    </strong>
                  </p>
                  <p className="text-[11px] text-[#5A464C] break-words">
                    Headers:{' '}
                    {inspection.contactMessagesTab?.headers.join(', ') ||
                      CONTACT_MESSAGES_HEADERS.join(', ')}
                  </p>
                </div>
              </div>

              {inspection.tabs.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-[#6B555B]">
                    All tabs in file:{' '}
                    {inspection.tabs
                      .map((t) => `${t.title} (${t.dataRowCount} rows)`)
                      .join(' · ')}
                  </p>
                  {inspection.tabs.some((t) => t.title.trim().toLowerCase() === 'sheet1') && (
                    <p className="text-[11px] text-[#2D6A4F] bg-[#F2F8F5] border border-[#C6E0D3] px-2.5 py-1.5 font-medium">
                      Protected: &ldquo;Sheet1&rdquo; is read-only here and will NOT be cleared,
                      overwritten, renamed, deleted, or modified.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Explicit confirmation before adding tabs or headers; existing rows are never cleared */}
      {confirmOpen && inspection && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => !resetting && setConfirmOpen(false)}
        >
          <div
            className="bg-white border border-[#E6D3D8] max-w-lg w-full p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#F0E3E7] pb-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-[#8D3A51] shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-serif text-xl font-medium text-[#2D2226]">
                    Confirm Safe Google Sheets Setup
                  </h4>
                  <p className="text-xs text-[#6B555B]">{inspection.title}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={resetting}
                onClick={() => setConfirmOpen(false)}
                aria-label="Cancel reset"
                className="p-1 text-[#5A464C] hover:text-[#2D2226] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-[#4A383E] space-y-2 leading-relaxed">
              <p>This action preserves existing rows and makes only the following changes:</p>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  <strong>{ORDERS_TAB_NAME}</strong>:{' '}
                  {inspection.ordersTab
                    ? `Preserve ${inspection.ordersTab.dataRowCount} existing data row(s) and add only missing "Customer Email" / "Full Address" headers if needed.`
                    : 'Create the "Orders" tab with standard header columns.'}
                </li>
                <li>
                  <strong>{CONTACT_MESSAGES_TAB_NAME}</strong>:{' '}
                  {inspection.contactMessagesTab
                    ? `Preserve ${inspection.contactMessagesTab.dataRowCount} existing data row(s) and ensure the exact 8 headers.`
                    : 'Create the "Contact Messages" tab with the exact 8 headers.'}
                </li>
                <li>
                  <strong>Sheet1</strong> and any other tabs are <strong>strictly protected</strong>
                  — they will <strong>never</strong> be cleared, overwritten, renamed, deleted, or
                  modified.
                </li>
                <li>
                  Your spreadsheet itself, Apps Script, Web App deployment, and website
                  products/orders in Firestore are <strong>not</strong> deleted.
                </li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F0E3E7]">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 border border-[#E6D3D8] bg-white text-xs font-medium text-[#5A464C] hover:bg-[#F5EDE8] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleConfirmReset()}
                className="px-4 py-2 bg-[#8D3A51] text-white text-xs font-medium hover:bg-[#2D2226] disabled:opacity-50 cursor-pointer"
              >
                {resetting ? 'Updating & Verifying...' : 'Confirm Safe Setup'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
