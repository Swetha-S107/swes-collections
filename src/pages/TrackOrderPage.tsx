import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Package,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { useStore } from '../context/StoreContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatInr } from '../lib/pincode';
import {
  getTimelineStepIndex,
  sanitizeExternalUrl,
  TRACKING_TIMELINE_STEPS,
} from '../lib/tracking';
import { UpiPaymentPanel } from '../components/UpiPaymentPanel';
import {
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  type OrderRecord,
  type OrderTrackingRecord,
  type PaymentMethod,
  type PaymentStatus,
} from '../types';

function TrackingTimeline({ status }: { status: OrderRecord['status'] }) {
  if (status === 'cancelled') {
    return (
      <div className="p-4 bg-[#FFF1F2] border border-[#F5C6CE] text-[#8D3A51] flex items-center gap-2.5 text-sm">
        <XCircle className="w-5 h-5 shrink-0" />
        <span>This order has been cancelled.</span>
      </div>
    );
  }

  const activeIdx = getTimelineStepIndex(status);

  return (
    <div className="py-2">
      {/* Desktop horizontal rail */}
      <ol className="hidden md:grid grid-cols-7 gap-2 relative">
        {TRACKING_TIMELINE_STEPS.map((step, idx) => {
          const done = idx <= activeIdx;
          const current = idx === activeIdx;
          return (
            <li key={step.key} className="flex flex-col items-center text-center relative">
              {idx < TRACKING_TIMELINE_STEPS.length - 1 && (
                <div
                  className={`absolute top-3.5 left-1/2 w-full h-[2px] ${
                    idx < activeIdx ? 'bg-[#A94B65]' : 'bg-[#E6D3D8]'
                  }`}
                />
              )}
              <div
                className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center border text-xs font-medium ${
                  current
                    ? 'bg-[#A94B65] border-[#A94B65] text-white ring-4 ring-[#F8E9EC]'
                    : done
                      ? 'bg-[#2D6A4F] border-[#2D6A4F] text-white'
                      : 'bg-white border-[#E6D3D8] text-[#9A848A]'
                }`}
              >
                {done && !current ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <span>{idx + 1}</span>
                )}
              </div>
              <p
                className={`mt-2 text-[11px] font-medium leading-tight ${
                  done ? 'text-[#2D2226]' : 'text-[#9A848A]'
                }`}
              >
                {step.label}
              </p>
              <p className="mt-0.5 text-[10px] text-[#6B555B] leading-tight">
                {step.description}
              </p>
            </li>
          );
        })}
      </ol>

      {/* Mobile vertical timeline */}
      <ol className="md:hidden space-y-3 pl-2">
        {TRACKING_TIMELINE_STEPS.map((step, idx) => {
          const done = idx <= activeIdx;
          const current = idx === activeIdx;
          return (
            <li key={step.key} className="flex items-start gap-3 relative">
              {idx < TRACKING_TIMELINE_STEPS.length - 1 && (
                <div
                  className={`absolute left-[13px] top-7 bottom-[-12px] w-[2px] ${
                    idx < activeIdx ? 'bg-[#A94B65]' : 'bg-[#E6D3D8]'
                  }`}
                />
              )}
              <div
                className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center border text-xs font-medium shrink-0 ${
                  current
                    ? 'bg-[#A94B65] border-[#A94B65] text-white ring-4 ring-[#F8E9EC]'
                    : done
                      ? 'bg-[#2D6A4F] border-[#2D6A4F] text-white'
                      : 'bg-white border-[#E6D3D8] text-[#9A848A]'
                }`}
              >
                {done && !current ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <span>{idx + 1}</span>
                )}
              </div>
              <div className="pt-0.5">
                <p
                  className={`text-xs font-medium ${
                    done ? 'text-[#2D2226]' : 'text-[#9A848A]'
                  }`}
                >
                  {step.label}
                </p>
                <p className="text-[11px] text-[#6B555B]">{step.description}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

interface TrackOrderPageProps {
  initialOrderCode?: string;
}

export function TrackOrderPage({ initialOrderCode }: TrackOrderPageProps) {
  const { user, signInGoogle, navigate } = useStore();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [openPaymentOrderId, setOpenPaymentOrderId] = useState<string | null>(null);

  // Secure Order ID-only lookup via rate-limited backend endpoint
  const [trackOrderId, setTrackOrderId] = useState(initialOrderCode || '');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [trackedResult, setTrackedResult] = useState<OrderTrackingRecord | null>(null);

  const runOrderLookup = async (rawCode: string) => {
    setLookupError(null);
    setTrackedResult(null);

    const code = rawCode.trim().toUpperCase();
    if (!/^SWES-[A-Z0-9-]{4,32}$/.test(code)) {
      setLookupError('Please enter a valid Order ID (starting with SWES-).');
      return;
    }

    setLookupLoading(true);
    try {
      const resp = await fetch('/api/orders/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: code }),
      });
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        order?: {
          orderCode: string;
          orderDateText: string;
          status: OrderRecord['status'];
          paymentMethod: PaymentMethod;
          paymentStatus: PaymentStatus;
          totalInr: number;
          itemCount: number;
          itemsSummary: string;
          city: string;
          district: string;
          pincode: string;
          expectedDeliveryDate?: string;
          courierName?: string;
          courierTrackingId?: string;
          courierTrackingUrl?: string;
        };
      } | null;

      if (!resp.ok || !json?.ok || !json.order) {
        setLookupError(
          json?.message ||
            'No order found for that Order ID. Please double-check and try again.'
        );
        return;
      }

      const d = json.order;
      setTrackedResult({
        orderCode: String(d.orderCode || code),
        orderId: '',
        ownerId: '',
        orderDateText: String(d.orderDateText || ''),
        status: (d.status || 'pending_payment') as OrderRecord['status'],
        paymentMethod: (d.paymentMethod || 'cod') as PaymentMethod,
        paymentStatus: (d.paymentStatus || 'unpaid') as PaymentStatus,
        totalInr: Number(d.totalInr || 0),
        itemCount: Number(d.itemCount || 0),
        itemsSummary: String(d.itemsSummary || ''),
        city: String(d.city || ''),
        district: String(d.district || ''),
        pincode: String(d.pincode || ''),
        expectedDeliveryDate:
          typeof d.expectedDeliveryDate === 'string' ? d.expectedDeliveryDate : '',
        courierName: typeof d.courierName === 'string' ? d.courierName : '',
        courierTrackingId:
          typeof d.courierTrackingId === 'string' ? d.courierTrackingId : '',
        courierTrackingUrl:
          typeof d.courierTrackingUrl === 'string' ? d.courierTrackingUrl : '',
      });
    } catch {
      setLookupError('Could not look up your order right now. Please try again shortly.');
    } finally {
      setLookupLoading(false);
    }
  };

  useEffect(() => {
    if (initialOrderCode && /^SWES-[A-Z0-9-]{4,32}$/i.test(initialOrderCode.trim())) {
      const normalized = initialOrderCode.trim().toUpperCase();
      setTrackOrderId(normalized);
      void runOrderLookup(normalized);
    }
  }, [initialOrderCode]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const loadMyOrders = async () => {
      setLoading(true);
      try {
        const q = query(
          collection(db, 'orders'),
          where('ownerId', '==', user.uid),
          limit(30)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const rows: OrderRecord[] = snap.docs.map((d) => {
          const data = d.data();
          const createdDate =
            data.createdAt && typeof data.createdAt.toDate === 'function'
              ? data.createdAt.toDate().toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })
              : undefined;
          return {
            id: d.id,
            orderCode: String(data.orderCode || d.id.toUpperCase()),
            trackingKey: typeof data.trackingKey === 'string' ? data.trackingKey : undefined,
            ownerId: String(data.ownerId || ''),
            customerName: String(data.customerName || ''),
            mobile: String(data.mobile || ''),
            email: String(data.email || ''),
            houseAddress: String(data.houseAddress || ''),
            street: String(data.street || ''),
            addressLine: typeof data.addressLine === 'string' ? data.addressLine : '',
            landmark: typeof data.landmark === 'string' ? data.landmark : '',
            city: String(data.city || ''),
            district: String(data.district || ''),
            state: 'Tamil Nadu',
            pincode: String(data.pincode || ''),
            serviceabilityNote:
              typeof data.serviceabilityNote === 'string' ? data.serviceabilityNote : '',
            subtotalInr: Number(data.subtotalInr || 0),
            discountInr: Number(data.discountInr || 0),
            deliveryChargeInr: Number(data.deliveryChargeInr || 0),
            totalInr: Number(data.totalInr || 0),
            itemCount: Number(data.itemCount || 0),
            status: (data.status || 'pending_payment') as OrderRecord['status'],
            paymentMethod: (data.paymentMethod === 'cod' ||
            data.paymentMethod === 'gpay' ||
            data.paymentMethod === 'upi'
              ? data.paymentMethod
              : undefined) as PaymentMethod | undefined,
            paymentStatus: (data.paymentStatus || 'unpaid') as PaymentStatus,
            paymentTransactionId:
              typeof data.paymentTransactionId === 'string' ? data.paymentTransactionId : '',
            upiUtr: typeof data.upiUtr === 'string' ? data.upiUtr : '',
            upiApp: typeof data.upiApp === 'string' ? data.upiApp : '',
            expectedDeliveryDate:
              typeof data.expectedDeliveryDate === 'string' ? data.expectedDeliveryDate : '',
            courierName: typeof data.courierName === 'string' ? data.courierName : '',
            courierTrackingId:
              typeof data.courierTrackingId === 'string' ? data.courierTrackingId : '',
            courierTrackingUrl:
              typeof data.courierTrackingUrl === 'string' ? data.courierTrackingUrl : '',
            notes: typeof data.notes === 'string' ? data.notes : '',
            createdAtText: createdDate,
          };
        });
        setOrders(rows);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'orders');
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadMyOrders();
    return () => {
      active = false;
    };
  }, [user]);

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runOrderLookup(trackOrderId);
  };

  const statusLabel = (s: OrderRecord['status']) =>
    ORDER_STATUS_LABELS[s] || 'Order Placed';

  const paymentBadgeClass = (p: PaymentStatus) => {
    if (p === 'paid_verified') return 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]';
    if (p === 'verification_pending') return 'bg-[#FBF6EB] border-[#E6D6B8] text-[#8D6E2E]';
    if (p === 'failed') return 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51]';
    return 'bg-[#F8E9EC] border-[#E6D3D8] text-[#8D3A51]';
  };

  return (
    <main className="bg-[#FCF9F7] min-h-screen py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-10">
        <div>
          <h1 className="font-serif text-4xl font-medium text-[#2D2226] mb-2">
            Track Your Order
          </h1>
          <p className="text-sm text-[#6B555B]">
            Enter your unique Order ID below to check your live delivery status. For your privacy, full street addresses, email, and mobile numbers are never shown publicly.
          </p>
        </div>

        {/* Order ID-Only Lookup Form */}
        <section className="bg-white border border-[#E6D3D8] p-6 sm:p-8 space-y-5">
          <h2 className="font-serif text-2xl font-medium text-[#2D2226]">
            Enter Your Order ID
          </h2>
          <form onSubmit={handleLookupSubmit} noValidate className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-9">
              <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                Enter Your Order ID *
              </label>
              <input
                type="text"
                required
                value={trackOrderId}
                onChange={(e) => setTrackOrderId(e.target.value.toUpperCase())}
                placeholder="e.g. SWES-2026-ABC123-XYZ789"
                className="w-full px-3 py-2.5 bg-[#FCF9F7] border border-[#E6D3D8] text-sm font-mono uppercase focus:outline-none focus:border-[#A94B65]"
              />
            </div>
            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={lookupLoading}
                className="w-full py-2.5 px-5 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Search className="w-4 h-4" />
                {lookupLoading ? 'Checking...' : 'Track Order'}
              </button>
            </div>
          </form>

          {lookupError && (
            <div
              role="alert"
              className="p-3 bg-[#FFF1F2] border border-[#F5C6CE] text-xs text-[#8D3A51] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{lookupError}</span>
            </div>
          )}

          {trackedResult && (
            <div className="pt-5 border-t border-[#E6D3D8] space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <p className="font-mono text-base font-medium text-[#2D2226]">
                    {trackedResult.orderCode}
                  </p>
                  <p className="text-xs text-[#6B555B]">
                    Order Date: <span className="text-[#2D2226]">{trackedResult.orderDateText}</span> · Destination:{' '}
                    <span className="text-[#2D2226]">
                      {trackedResult.city}, {trackedResult.district} ({trackedResult.pincode})
                    </span>
                  </p>
                  <p className="text-xs text-[#5A464C]">
                    Items ({trackedResult.itemCount}): {trackedResult.itemsSummary}
                  </p>
                </div>
                <div className="text-right space-y-1.5">
                  <p className="text-xs font-medium text-[#2D2226]">
                    Status: <span className="text-[#8D3A51]">{statusLabel(trackedResult.status)}</span>
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <span className="text-[11px] text-[#6B555B]">
                      {PAYMENT_METHOD_LABELS[trackedResult.paymentMethod] || 'Payment'}
                    </span>
                    <span
                      className={`inline-block px-2.5 py-0.5 text-[11px] font-medium border ${paymentBadgeClass(
                        trackedResult.paymentStatus
                      )}`}
                    >
                      {PAYMENT_STATUS_LABELS[trackedResult.paymentStatus] || 'Pending'}
                    </span>
                  </div>
                  <p className="font-mono text-sm font-medium text-[#2D2226]">
                    Total: {formatInr(trackedResult.totalInr)}
                  </p>
                </div>
              </div>

              <TrackingTimeline status={trackedResult.status} />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#FCF9F7] border border-[#E6D3D8] p-4 text-xs">
                <div className="flex items-start gap-2.5">
                  <Calendar className="w-4 h-4 text-[#A94B65] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-[#6B555B]">Expected Delivery</p>
                    {trackedResult.expectedDeliveryDate ? (
                      <p className="font-medium text-[#2D2226]">
                        {trackedResult.expectedDeliveryDate}{' '}
                        <span className="font-normal text-[#6B555B]">(estimated)</span>
                      </p>
                    ) : (
                      <p className="font-medium text-[#2D2226]">
                        3–4 days{' '}
                        <span className="font-normal text-[#6B555B]">
                          (estimated, not a guaranteed date)
                        </span>
                      </p>
                    )}
                  </div>
                </div>
                {(trackedResult.courierName || trackedResult.courierTrackingId) && (
                  <div className="flex items-start gap-2.5">
                    <Truck className="w-4 h-4 text-[#A94B65] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[#6B555B]">
                        Courier {trackedResult.courierName ? `(${trackedResult.courierName})` : 'Tracking'}
                      </p>
                      {trackedResult.courierTrackingId && (
                        <p className="font-mono font-medium text-[#2D2226]">
                          {trackedResult.courierTrackingId}
                        </p>
                      )}
                      {sanitizeExternalUrl(trackedResult.courierTrackingUrl) && (
                        <a
                          href={sanitizeExternalUrl(trackedResult.courierTrackingUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#8D3A51] font-medium underline mt-1"
                        >
                          Track on Courier Website
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Signed-In Customer Orders History */}
        <section className="space-y-4">
          <h2 className="font-serif text-2xl font-medium text-[#2D2226]">
            Your Account Orders
          </h2>

          {!user ? (
            <div className="bg-white border border-[#E6D3D8] p-8 text-center">
              <Package className="w-9 h-9 text-[#D9BFC6] stroke-[1.2] mx-auto mb-3" />
              <p className="text-sm text-[#6B555B] mb-5 max-w-md mx-auto">
                Sign in with the account used at checkout to view all your orders and submit or resubmit GPay UTR details.
              </p>
              <button
                type="button"
                onClick={signInGoogle}
                className="px-6 py-2.5 bg-[#2D2226] text-white text-xs font-medium hover:bg-[#A94B65] cursor-pointer"
              >
                Sign In
              </button>
            </div>
          ) : loading ? (
            <div className="bg-white border border-[#E6D3D8] p-8 text-center text-sm text-[#6B555B]">
              Loading your orders...
            </div>
          ) : orders.length === 0 ? (
            <div className="bg-white border border-[#E6D3D8] p-8 text-center">
              <p className="text-sm text-[#6B555B] mb-5">
                No orders linked to {user.email} yet.
              </p>
              <button
                type="button"
                onClick={() => navigate({ page: 'collection', slug: 'all' })}
                className="px-6 py-2.5 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] cursor-pointer"
              >
                Browse Collections
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((order) => {
                const fullAddress = [
                  order.houseAddress,
                  order.street,
                  order.addressLine,
                  order.landmark ? `Landmark: ${order.landmark}` : '',
                ]
                  .filter(Boolean)
                  .join(', ');
                const isCod = order.paymentMethod === 'cod';
                const methodLabel =
                  PAYMENT_METHOD_LABELS[(order.paymentMethod || 'upi') as PaymentMethod] || 'UPI';
                const canPayOrResubmit =
                  !isCod &&
                  order.status !== 'cancelled' &&
                  order.paymentStatus !== 'paid_verified' &&
                  !(order.paymentStatus === 'verification_pending' && Boolean(order.upiUtr));
                const isPaymentOpen = openPaymentOrderId === order.id;
                const safeCourierUrl = sanitizeExternalUrl(order.courierTrackingUrl);

                return (
                  <article key={order.id} className="bg-white border border-[#E6D3D8] p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#F0E3E7]">
                      <div>
                        <p className="font-mono text-sm font-medium text-[#2D2226]">
                          {order.orderCode}
                          {order.createdAtText ? (
                            <span className="font-sans text-xs text-[#6B555B] ml-2">
                              · {order.createdAtText}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-[#6B555B] mt-1">{fullAddress}</p>
                        <p className="text-xs text-[#6B555B] mt-0.5">
                          {order.city}, {order.district}, Tamil Nadu · {order.pincode}
                        </p>
                      </div>
                      <div className="text-right space-y-1.5">
                        <p className="text-xs font-medium text-[#2D2226]">
                          Order: <span className="text-[#8D3A51]">{statusLabel(order.status)}</span>
                        </p>
                        <span
                          className={`inline-block px-2.5 py-0.5 text-[11px] font-medium border ${paymentBadgeClass(
                            order.paymentStatus
                          )}`}
                        >
                          {PAYMENT_STATUS_LABELS[order.paymentStatus] || 'Pending'}
                        </span>
                        {(order.paymentTransactionId || order.upiUtr) && (
                          <p className="text-[11px] font-mono text-[#6B555B]">
                            UTR: {order.paymentTransactionId || order.upiUtr}
                          </p>
                        )}
                      </div>
                    </div>

                    <TrackingTimeline status={order.status} />

                    <div className="flex flex-wrap gap-6 bg-[#FCF9F7] border border-[#E6D3D8] p-3.5 text-xs">
                      <p className="text-[#5A464C]">
                        Expected Delivery:{' '}
                        {order.expectedDeliveryDate ? (
                          <strong className="text-[#2D2226]">
                            {order.expectedDeliveryDate}{' '}
                            <span className="font-normal text-[#6B555B]">(estimated)</span>
                          </strong>
                        ) : (
                          <strong className="text-[#2D2226]">
                            3–4 days{' '}
                            <span className="font-normal text-[#6B555B]">
                              (estimated, not a guaranteed date)
                            </span>
                          </strong>
                        )}
                      </p>
                      {order.courierTrackingId && (
                        <p className="text-[#5A464C]">
                          Courier{order.courierName ? ` (${order.courierName})` : ''}:{' '}
                          <strong className="font-mono text-[#2D2226]">
                            {order.courierTrackingId}
                          </strong>
                          {safeCourierUrl && (
                            <a
                              href={safeCourierUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="ml-2 text-[#8D3A51] underline inline-flex items-center gap-1"
                            >
                              Track <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
                      <span className="text-[#6B555B]">
                        {order.itemCount} item(s) · {order.customerName} · {methodLabel}
                      </span>
                      <div className="flex items-center gap-4">
                        {canPayOrResubmit && (
                          <button
                            type="button"
                            onClick={() =>
                              setOpenPaymentOrderId(isPaymentOpen ? null : order.id)
                            }
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] cursor-pointer"
                          >
                            {order.paymentStatus === 'failed'
                              ? 'Resubmit GPay UTR'
                              : 'Pay via UPI / Submit UTR'}
                            {isPaymentOpen ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        <span className="font-mono tabular-nums font-medium text-[#2D2226]">
                          {formatInr(order.totalInr)}
                        </span>
                      </div>
                    </div>

                    {isPaymentOpen && canPayOrResubmit && (
                      <div className="pt-2">
                        <UpiPaymentPanel
                          order={order}
                          onPaymentSubmitted={({ upiUtr, upiApp }) => {
                            setOrders((prev) =>
                              prev.map((row) =>
                                row.id === order.id
                                  ? {
                                      ...row,
                                      status: 'verification_pending',
                                      paymentStatus: 'verification_pending',
                                      upiUtr,
                                      upiApp,
                                    }
                                  : row
                              )
                            );
                          }}
                        />
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
