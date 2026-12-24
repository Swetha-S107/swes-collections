import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  ShieldAlert,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { useStore } from '../context/StoreContext';
import { db, OperationType } from '../lib/firebase';
import { buildWhatsAppLink, formatInr } from '../lib/pincode';
import {
  buildUpiIntentUrl,
  buildUpiQrUri,
  compressPaymentScreenshot,
  isValidUpiId,
  isValidUtr,
  normalizeUtr,
  UPI_APP_OPTIONS,
  type UpiAppKey,
} from '../lib/upi';
import { PAYMENT_STATUS_LABELS, type OrderRecord, type PaymentStatus } from '../types';

interface UpiPaymentPanelProps {
  order: OrderRecord;
  onPaymentSubmitted?: (info: { upiUtr: string; upiApp: UpiAppKey }) => void;
}

export function UpiPaymentPanel({ order, onPaymentSubmitted }: UpiPaymentPanelProps) {
  const { settings, user, showToast } = useStore();
  const [selectedApp, setSelectedApp] = useState<UpiAppKey>('gpay');
  const [copied, setCopied] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState(false);

  const [utrInput, setUtrInput] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [screenshotName, setScreenshotName] = useState<string>('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedUtr, setSubmittedUtr] = useState<string | null>(
    order.paymentStatus === 'verification_pending' ? order.upiUtr || null : null
  );
  const [localPaymentStatus, setLocalPaymentStatus] = useState<PaymentStatus>(order.paymentStatus);

  const inFlightRef = useRef(false);

  useEffect(() => {
    setLocalPaymentStatus(order.paymentStatus);
    if (order.paymentStatus === 'verification_pending' && order.upiUtr) {
      setSubmittedUtr(order.upiUtr);
    }
  }, [order.paymentStatus, order.upiUtr]);

  const upiConfigured = Boolean(
    settings.upiEnabled && settings.upiId.trim() && isValidUpiId(settings.upiId)
  );

  const upiQrUri = useMemo(() => {
    if (!upiConfigured) return '';
    return buildUpiQrUri({
      upiId: settings.upiId,
      payeeName: settings.upiPayeeName || settings.brandName,
      amountInr: order.totalInr,
      orderCode: order.orderCode,
    });
  }, [upiConfigured, settings.upiId, settings.upiPayeeName, settings.brandName, order.totalInr, order.orderCode]);

  const activeIntentUrl = useMemo(() => {
    if (!upiConfigured) return '#';
    return buildUpiIntentUrl(selectedApp, {
      upiId: settings.upiId,
      payeeName: settings.upiPayeeName || settings.brandName,
      amountInr: order.totalInr,
      orderCode: order.orderCode,
    });
  }, [selectedApp, upiConfigured, settings.upiId, settings.upiPayeeName, settings.brandName, order.totalInr, order.orderCode]);

  const genericUpiUrl = useMemo(() => {
    if (!upiConfigured) return '#';
    return buildUpiIntentUrl('other', {
      upiId: settings.upiId,
      payeeName: settings.upiPayeeName || settings.brandName,
      amountInr: order.totalInr,
      orderCode: order.orderCode,
    });
  }, [upiConfigured, settings.upiId, settings.upiPayeeName, settings.brandName, order.totalInr, order.orderCode]);

  // Generate dynamic QR code entirely client-side (no external QR service receives order data)
  useEffect(() => {
    if (!upiQrUri) {
      setQrDataUrl('');
      setQrError(false);
      return;
    }
    let active = true;
    QRCode.toDataURL(upiQrUri, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#2D2226',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!active) return;
        setQrDataUrl(url);
        setQrError(false);
      })
      .catch(() => {
        if (!active) return;
        setQrDataUrl('');
        setQrError(true);
      });
    return () => {
      active = false;
    };
  }, [upiQrUri]);

  const handleCopyUpiId = async () => {
    const value = settings.upiId.trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      showToast('UPI ID copied.');
    } catch {
      // Fallback copy method for restricted iframes
      const el = document.createElement('textarea');
      el.value = value;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        showToast('UPI ID copied.');
      } catch {
        showToast('Could not copy automatically. Please select and copy the UPI ID.');
      }
      document.body.removeChild(el);
    }
    window.setTimeout(() => setCopied(false), 2500);
  };

  const handleScreenshotChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSubmitError(null);
    setUploadingImage(true);
    try {
      const compressed = await compressPaymentScreenshot(file);
      setScreenshotUrl(compressed);
      setScreenshotName(file.name);
    } catch (err) {
      setScreenshotUrl(null);
      setScreenshotName('');
      setSubmitError(err instanceof Error ? err.message : 'Could not process screenshot.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleSubmitPaymentProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current) return;
    setSubmitError(null);

    if (!user || !user.emailVerified) {
      setSubmitError('Please sign in with your verified Google account to submit payment details.');
      return;
    }

    const cleanUtr = normalizeUtr(utrInput);
    if (!isValidUtr(cleanUtr)) {
      setSubmitError(
        'Enter a valid UTR / transaction reference number (8 to 22 letters or digits, e.g. 435612345678).'
      );
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);

    try {
      const batch = writeBatch(db);
      const paymentId = `pay_${order.id}`;

      // 1. Immutable UTR uniqueness lock prevents duplicate submission across all orders
      batch.set(doc(db, 'upi_claims', cleanUtr), {
        utrNumber: cleanUtr,
        orderId: order.id,
        ownerId: user.uid,
        amountInr: order.totalInr,
        createdAt: serverTimestamp(),
      });

      // 2. Update canonical payment document to Verification Pending (never Paid/Verified!)
      const paymentUpdate: Record<string, unknown> = {
        gateway: order.paymentMethod === 'gpay' ? 'gpay' : 'upi',
        status: 'verification_pending',
        upiApp: selectedApp,
        utrNumber: cleanUtr,
        submittedAt: serverTimestamp(),
      };
      if (screenshotUrl && screenshotUrl.length <= 200000) {
        paymentUpdate.screenshotUrl = screenshotUrl;
      }
      if (customerNote.trim()) {
        paymentUpdate.customerNote = customerNote.trim().slice(0, 300);
      }
      batch.update(doc(db, 'payments', paymentId), paymentUpdate);

      // 3. Move order to Verification Pending (manual admin verification required before Confirmed)
      batch.update(doc(db, 'orders', order.id), {
        status: 'verification_pending',
        paymentStatus: 'verification_pending',
        upiUtr: cleanUtr,
        upiApp: selectedApp,
        updatedAt: serverTimestamp(),
      });

      // 4. Sync privacy-minimized tracking snapshot so Track Order lookup reflects Verification Pending
      if (order.trackingKey) {
        batch.update(doc(db, 'order_tracking', order.trackingKey), {
          status: 'verification_pending',
          paymentStatus: 'verification_pending',
          upiUtr: cleanUtr,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();

      setSubmittedUtr(cleanUtr);
      setLocalPaymentStatus('verification_pending');
      showToast('Payment reference submitted for manual verification.');
      onPaymentSubmitted?.({ upiUtr: cleanUtr, upiApp: selectedApp });
    } catch (error) {
      const errCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      const errMsg = error instanceof Error ? error.message : String(error);
      console.error('UPI payment proof submission failed:', {
        operationType: OperationType.WRITE,
        path: `payments/pay_${order.id}`,
        code: errCode,
        message: errMsg,
      });

      if (
        errCode === 'already-exists' ||
        errCode === 'permission-denied' ||
        errMsg.toLowerCase().includes('permission')
      ) {
        setSubmitError(
          'Unable to submit this UTR. It may already have been used for another order, or this order already has a pending verification. Please check your transaction reference or contact WhatsApp support.'
        );
      } else {
        setSubmitError(
          'Could not submit your payment details right now. Please check your connection and try again.'
        );
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  // Verified state (only possible after manual admin verification)
  if (localPaymentStatus === 'paid_verified') {
    return (
      <section className="bg-[#F2F8F5] border border-[#C6E0D3] p-5 sm:p-6 space-y-2">
        <div className="flex items-center gap-2 text-[#2D6A4F]">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <p className="text-sm font-medium">Payment Status: Paid (Manually Verified)</p>
        </div>
        <p className="text-xs text-[#3D5A4C] leading-relaxed">
          Your UPI transfer of <strong className="font-mono">{formatInr(order.totalInr)}</strong> has been verified by SWES COLLECTIONS.
          {order.paymentTransactionId ? (
            <>
              {' '}Reference: <strong className="font-mono">{order.paymentTransactionId}</strong>.
            </>
          ) : null}
        </p>
      </section>
    );
  }

  // Submitted / awaiting manual verification state (prevents duplicate submissions once UTR is sent)
  if (localPaymentStatus === 'verification_pending' && submittedUtr) {
    return (
      <section className="bg-[#FBF6EB] border border-[#E6D6B8] p-5 sm:p-6 space-y-3">
        <div className="flex items-center gap-2 text-[#8D6E2E]">
          <Clock className="w-5 h-5 shrink-0" />
          <p className="text-sm font-medium">Payment Status: Verification Pending</p>
        </div>
        <p className="text-xs text-[#5A4C30] leading-relaxed">
          We received your UPI transaction reference{' '}
          <strong className="font-mono text-[#2D2226]">{submittedUtr}</strong>. Your payment is{' '}
          <strong>not marked Paid yet</strong> — our team will manually check our bank/UPI statement and update your order to <strong>Confirmed</strong> after verification.
        </p>
        <p className="text-[11px] text-[#6B5E42]">
          To prevent duplicate submissions, proof submission is locked while verification is in progress.
        </p>
      </section>
    );
  }

  const supportWhatsAppUrl = buildWhatsAppLink(
    `Hello SWES COLLECTIONS! I need help completing direct UPI payment for Order ${order.orderCode} (${formatInr(order.totalInr)}).`
  );

  return (
    <section className="border border-[#E6D3D8] bg-[#FCF9F7] p-5 sm:p-7 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#E6D3D8]">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-[#8D3A51] font-medium">
            Direct UPI Payment
          </p>
          <h2 className="font-serif text-2xl sm:text-3xl font-medium text-[#2D2226] mt-0.5">
            Pay {formatInr(order.totalInr)}
          </h2>
        </div>
        <span
          className={`px-3 py-1 text-xs font-medium border ${
            localPaymentStatus === 'failed'
              ? 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51]'
              : 'bg-[#FBF6EB] border-[#E6D6B8] text-[#8D6E2E]'
          }`}
        >
          {PAYMENT_STATUS_LABELS[localPaymentStatus] || 'Payment Pending'}
        </span>
      </div>

      {localPaymentStatus === 'verification_pending' && !submittedUtr && (
        <div className="p-3.5 bg-[#FBF6EB] border border-[#E6D6B8] text-xs text-[#5A4C30] flex items-start gap-2.5">
          <Clock className="w-4 h-4 shrink-0 mt-0.5 text-[#8D6E2E]" />
          <p className="leading-relaxed">
            Status: <strong>Verification Pending</strong> — complete your GPay transfer below and submit your UTR number so our team can manually verify your payment.
          </p>
        </div>
      )}

      {localPaymentStatus === 'failed' && (
        <div className="p-3.5 bg-[#FFF1F2] border border-[#F5C6CE] text-xs text-[#8D3A51] flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Your previous payment proof could not be verified. Please double-check your UPI transfer and submit the correct UTR / transaction reference number below, or reach out on WhatsApp for assistance.
          </p>
        </div>
      )}

      {!upiConfigured ? (
        <div className="bg-[#F8E9EC] border border-[#E6D3D8] p-5 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-[#8D3A51] shrink-0 mt-0.5" />
          <div className="space-y-2 text-xs text-[#5A464C] leading-relaxed">
            <p className="font-medium text-sm text-[#2D2226]">
              UPI Payment ID Pending Configuration
            </p>
            <p>
              The store owner has not configured a direct UPI ID yet in the Admin Dashboard. Your order{' '}
              <strong className="font-mono text-[#2D2226]">{order.orderCode}</strong> is safely saved as{' '}
              <strong>Payment Pending</strong>. No payment has been taken.
            </p>
            <a
              href={supportWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[#8D3A51] font-medium underline"
            >
              Contact SWES COLLECTIONS on WhatsApp for payment instructions
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      ) : (
        <>
          {settings.upiInstructions && (
            <p className="text-xs text-[#5A464C] leading-relaxed">{settings.upiInstructions}</p>
          )}

          {/* UPI ID + QR Grid */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            <div className="md:col-span-7 space-y-5">
              {/* UPI App Picker */}
              <div>
                <p className="text-xs font-medium text-[#2D2226] mb-2">
                  Choose Your UPI App
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  {UPI_APP_OPTIONS.map((app) => {
                    const active = selectedApp === app.key;
                    return (
                      <button
                        key={app.key}
                        type="button"
                        onClick={() => setSelectedApp(app.key)}
                        className={`px-3 py-2.5 text-left border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#F8E9EC] border-[#A94B65] text-[#2D2226]'
                            : 'bg-white border-[#E6D3D8] text-[#5A464C] hover:border-[#C9A3AE]'
                        }`}
                      >
                        <p className="text-xs font-medium flex items-center gap-1.5">
                          <Smartphone className="w-3.5 h-3.5 text-[#A94B65]" />
                          {app.label}
                        </p>
                        <p className="text-[11px] text-[#6B555B] mt-0.5">{app.hint}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Payee UPI ID with Copy button */}
              <div className="bg-white border border-[#E6D3D8] p-4 space-y-2">
                <p className="text-[11px] uppercase tracking-[0.1em] text-[#6B555B]">
                  Payee: {settings.upiPayeeName || settings.brandName}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-sm font-medium text-[#2D2226] break-all">
                    {settings.upiId}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyUpiId}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F5EDE8] hover:bg-[#EBDCE1] text-xs font-medium text-[#2D2226] transition-colors cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#2D6A4F]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy UPI ID'}
                  </button>
                </div>
                <p className="text-[11px] text-[#6B555B]">
                  Exact amount: <strong className="font-mono text-[#2D2226]">{formatInr(order.totalInr)}</strong> · Note:{' '}
                  <span className="font-mono">Order {order.orderCode}</span>
                </p>
              </div>

              {/* Pay Now Intent CTA */}
              <div className="space-y-2">
                <a
                  href={activeIntentUrl}
                  className="w-full py-3 px-4 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] transition-colors inline-flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" />
                  Pay Now ({UPI_APP_OPTIONS.find((a) => a.key === selectedApp)?.shortLabel} —{' '}
                  {formatInr(order.totalInr)})
                </a>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B555B]">
                  <span>Opens your UPI app on mobile. On desktop, scan the QR code.</span>
                  {selectedApp !== 'other' && (
                    <a href={genericUpiUrl} className="underline text-[#8D3A51] hover:text-[#2D2226]">
                      Try generic UPI link
                    </a>
                  )}
                </div>
              </div>
            </div>

            {/* Dynamic Amount-Locked QR Code */}
            <div className="md:col-span-5 bg-white border border-[#E6D3D8] p-4 flex flex-col items-center text-center">
              <p className="text-xs font-medium text-[#2D2226] mb-2">
                Scan to Pay Exact Amount
              </p>
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`UPI QR code for order ${order.orderCode} amount ${formatInr(order.totalInr)}`}
                  className="w-48 h-48 border border-[#F0E3E7] bg-white p-1"
                />
              ) : qrError ? (
                <div className="w-48 h-48 border border-[#F0E3E7] bg-[#FCF9F7] flex items-center justify-center p-4 text-xs text-[#6B555B]">
                  QR code could not be generated in this browser. Please copy the UPI ID above to pay.
                </div>
              ) : (
                <div className="w-48 h-48 border border-[#F0E3E7] bg-[#FCF9F7] flex items-center justify-center text-xs text-[#6B555B]">
                  Generating QR...
                </div>
              )}
              <p className="text-[11px] font-mono text-[#2D2226] mt-2">
                {formatInr(order.totalInr)} · {order.orderCode}
              </p>
              <p className="text-[10px] text-[#6B555B] mt-1">
                Works with Google Pay, PhonePe, Paytm, BHIM &amp; any UPI app
              </p>
            </div>
          </div>

          {/* Step 2: Submit Payment Proof Form */}
          <form
            onSubmit={handleSubmitPaymentProof}
            noValidate
            className="bg-white border border-[#E6D3D8] p-5 space-y-4"
          >
            <div className="border-b border-[#F0E3E7] pb-3">
              <h3 className="font-serif text-xl font-medium text-[#2D2226]">
                Already Paid? Submit Payment Details
              </h3>
              <p className="text-xs text-[#6B555B] mt-0.5 leading-relaxed">
                Enter your UTR / Transaction Reference Number after completing payment. Our team manually verifies every transfer before confirming your order.
              </p>
            </div>

            {submitError && (
              <div
                role="alert"
                className="p-3 bg-[#FFF1F2] border border-[#F5C6CE] text-xs text-[#8D3A51] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  UTR / Transaction Reference No. *
                </label>
                <input
                  type="text"
                  required
                  maxLength={22}
                  value={utrInput}
                  onChange={(e) => setUtrInput(normalizeUtr(e.target.value))}
                  placeholder="e.g. 435612345678"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono uppercase focus:outline-none focus:border-[#A94B65]"
                />
                <p className="text-[11px] text-[#6B555B] mt-1">
                  Find this 12-digit UPI Ref No. / UTR in your payment app receipt.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  Payment Screenshot (Optional)
                </label>
                {screenshotUrl ? (
                  <div className="flex items-center justify-between gap-3 p-2 border border-[#E6D3D8] bg-[#FCF9F7]">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={screenshotUrl}
                        alt="Uploaded payment proof preview"
                        className="w-10 h-10 object-cover border border-[#E6D3D8] shrink-0"
                      />
                      <span className="text-xs text-[#2D2226] truncate">
                        {screenshotName || 'Screenshot attached'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setScreenshotUrl(null);
                        setScreenshotName('');
                      }}
                      aria-label="Remove payment screenshot"
                      className="p-1 text-[#6B555B] hover:text-[#8D3A51] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <label className="w-full px-3 py-2.5 border border-dashed border-[#C9A3AE] bg-[#FCF9F7] hover:bg-[#F8E9EC] text-xs text-[#5A464C] inline-flex items-center justify-center gap-2 cursor-pointer transition-colors">
                    {uploadingImage ? (
                      <>
                        <ImageIcon className="w-4 h-4 animate-pulse" />
                        Optimizing screenshot...
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4 text-[#A94B65]" />
                        Upload Screenshot (JPG/PNG)
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleScreenshotChange}
                      disabled={uploadingImage}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                Note for Verification (Optional)
              </label>
              <input
                type="text"
                maxLength={300}
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="e.g. Paid from mother's Google Pay account"
                className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || uploadingImage}
              className="w-full sm:w-auto px-7 py-3 bg-[#2D2226] text-white text-xs font-medium hover:bg-[#A94B65] transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Submitting...' : 'Submit Payment Details for Verification'}
            </button>
            <p className="text-[11px] text-[#6B555B]">
              Submitting a UTR or screenshot changes status to <strong>Verification Pending</strong> only. Orders are never marked Paid automatically.
            </p>
          </form>
        </>
      )}
    </section>
  );
}
