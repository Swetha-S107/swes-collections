import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Star,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { BRAND_IMAGES, DEMO_PRODUCTS } from '../data/catalog';
import { useStore } from '../context/StoreContext';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { buildFullAddress } from '../lib/addresses';
import {
  compressProductPhoto,
  isProductInStock,
  MAX_PRODUCT_PHOTOS,
  sanitizeProductImageUrl,
} from '../lib/inventory';
import { formatInr } from '../lib/pincode';
import {
  computeOrderIdTrackingKey,
  computeTrackingKey,
  sanitizeExternalUrl,
} from '../lib/tracking';
import { isValidUpiId, UPI_APP_OPTIONS } from '../lib/upi';
import {
  ENQUIRY_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  type CollectionDef,
  type EnquiryRecord,
  type EnquiryStatus,
  type OrderItemRecord,
  type OrderRecord,
  type OrderStatus,
  type PaymentMethod,
  type PaymentRecord,
  type PincodeServiceabilityMode,
  type Product,
  type StoreSettings,
} from '../types';
import { SmartImage } from '../components/SmartImage';
import { GoogleSheetsManager } from '../components/GoogleSheetsManager';

type AdminTab =
  | 'analytics'
  | 'products'
  | 'categories'
  | 'orders'
  | 'messages'
  | 'settings'
  | 'payments'
  | 'notifications';

interface CategoryFormState {
  slug: string;
  name: string;
  description: string;
  sortOrder: string;
  isEdit: boolean;
}

interface TrackingDraftState {
  expectedDeliveryDate: string;
  courierName: string;
  courierTrackingId: string;
  courierTrackingUrl: string;
}

interface ProductPhotoDraft {
  id: string;
  url: string;
  isExisting?: boolean;
}

interface ProductFormState {
  id: string;
  sku: string;
  name: string;
  description: string;
  category: string;
  priceInr: string;
  discountPriceInr: string;
  stock: string;
  previousStock: number;
  manualOutOfStock: boolean;
  imageUrl: string;
  imagePosition: string;
  photos: ProductPhotoDraft[];
  isDemo: boolean;
  isBestSeller: boolean;
  isNewArrival: boolean;
  isActive: boolean;
}

function createEmptyProductForm(): ProductFormState {
  return {
    id: '',
    sku: 'SWES-NEW-001',
    name: '',
    description: '',
    category: 'hair-accessories',
    priceInr: '',
    discountPriceInr: '',
    stock: '10',
    previousStock: 10,
    manualOutOfStock: false,
    imageUrl: BRAND_IMAGES.hairAccessories,
    imagePosition: 'center center',
    photos: [],
    isDemo: false,
    isBestSeller: false,
    isNewArrival: true,
    isActive: true,
  };
}

function makePhotoDraftId(prefix = 'img'): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function AdminDashboard() {
  const {
    navigate,
    user,
    authReady,
    authChecking,
    authError,
    clearAuthError,
    isAdmin,
    signInGoogle,
    signOutUser,
    products,
    hasFirestoreProducts,
    refreshProducts,
    categories,
    refreshCategories,
    settings,
    refreshSettings,
    integrationsStatus,
    refreshIntegrationsStatus,
    showToast,
  } = useStore();

  const [tab, setTab] = useState<AdminTab>('analytics');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [enquiries, setEnquiries] = useState<EnquiryRecord[]>([]);
  const [enquiriesLoading, setEnquiriesLoading] = useState(false);
  const [enquiriesError, setEnquiriesError] = useState<string | null>(null);
  const [updatingEnquiryId, setUpdatingEnquiryId] = useState<string | null>(null);
  const [retryingEnquiryId, setRetryingEnquiryId] = useState<string | null>(null);
  const [selectedEnquiry, setSelectedEnquiry] = useState<EnquiryRecord | null>(null);
  const [enquiryFilter, setEnquiryFilter] = useState<'all' | EnquiryStatus>('all');
  const [enquirySearch, setEnquirySearch] = useState('');
  const [sheetsSyncInfo, setSheetsSyncInfo] = useState<{
    status: 'idle' | 'syncing' | 'synced' | 'unsupported' | 'failed' | 'not_configured';
    message?: string;
  }>({ status: 'idle' });
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [orderItemsMap, setOrderItemsMap] = useState<Record<string, OrderItemRecord[]>>({});
  const [orderPaymentsMap, setOrderPaymentsMap] = useState<Record<string, PaymentRecord | null>>({});
  const [itemsLoadingId, setItemsLoadingId] = useState<string | null>(null);
  const [adminNotesMap, setAdminNotesMap] = useState<Record<string, string>>({});
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, TrackingDraftState>>({});
  const [confirmVerifyOrderId, setConfirmVerifyOrderId] = useState<string | null>(null);
  const [retryingEmailOrderId, setRetryingEmailOrderId] = useState<string | null>(null);
  const [clearOrdersOpen, setClearOrdersOpen] = useState(false);
  const [selectedClearOrderIds, setSelectedClearOrderIds] = useState<string[]>([]);
  const [clearOrdersConfirmText, setClearOrdersConfirmText] = useState('');
  const [clearingOrders, setClearingOrders] = useState(false);
  const [clearOrdersError, setClearOrdersError] = useState<string | null>(null);
  const [domainCheckLoading, setDomainCheckLoading] = useState(false);
  const [domainCheckResult, setDomainCheckResult] = useState<{
    configured?: boolean;
    usingTestSender?: boolean;
    customFromDomain?: string | null;
    domainsChecked?: boolean;
    domains?: Array<{ name: string; status: string; region: string }>;
    message?: string;
  } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [editingForm, setEditingForm] = useState<ProductFormState | null>(null);
  const [loadingEditPhotos, setLoadingEditPhotos] = useState(false);
  const [photoProcessing, setPhotoProcessing] = useState(false);
  const [newPhotoUrlInput, setNewPhotoUrlInput] = useState('');
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});
  const [categoryForm, setCategoryForm] = useState<CategoryFormState | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>(settings);

  useEffect(() => {
    setSettingsDraft(settings);
  }, [settings]);

  // Sync browser URL cleanly: unauthorized visitors see /admin/login, verified admin sees /admin
  useEffect(() => {
    if (!authReady || authChecking) return;
    const target = user && isAdmin ? '/admin' : '/admin/login';
    try {
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (current !== target) {
        window.history.replaceState(null, '', target);
      }
    } catch {
      // Ignore history API restrictions inside sandboxed frames
    }
  }, [authReady, authChecking, user, isAdmin]);

  const loadOrders = useCallback(async () => {
    if (!isAdmin) return;
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const snap = await getDocs(query(collection(db, 'orders'), limit(200)));
      const rows: OrderRecord[] = snap.docs.map((d) => {
        const data = d.data();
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
          status: (data.status || 'pending_payment') as OrderStatus,
          paymentMethod: (data.paymentMethod === 'cod' || data.paymentMethod === 'gpay' || data.paymentMethod === 'upi'
            ? data.paymentMethod
            : undefined) as PaymentMethod | undefined,
          paymentStatus: (data.paymentStatus || 'unpaid') as OrderRecord['paymentStatus'],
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
          emailNotificationStatus:
            data.emailNotificationStatus === 'sent' ||
            data.emailNotificationStatus === 'failed' ||
            data.emailNotificationStatus === 'not_configured' ||
            data.emailNotificationStatus === 'skipped_no_opt_in'
              ? data.emailNotificationStatus
              : undefined,
          emailNotificationNote:
            typeof data.emailNotificationNote === 'string' ? data.emailNotificationNote : '',
          stockAdjusted: Boolean(data.stockAdjusted),
          notes: typeof data.notes === 'string' ? data.notes : '',
          createdAtText:
            data.createdAt && typeof data.createdAt.toDate === 'function'
              ? data.createdAt.toDate().toLocaleString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : undefined,
        };
      });
      setOrders(rows);
      setTrackingDrafts((prev) => {
        const next = { ...prev };
        rows.forEach((o) => {
          if (!(o.id in next)) {
            next[o.id] = {
              expectedDeliveryDate: o.expectedDeliveryDate || '',
              courierName: o.courierName || '',
              courierTrackingId: o.courierTrackingId || '',
              courierTrackingUrl: o.courierTrackingUrl || '',
            };
          }
        });
        return next;
      });
    } catch (error) {
      console.error('Failed to load orders:', error);
      setOrdersError('Could not load customer orders right now. Please check your connection and try again.');
    } finally {
      setOrdersLoading(false);
    }
  }, [isAdmin]);

  const loadEnquiries = useCallback(async () => {
    if (!isAdmin) return;
    setEnquiriesLoading(true);
    setEnquiriesError(null);
    try {
      let snap;
      try {
        snap = await getDocs(
          query(collection(db, 'enquiries'), orderBy('createdAt', 'desc'), limit(100))
        );
      } catch {
        snap = await getDocs(query(collection(db, 'enquiries'), limit(100)));
      }

      const firestoreRows: (EnquiryRecord & { sortMs: number })[] = snap.docs.map((d) => {
        const data = d.data();
        const createdDate =
          data.createdAt && typeof data.createdAt.toDate === 'function'
            ? (data.createdAt.toDate() as Date)
            : null;
        const rawStatus = data.status;
        const status: EnquiryStatus =
          rawStatus === 'read' || rawStatus === 'replied' ? rawStatus : 'new';
        const rawSheets = data.sheetsStatus;
        const sheetsStatus: EnquiryRecord['sheetsStatus'] =
          rawSheets === 'saved' || rawSheets === 'failed' || rawSheets === 'not_configured'
            ? rawSheets
            : undefined;
        const rawWa = data.whatsappStatus;
        const whatsappStatus: EnquiryRecord['whatsappStatus'] =
          rawWa === 'sent' || rawWa === 'failed' || rawWa === 'not_configured'
            ? rawWa
            : undefined;
        return {
          id: d.id,
          ownerId: String(data.ownerId || ''),
          name: String(data.name || ''),
          phone: typeof data.phone === 'string' ? data.phone : '',
          email: String(data.email || ''),
          message: String(data.message || ''),
          status,
          sheetsStatus,
          whatsappStatus,
          whatsappNote: typeof data.whatsappNote === 'string' ? data.whatsappNote : '',
          source: 'inbox',
          createdAtText: createdDate
            ? createdDate.toLocaleString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : undefined,
          updatedAtText:
            data.updatedAt && typeof data.updatedAt.toDate === 'function'
              ? data.updatedAt.toDate().toLocaleString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : undefined,
          sortMs: createdDate ? createdDate.getTime() : 0,
        };
      });

      const mergedMap = new Map<string, EnquiryRecord & { sortMs: number }>();
      for (const row of firestoreRows) {
        mergedMap.set(row.id, row);
      }

      // Also reconcile rows from Google Sheets "Contact Messages" via protected server relay
      const currentUser = auth.currentUser;
      if (currentUser) {
        setSheetsSyncInfo({ status: 'syncing' });
        try {
          const idToken = await currentUser.getIdToken();
          const resp = await fetch('/api/admin/contact-messages/sync', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${idToken}`,
              'Content-Type': 'application/json',
            },
          });
          const data = (await resp.json().catch(() => null)) as {
            sheetsFetchStatus?: 'synced' | 'unsupported' | 'failed' | 'not_configured';
            message?: string;
            messages?: Array<{
              id: string;
              name: string;
              email: string;
              phone: string;
              message: string;
              status: EnquiryStatus;
              createdAtText?: string;
              timestamp?: string;
            }>;
          } | null;
          if (data?.sheetsFetchStatus === 'synced' && Array.isArray(data.messages)) {
            for (const sRow of data.messages) {
              const existing = mergedMap.get(sRow.id);
              if (existing) {
                mergedMap.set(sRow.id, {
                  ...existing,
                  sheetsStatus: 'saved',
                  source: 'both',
                });
              } else {
                const parsedMs = sRow.timestamp ? Date.parse(sRow.timestamp) : NaN;
                mergedMap.set(sRow.id, {
                  id: sRow.id,
                  ownerId: '',
                  name: sRow.name,
                  email: sRow.email,
                  phone: sRow.phone,
                  message: sRow.message,
                  status: sRow.status,
                  sheetsStatus: 'saved',
                  source: 'sheets',
                  createdAtText: sRow.createdAtText,
                  sortMs: Number.isFinite(parsedMs) ? parsedMs : 0,
                });
              }
            }
          }
          setSheetsSyncInfo({
            status: data?.sheetsFetchStatus || 'failed',
            message: data?.message,
          });
        } catch {
          setSheetsSyncInfo({
            status: 'failed',
            message: 'Could not check Google Sheets sync right now.',
          });
        }
      }

      const finalRows = Array.from(mergedMap.values()).sort((a, b) => b.sortMs - a.sortMs);
      setEnquiries(finalRows.map(({ sortMs: _sortMs, ...rest }) => rest));
    } catch (error) {
      console.error('Failed to load enquiries:', error);
      setEnquiriesError(
        'Could not load customer contact messages right now. Please check your connection and try again.'
      );
    } finally {
      setEnquiriesLoading(false);
    }
  }, [isAdmin]);

  const handleUpdateEnquiryStatus = async (enquiry: EnquiryRecord, status: EnquiryStatus) => {
    if (!isAdmin || updatingEnquiryId) return;
    setUpdatingEnquiryId(enquiry.id);
    try {
      if (enquiry.source !== 'sheets') {
        await updateDoc(doc(db, 'enquiries', enquiry.id), {
          status,
          updatedAt: serverTimestamp(),
        });
      }

      // Mirror status to Google Sheets "Contact Messages" tab (best effort, never blocks UI)
      const currentUser = auth.currentUser;
      if (currentUser) {
        try {
          const idToken = await currentUser.getIdToken();
          await fetch('/api/admin/contact-messages/status', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${idToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ messageId: enquiry.id, status }),
          });
        } catch {
          // Best-effort Sheets status sync
        }
      }

      const updatedAtText = new Date().toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      setEnquiries((prev) =>
        prev.map((item) =>
          item.id === enquiry.id ? { ...item, status, updatedAtText } : item
        )
      );
      setSelectedEnquiry((prev) =>
        prev && prev.id === enquiry.id ? { ...prev, status, updatedAtText } : prev
      );
      showToast(`Message from ${enquiry.name} marked ${ENQUIRY_STATUS_LABELS[status]}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `enquiries/${enquiry.id}`);
    } finally {
      setUpdatingEnquiryId(null);
    }
  };

  const handleRetryEnquirySheets = async (enquiry: EnquiryRecord) => {
    if (!isAdmin || !user) return;
    setRetryingEnquiryId(enquiry.id);
    try {
      const idToken = await user.getIdToken();
      const [datePart, timePart] = (enquiry.createdAtText || '').split(',').map((s) => s.trim());
      const resp = await fetch('/api/admin/contact-messages/retry', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          messageId: enquiry.id,
          name: enquiry.name,
          email: enquiry.email,
          phone: enquiry.phone || '',
          message: enquiry.message,
          status: enquiry.status,
          date: datePart || undefined,
          time: timePart || undefined,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        sheets?: { saved?: boolean; status?: 'saved' | 'failed' | 'not_configured'; message?: string };
      };
      const nextStatus: 'saved' | 'failed' | 'not_configured' =
        json.ok && json.sheets?.saved ? 'saved' : json.sheets?.status || 'failed';
      const note = (json.sheets?.message || 'Could not confirm sync to Contact Messages tab.').slice(0, 240);

      if (enquiry.source !== 'sheets') {
        try {
          await updateDoc(doc(db, 'enquiries', enquiry.id), {
            sheetsStatus: nextStatus,
            whatsappNote: note,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Best-effort Firestore status update
        }
      }

      setEnquiries((prev) =>
        prev.map((item) =>
          item.id === enquiry.id ? { ...item, sheetsStatus: nextStatus, whatsappNote: note } : item
        )
      );
      setSelectedEnquiry((prev) =>
        prev && prev.id === enquiry.id ? { ...prev, sheetsStatus: nextStatus, whatsappNote: note } : prev
      );
      showToast(
        nextStatus === 'saved'
          ? `Synced message from ${enquiry.name} to Google Sheets "Contact Messages".`
          : note
      );
    } catch {
      showToast('Could not reach server retry endpoint right now.');
    } finally {
      setRetryingEnquiryId(null);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      void loadOrders();
      void loadEnquiries();
    }
  }, [isAdmin, loadOrders, loadEnquiries]);

  const handleToggleOrderDetails = async (orderId: string) => {
    if (expandedOrderId === orderId) {
      setExpandedOrderId(null);
      setConfirmVerifyOrderId(null);
      return;
    }
    setExpandedOrderId(orderId);
    setConfirmVerifyOrderId(null);
    if (orderItemsMap[orderId] && orderId in orderPaymentsMap) return;
    setItemsLoadingId(orderId);
    try {
      const [itemsSnap, paymentSnap] = await Promise.all([
        getDocs(query(collection(db, 'orders', orderId, 'items'), limit(50))),
        getDoc(doc(db, 'payments', `pay_${orderId}`)),
      ]);
      const items: OrderItemRecord[] = itemsSnap.docs.map((d) => {
        const data = d.data();
        return {
          orderId: String(data.orderId || orderId),
          ownerId: String(data.ownerId || ''),
          productId: String(data.productId || ''),
          sku: String(data.sku || ''),
          name: String(data.name || ''),
          imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : undefined,
          unitPriceInr: Number(data.unitPriceInr || 0),
          originalPriceInr:
            typeof data.originalPriceInr === 'number' ? data.originalPriceInr : undefined,
          quantity: Number(data.quantity || 1),
          lineTotalInr: Number(data.lineTotalInr || 0),
        };
      });
      let paymentRec: PaymentRecord | null = null;
      if (paymentSnap.exists()) {
        const p = paymentSnap.data();
        paymentRec = {
          id: paymentSnap.id,
          orderId: String(p.orderId || orderId),
          ownerId: String(p.ownerId || ''),
          gateway:
            p.gateway === 'cod' || p.gateway === 'gpay' || p.gateway === 'razorpay'
              ? p.gateway
              : 'upi',
          status: (p.status || 'pending') as PaymentRecord['status'],
          amountInr: Number(p.amountInr || 0),
          currency: 'INR',
          upiApp: typeof p.upiApp === 'string' ? p.upiApp : undefined,
          utrNumber: typeof p.utrNumber === 'string' ? p.utrNumber : undefined,
          screenshotUrl: typeof p.screenshotUrl === 'string' ? p.screenshotUrl : undefined,
          customerNote: typeof p.customerNote === 'string' ? p.customerNote : undefined,
          adminNote: typeof p.adminNote === 'string' ? p.adminNote : undefined,
          verifiedBy: typeof p.verifiedBy === 'string' ? p.verifiedBy : undefined,
          submittedAtText:
            p.submittedAt && typeof p.submittedAt.toDate === 'function'
              ? p.submittedAt.toDate().toLocaleString('en-IN')
              : undefined,
          verifiedAtText:
            p.verifiedAt && typeof p.verifiedAt.toDate === 'function'
              ? p.verifiedAt.toDate().toLocaleString('en-IN')
              : undefined,
        };
      }
      setOrderItemsMap((prev) => ({ ...prev, [orderId]: items }));
      setOrderPaymentsMap((prev) => ({ ...prev, [orderId]: paymentRec }));
      if (paymentRec?.adminNote) {
        setAdminNotesMap((prev) => ({ ...prev, [orderId]: paymentRec?.adminNote || '' }));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `orders/${orderId}/items`);
    } finally {
      setItemsLoadingId(null);
    }
  };

  const metrics = useMemo(() => {
    const totalProducts = products.length;
    const totalOrders = orders.length;
    const verifiedSales = orders
      .filter((o) => o.paymentStatus === 'paid_verified')
      .reduce((sum, o) => sum + o.totalInr, 0);
    const verificationPendingOrders = orders.filter(
      (o) => o.paymentStatus === 'verification_pending'
    ).length;
    const pendingOrders = orders.filter(
      (o) =>
        o.status === 'pending_payment' ||
        o.status === 'awaiting_payment' ||
        o.status === 'verification_pending'
    ).length;
    const totalStock = products.reduce((sum, p) => sum + p.stock, 0);
    const lowStock = products.filter((p) => p.stock <= 5 || Boolean(p.manualOutOfStock));
    const outOfStockCount = products.filter((p) => !isProductInStock(p)).length;
    return {
      totalProducts,
      totalOrders,
      verifiedSales,
      verificationPendingOrders,
      pendingOrders,
      totalStock,
      lowStock,
      outOfStockCount,
    };
  }, [products, orders]);

  const firestoreProductIds = useMemo(
    () => new Set(products.filter((p) => p.fromFirestore).map((p) => p.id)),
    [products]
  );

  const missingCatalogCount = useMemo(
    () => DEMO_PRODUCTS.filter((p) => !firestoreProductIds.has(p.id)).length,
    [firestoreProductIds]
  );

  const handleImportCatalogBatch = async () => {
    const toImport = DEMO_PRODUCTS.filter((p) => !firestoreProductIds.has(p.id));
    if (toImport.length === 0) {
      showToast('All 50 catalog products are already saved in Firestore.');
      return;
    }
    setSaving(true);
    try {
      // Non-destructive import in chunks of 25; never modifies or deletes existing products
      for (let i = 0; i < toImport.length; i += 25) {
        const chunk = toImport.slice(i, i + 25);
        const batch = writeBatch(db);
        chunk.forEach((p) => {
          const ref = doc(db, 'products', p.id);
          const payload: Record<string, unknown> = {
            sku: p.sku,
            name: p.name.slice(0, 120),
            description: p.description.slice(0, 1500),
            category: p.category,
            priceInr: p.priceInr,
            stock: p.stock,
            manualOutOfStock: false,
            galleryCount: 1,
            imageUrl: p.imageUrl,
            imagePosition: p.imagePosition || 'center center',
            isDemo: false,
            isBestSeller: p.isBestSeller,
            isNewArrival: p.isNewArrival,
            isActive: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (typeof p.discountPriceInr === 'number' && p.discountPriceInr > 0) {
            payload.discountPriceInr = p.discountPriceInr;
          }
          batch.set(ref, payload);
        });
        await batch.commit();
      }
      await refreshProducts();
      showToast(`Imported ${toImport.length} products to Firestore without changing existing items.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'products');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenEditProduct = async (p: Product) => {
    setNewPhotoUrlInput('');
    const fallbackPhoto: ProductPhotoDraft = {
      id: makePhotoDraftId('primary'),
      url: p.imageUrl,
      isExisting: false,
    };
    setEditingForm({
      id: p.id,
      sku: p.sku,
      name: p.name,
      description: p.description,
      category: p.category,
      priceInr: String(p.priceInr),
      discountPriceInr: p.discountPriceInr ? String(p.discountPriceInr) : '',
      stock: String(p.stock),
      previousStock: p.stock,
      manualOutOfStock: Boolean(p.manualOutOfStock),
      imageUrl: p.imageUrl,
      imagePosition: p.imagePosition || 'center center',
      photos: p.imageUrl ? [fallbackPhoto] : [],
      isDemo: p.isDemo,
      isBestSeller: p.isBestSeller,
      isNewArrival: p.isNewArrival,
      isActive: p.isActive,
    });

    if (!p.fromFirestore) return;
    setLoadingEditPhotos(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'products', p.id, 'media'), where('sortOrder', '>=', 0), limit(12))
      );
      if (!snap.empty) {
        const docs = snap.docs
          .map((d) => ({
            id: d.id,
            url: typeof d.data().url === 'string' ? d.data().url : '',
            sortOrder: Number(d.data().sortOrder ?? 0),
            isExisting: true,
          }))
          .filter((item) => item.url)
          .sort((a, b) => a.sortOrder - b.sortOrder);
        if (docs.length > 0) {
          setEditingForm((prev) =>
            prev && prev.id === p.id
              ? {
                  ...prev,
                  imageUrl: docs[0].url,
                  photos: docs.map(({ id, url, isExisting }) => ({ id, url, isExisting })),
                }
              : prev
          );
        }
      }
    } catch {
      // Keep primary image fallback if gallery fetch fails transiently
    } finally {
      setLoadingEditPhotos(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingForm) return;
    const cleanSku = editingForm.sku.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
    const cleanId = (editingForm.id || cleanSku).toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const price = Number(editingForm.priceInr);
    const discountRaw = editingForm.discountPriceInr.trim();
    const discount = discountRaw ? Number(discountRaw) : undefined;
    const stock = Number(editingForm.stock);

    if (!cleanId || cleanSku.length < 2 || editingForm.name.trim().length < 2 || !(price > 0)) {
      showToast('Please enter a valid SKU, product name, and positive INR price.');
      return;
    }

    const sanitizedPhotos = editingForm.photos
      .map((ph) => ({ ...ph, url: sanitizeProductImageUrl(ph.url) }))
      .filter((ph) => Boolean(ph.url))
      .slice(0, MAX_PRODUCT_PHOTOS);

    if (sanitizedPhotos.length === 0) {
      showToast('Please upload or add at least one product photo before saving.');
      return;
    }

    const cleanStock = Number.isFinite(stock) && stock >= 0 ? Math.round(stock) : 0;
    // Automatically make product available again when replenished from 0 to > 0
    const nextManualOutOfStock =
      editingForm.previousStock === 0 && cleanStock > 0
        ? false
        : Boolean(editingForm.manualOutOfStock);

    setSaving(true);
    try {
      const ref = doc(db, 'products', cleanId);
      const isEdit = Boolean(
        editingForm.id && products.some((p) => p.id === editingForm.id && p.fromFirestore)
      );
      const primaryUrl = sanitizedPhotos[0].url;
      const payload: Record<string, unknown> = {
        sku: cleanSku.slice(0, 40),
        name: editingForm.name.trim().slice(0, 120),
        description: (
          editingForm.description.trim() || 'SWES COLLECTIONS curated accessory.'
        ).slice(0, 1500),
        category: editingForm.category,
        priceInr: price,
        stock: cleanStock,
        manualOutOfStock: nextManualOutOfStock,
        galleryCount: sanitizedPhotos.length,
        imageUrl: primaryUrl,
        imagePosition: editingForm.imagePosition || 'center center',
        isDemo: editingForm.isDemo,
        isBestSeller: editingForm.isBestSeller,
        isNewArrival: editingForm.isNewArrival,
        isActive: editingForm.isActive,
        updatedAt: serverTimestamp(),
      };
      if (typeof discount === 'number' && discount > 0 && discount <= price) {
        payload.discountPriceInr = discount;
      } else if (isEdit) {
        payload.discountPriceInr = deleteField();
      }

      const existingMediaSnap = isEdit
        ? await getDocs(
            query(
              collection(db, 'products', cleanId, 'media'),
              where('sortOrder', '>=', 0),
              limit(20)
            )
          )
        : null;
      const existingMediaIds = new Set(existingMediaSnap ? existingMediaSnap.docs.map((d) => d.id) : []);
      const keptMediaIds = new Set<string>();

      const batch = writeBatch(db);
      if (isEdit) {
        batch.update(ref, payload);
      } else {
        batch.set(ref, { ...payload, createdAt: serverTimestamp() });
      }

      sanitizedPhotos.forEach((ph, idx) => {
        const mediaId = existingMediaIds.has(ph.id) ? ph.id : makePhotoDraftId(`img${idx}`);
        keptMediaIds.add(mediaId);
        const mediaRef = doc(db, 'products', cleanId, 'media', mediaId);
        if (existingMediaIds.has(mediaId)) {
          batch.update(mediaRef, {
            url: ph.url,
            sortOrder: idx,
            isPrimary: idx === 0,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(mediaRef, {
            productId: cleanId,
            url: ph.url,
            sortOrder: idx,
            isPrimary: idx === 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });

      if (existingMediaSnap) {
        existingMediaSnap.docs.forEach((d) => {
          if (!keptMediaIds.has(d.id)) {
            batch.delete(d.ref);
          }
        });
      }

      await batch.commit();
      setEditingForm(null);
      setNewPhotoUrlInput('');
      await refreshProducts();
      showToast(
        editingForm.previousStock === 0 && cleanStock > 0
          ? 'Product saved, photos stored permanently, and automatically marked In Stock.'
          : `Product saved with ${sanitizedPhotos.length} permanent photo${sanitizedPhotos.length === 1 ? '' : 's'}.`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `products/${cleanId}`);
    } finally {
      setSaving(false);
    }
  };

  const handleInlineStockSave = async (product: Product) => {
    if (!product.fromFirestore) {
      showToast('Import or edit & save this product to Firestore first to update stock.');
      return;
    }
    const raw = (stockDrafts[product.id] ?? String(product.stock)).trim();
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000) {
      showToast('Enter a valid stock quantity between 0 and 100,000.');
      return;
    }
    const nextStock = Math.round(parsed);
    const updates: Record<string, unknown> = {
      stock: nextStock,
      updatedAt: serverTimestamp(),
    };
    if (product.stock === 0 && nextStock > 0) {
      updates.manualOutOfStock = false;
    }
    setSaving(true);
    try {
      await updateDoc(doc(db, 'products', product.id), updates);
      setStockDrafts((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      await refreshProducts();
      showToast(
        nextStock === 0
          ? `${product.name} stock set to 0 — marked OUT OF STOCK.`
          : product.stock === 0
            ? `${product.name} replenished to ${nextStock} — now IN STOCK.`
            : `${product.name} stock updated to ${nextStock}.`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `products/${product.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStockStatus = async (product: Product) => {
    if (!product.fromFirestore) {
      showToast('Import or edit & save this product to Firestore first to change stock status.');
      return;
    }
    const currentlyInStock = isProductInStock(product);
    if (!currentlyInStock && product.stock <= 0) {
      showToast('Increase stock quantity above 0 first to mark this product In Stock.');
      return;
    }
    setSaving(true);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        manualOutOfStock: currentlyInStock,
        updatedAt: serverTimestamp(),
      });
      await refreshProducts();
      showToast(
        currentlyInStock
          ? `${product.name} manually marked OUT OF STOCK.`
          : `${product.name} marked IN STOCK (${product.stock} available).`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `products/${product.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleProductActive = async (product: Product) => {
    if (!product.fromFirestore) {
      showToast('Import the catalog to Firestore first before toggling visibility.');
      return;
    }
    setSaving(true);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        isActive: !product.isActive,
        updatedAt: serverTimestamp(),
      });
      await refreshProducts();
      showToast(`${product.name} is now ${product.isActive ? 'Hidden' : 'Visible'}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `products/${product.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!product.fromFirestore) {
      showToast('Import the catalog to Firestore first before deleting.');
      return;
    }
    setSaving(true);
    try {
      const mediaSnap = await getDocs(
        query(
          collection(db, 'products', product.id, 'media'),
          where('sortOrder', '>=', 0),
          limit(20)
        )
      );
      const batch = writeBatch(db);
      mediaSnap.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(doc(db, 'products', product.id));
      await batch.commit();
      await refreshProducts();
      showToast(`Deleted ${product.name}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `products/${product.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryForm) return;
    const cleanSlug = categoryForm.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    const cleanName = categoryForm.name.trim().slice(0, 80);
    const cleanDescription = categoryForm.description.trim().slice(0, 400);
    const sortOrderNum = Number(categoryForm.sortOrder);
    const sortOrder =
      Number.isFinite(sortOrderNum) && sortOrderNum >= 0 && sortOrderNum <= 1000
        ? Math.round(sortOrderNum)
        : 100;

    if (cleanSlug.length < 2 || cleanName.length < 2) {
      showToast('Enter a valid category slug (a-z, 0-9, hyphens) and display name.');
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, 'categories', cleanSlug), {
        slug: cleanSlug,
        name: cleanName,
        description: cleanDescription || `${cleanName} collection.`,
        sortOrder,
        updatedAt: serverTimestamp(),
      });
      setCategoryForm(null);
      await refreshCategories();
      showToast(`Category "${cleanName}" saved.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `categories/${cleanSlug}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCategory = async (cat: CollectionDef) => {
    if (!cat.fromFirestore) {
      showToast('Built-in categories cannot be deleted. You can edit their label instead.');
      return;
    }
    setSaving(true);
    try {
      await deleteDoc(doc(db, 'categories', cat.slug));
      await refreshCategories();
      showToast(`Removed category override "${cat.name}".`);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `categories/${cat.slug}`);
    } finally {
      setSaving(false);
    }
  };

  const buildOrderTrackingSnapshot = async (
    order: OrderRecord,
    overrides: Record<string, unknown>
  ): Promise<Record<string, unknown> | null> => {
    const orderCode = (order.orderCode || '').trim().toUpperCase();
    if (!/^SWES-[A-Z0-9-]+$/.test(orderCode) || orderCode.length < 6 || orderCode.length > 40) {
      return null;
    }
    const cleanPincode = (order.pincode || '').trim();
    if (!/^[1-9][0-9]{5}$/.test(cleanPincode)) return null;
    if (!order.ownerId) return null;

    let items = orderItemsMap[order.id];
    if (!items) {
      const itemsSnap = await getDocs(
        query(collection(db, 'orders', order.id, 'items'), limit(50))
      );
      items = itemsSnap.docs.map((d) => {
        const data = d.data();
        return {
          orderId: String(data.orderId || order.id),
          ownerId: String(data.ownerId || ''),
          productId: String(data.productId || ''),
          sku: String(data.sku || ''),
          name: String(data.name || ''),
          unitPriceInr: Number(data.unitPriceInr || 0),
          quantity: Number(data.quantity || 1),
          lineTotalInr: Number(data.lineTotalInr || 0),
        };
      });
      setOrderItemsMap((prev) => ({ ...prev, [order.id]: items || [] }));
    }

    const itemsSummary = (items || [])
      .map((i) => `${i.name} (x${i.quantity})`)
      .filter(Boolean)
      .join(', ')
      .slice(0, 600);
    const paymentMethod: PaymentMethod =
      order.paymentMethod === 'cod' || order.paymentMethod === 'gpay'
        ? order.paymentMethod
        : 'upi';

    const snapshot: Record<string, unknown> = {
      orderCode,
      orderId: order.id,
      ownerId: order.ownerId,
      orderDateText: (order.createdAtText || new Date().toLocaleDateString('en-IN')).slice(0, 64),
      status: order.status,
      paymentMethod,
      paymentStatus: order.paymentStatus || 'unpaid',
      totalInr: Math.max(0, Number(order.totalInr || 0)),
      itemCount: Math.max(1, Math.min(200, Math.round(Number(order.itemCount || items.length || 1)))),
      itemsSummary: itemsSummary || 'SWES COLLECTIONS Order',
      city: (order.city || '').slice(0, 80),
      district: (order.district || '').slice(0, 80),
      pincode: cleanPincode,
      ...overrides,
      updatedAt: serverTimestamp(),
    };

    const expectedDelivery = String(
      overrides.expectedDeliveryDate ?? order.expectedDeliveryDate ?? ''
    )
      .trim()
      .slice(0, 40);
    if (expectedDelivery) snapshot.expectedDeliveryDate = expectedDelivery;

    const courierName = String(overrides.courierName ?? order.courierName ?? '')
      .trim()
      .slice(0, 80);
    if (courierName) snapshot.courierName = courierName;

    const courierTrackingId = String(overrides.courierTrackingId ?? order.courierTrackingId ?? '')
      .trim()
      .slice(0, 80);
    if (courierTrackingId) snapshot.courierTrackingId = courierTrackingId;

    const courierTrackingUrl = String(
      overrides.courierTrackingUrl ?? order.courierTrackingUrl ?? ''
    )
      .trim()
      .slice(0, 300);
    if (courierTrackingUrl) snapshot.courierTrackingUrl = courierTrackingUrl;

    const rawUtr = String(order.upiUtr || order.paymentTransactionId || '')
      .trim()
      .toUpperCase();
    if (/^[A-Z0-9]{8,22}$/.test(rawUtr)) {
      snapshot.upiUtr = rawUtr;
    }

    return snapshot;
  };

  const attachTrackingUpdate = async (
    batch: ReturnType<typeof writeBatch>,
    order: OrderRecord,
    updates: Record<string, unknown>
  ) => {
    const idOnlyKey = await computeOrderIdTrackingKey(order.orderCode);
    const keysToSync = new Set<string>();
    if (order.trackingKey && /^[a-f0-9]{64}$/.test(order.trackingKey)) {
      keysToSync.add(order.trackingKey);
    }
    if (idOnlyKey && /^[a-f0-9]{64}$/.test(idOnlyKey)) {
      keysToSync.add(idOnlyKey);
    }

    for (const key of keysToSync) {
      const trackingRef = doc(db, 'order_tracking', key);
      const snap = await getDoc(trackingRef);
      if (snap.exists()) {
        batch.update(trackingRef, {
          ...updates,
          updatedAt: serverTimestamp(),
        });
      } else if (key === idOnlyKey) {
        const snapshot = await buildOrderTrackingSnapshot(order, updates);
        if (snapshot) {
          batch.set(trackingRef, snapshot);
        }
      }
    }
  };

  const handleUpdateOrderStatus = async (order: OrderRecord, status: OrderStatus) => {
    const isFulfillmentStatus =
      status === 'confirmed' ||
      status === 'paid' ||
      status === 'processing' ||
      status === 'packed' ||
      status === 'shipped' ||
      status === 'out_for_delivery' ||
      status === 'delivered';
    if (
      order.paymentMethod !== 'cod' &&
      isFulfillmentStatus &&
      order.paymentStatus !== 'paid_verified'
    ) {
      showToast(
        'Verify the GPay/UPI payment first inside View Details before marking this order Paid or Confirmed.'
      );
      return;
    }
    setSaving(true);
    try {
      if (status === 'cancelled' && order.status !== 'cancelled') {
        const itemsSnap = await getDocs(
          query(collection(db, 'orders', order.id, 'items'), limit(50))
        );
        const orderItems = itemsSnap.docs.map((d) => ({
          productId: String(d.data().productId || ''),
          quantity: Math.max(0, Math.round(Number(d.data().quantity || 0))),
        }));
        const idOnlyKey = await computeOrderIdTrackingKey(order.orderCode);
        const idOnlySnapshot = idOnlyKey
          ? await buildOrderTrackingSnapshot(order, { status: 'cancelled' })
          : null;

        let restoredCount = 0;
        await runTransaction(db, async (tx) => {
          const orderRef = doc(db, 'orders', order.id);
          const hasLegacyTracking =
            Boolean(
              order.trackingKey &&
                /^[a-f0-9]{64}$/.test(order.trackingKey) &&
                order.trackingKey !== idOnlyKey
            );
          const legacyTrackingRef = hasLegacyTracking
            ? doc(db, 'order_tracking', order.trackingKey as string)
            : null;
          const legacyTrackingSnap = legacyTrackingRef ? await tx.get(legacyTrackingRef) : null;
          const idOnlyTrackingRef = idOnlyKey ? doc(db, 'order_tracking', idOnlyKey) : null;
          const idOnlyTrackingSnap = idOnlyTrackingRef ? await tx.get(idOnlyTrackingRef) : null;

          // Read every product & stock ledger pair before performing any writes
          const itemChecks: {
            productId: string;
            quantity: number;
            resEventId: string;
            canRestore: boolean;
            prevStock: number;
          }[] = [];

          for (const item of orderItems) {
            if (!item.productId || item.quantity < 1) continue;
            const decEventId = `dec_${order.id}_${item.productId}`;
            const resEventId = `res_${order.id}_${item.productId}`;
            const decSnap = await tx.get(doc(db, 'stock_events', decEventId));
            const resSnap = await tx.get(doc(db, 'stock_events', resEventId));
            const prodSnap = await tx.get(doc(db, 'products', item.productId));

            const wasDecremented = decSnap.exists() || Boolean(order.stockAdjusted);
            const canRestore = wasDecremented && !resSnap.exists() && prodSnap.exists();
            itemChecks.push({
              productId: item.productId,
              quantity: item.quantity,
              resEventId,
              canRestore,
              prevStock: prodSnap.exists() ? Number(prodSnap.data().stock ?? 0) : 0,
            });
          }

          for (const check of itemChecks) {
            if (!check.canRestore) continue;
            const nextStock = check.prevStock + check.quantity;
            tx.set(doc(db, 'stock_events', check.resEventId), {
              orderId: order.id,
              productId: check.productId,
              ownerId: order.ownerId,
              type: 'restore',
              quantity: check.quantity,
              createdAt: serverTimestamp(),
            });
            const prodUpdate: Record<string, unknown> = {
              stock: nextStock,
              lastStockEventId: check.resEventId,
              updatedAt: serverTimestamp(),
            };
            if (check.prevStock === 0 && nextStock > 0) {
              prodUpdate.manualOutOfStock = false;
            }
            tx.update(doc(db, 'products', check.productId), prodUpdate);
            restoredCount += 1;
          }

          tx.update(orderRef, {
            status: 'cancelled',
            stockAdjusted: false,
            updatedAt: serverTimestamp(),
          });
          if (legacyTrackingRef && legacyTrackingSnap?.exists()) {
            tx.update(legacyTrackingRef, {
              status: 'cancelled',
              updatedAt: serverTimestamp(),
            });
          }
          if (idOnlyTrackingRef) {
            if (idOnlyTrackingSnap?.exists()) {
              tx.update(idOnlyTrackingRef, {
                status: 'cancelled',
                updatedAt: serverTimestamp(),
              });
            } else if (idOnlySnapshot) {
              tx.set(idOnlyTrackingRef, idOnlySnapshot);
            }
          }
        });

        await refreshProducts();
        await loadOrders();
        showToast(
          restoredCount > 0
            ? `Order ${order.orderCode} cancelled and stock restored for ${restoredCount} item${restoredCount === 1 ? '' : 's'}.`
            : `Order ${order.orderCode} marked Cancelled (no duplicate stock restore applied).`
        );
      } else {
        const batch = writeBatch(db);
        batch.update(doc(db, 'orders', order.id), {
          status,
          updatedAt: serverTimestamp(),
        });
        await attachTrackingUpdate(batch, order, { status });
        await batch.commit();
        await loadOrders();
        showToast(`Order ${order.orderCode} updated to ${ORDER_STATUS_LABELS[status]}.`);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTrackingDetails = async (order: OrderRecord) => {
    const draft = trackingDrafts[order.id] || {
      expectedDeliveryDate: '',
      courierName: '',
      courierTrackingId: '',
      courierTrackingUrl: '',
    };
    const rawUrl = draft.courierTrackingUrl.trim();
    const safeUrl = rawUrl ? sanitizeExternalUrl(rawUrl) : '';
    if (rawUrl && !safeUrl) {
      showToast('Courier tracking URL must start with https:// or http://.');
      return;
    }
    const payload = {
      expectedDeliveryDate: draft.expectedDeliveryDate.trim().slice(0, 40),
      courierName: draft.courierName.trim().slice(0, 80),
      courierTrackingId: draft.courierTrackingId.trim().slice(0, 80),
      courierTrackingUrl: safeUrl.slice(0, 300),
    };
    setSaving(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      await attachTrackingUpdate(batch, order, payload);
      await batch.commit();
      await loadOrders();
      showToast(`Tracking details saved for ${order.orderCode}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyUpiPayment = async (order: OrderRecord, payment: PaymentRecord) => {
    if (!user?.email) return;
    setSaving(true);
    try {
      const adminNote = (adminNotesMap[order.id] || '').trim().slice(0, 300);
      const advancedStatuses: OrderStatus[] = [
        'confirmed',
        'processing',
        'packed',
        'shipped',
        'out_for_delivery',
        'delivered',
      ];
      const nextStatus: OrderStatus =
        order.paymentMethod === 'cod' && advancedStatuses.includes(order.status)
          ? order.status
          : 'confirmed';

      const batch = writeBatch(db);
      const payUpdate: Record<string, unknown> = {
        status: 'verified',
        verifiedBy: user.email,
        verifiedAt: serverTimestamp(),
      };
      if (adminNote) payUpdate.adminNote = adminNote;
      batch.update(doc(db, 'payments', `pay_${order.id}`), payUpdate);

      const orderUpdate: Record<string, unknown> = {
        paymentStatus: 'paid_verified',
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (payment.utrNumber) {
        orderUpdate.paymentTransactionId = payment.utrNumber;
      }
      batch.update(doc(db, 'orders', order.id), orderUpdate);

      await attachTrackingUpdate(batch, order, {
        paymentStatus: 'paid_verified',
        status: nextStatus,
      });

      await batch.commit();
      setConfirmVerifyOrderId(null);
      setOrderPaymentsMap((prev) => ({
        ...prev,
        [order.id]: {
          ...payment,
          status: 'verified',
          verifiedBy: user.email || undefined,
          adminNote: adminNote || payment.adminNote,
          verifiedAtText: new Date().toLocaleString('en-IN'),
        },
      }));
      await loadOrders();
      showToast(
        order.paymentMethod === 'cod'
          ? `COD cash marked Paid for ${order.orderCode}.`
          : `Payment verified. Order ${order.orderCode} is now Paid & Confirmed.`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `payments/pay_${order.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRetryConfirmationEmail = async (order: OrderRecord) => {
    if (!isAdmin || order.emailNotificationStatus === 'sent' || retryingEmailOrderId) return;
    setRetryingEmailOrderId(order.id);
    try {
      let items = orderItemsMap[order.id];
      if (!items) {
        const itemsSnap = await getDocs(
          query(collection(db, 'orders', order.id, 'items'), limit(50))
        );
        items = itemsSnap.docs.map((d) => {
          const data = d.data();
          return {
            orderId: String(data.orderId || order.id),
            ownerId: String(data.ownerId || ''),
            productId: String(data.productId || ''),
            sku: String(data.sku || ''),
            name: String(data.name || ''),
            unitPriceInr: Number(data.unitPriceInr || 0),
            quantity: Number(data.quantity || 1),
            lineTotalInr: Number(data.lineTotalInr || 0),
          };
        });
        setOrderItemsMap((prev) => ({ ...prev, [order.id]: items || [] }));
      }

      const fullAddressText = buildFullAddress({
        houseAddress: order.houseAddress,
        street: order.street,
        addressLine: order.addressLine,
        landmark: order.landmark,
        city: order.city,
        district: order.district,
        pincode: order.pincode,
      });
      const websiteUrl = window.location.origin;
      const trackUrl = `${websiteUrl}/?track=${encodeURIComponent(order.orderCode)}`;
      const methodLabel =
        PAYMENT_METHOD_LABELS[(order.paymentMethod || 'cod') as PaymentMethod] || 'Cash on Delivery';
      const paymentStatusLabel =
        order.paymentStatus === 'paid_verified'
          ? 'Paid (Verified)'
          : order.paymentStatus === 'verification_pending'
            ? 'Verification Pending'
            : order.paymentStatus === 'failed'
              ? 'Payment Failed'
              : 'Payment Pending';

      const resp = await fetch('/api/notifications/order-confirmation', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await auth.currentUser?.getIdToken()}`,
        },
        body: JSON.stringify({
          orderId: order.orderCode,
          orderDate:
            order.createdAtText ||
            new Date().toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            }),
          customerName: order.customerName,
          email: order.email,
          phone: order.mobile,
          paymentMethod: methodLabel,
          paymentStatus: paymentStatusLabel,
          total: order.totalInr,
          deliveryAddress: fullAddressText,
          items: items.map((i) => ({
            sku: i.sku,
            name: i.name,
            quantity: i.quantity,
            unitPriceInr: i.unitPriceInr,
            lineTotalInr: i.lineTotalInr,
          })),
          websiteUrl,
          trackUrl,
        }),
      });

      const result = (await resp.json().catch(() => null)) as {
        email?: {
          sent?: boolean;
          status?: 'sent' | 'failed' | 'not_configured';
          message?: string;
        };
        message?: string;
      } | null;

      const emailSent = Boolean(resp.ok && result?.email?.sent);
      const nextStatus: OrderRecord['emailNotificationStatus'] = emailSent
        ? 'sent'
        : result?.email?.status === 'not_configured'
          ? 'not_configured'
          : 'failed';
      const nextNote = (
        result?.email?.message ||
        result?.message ||
        (emailSent
          ? `Accepted by Resend for ${order.email}.`
          : 'Resend did not accept the confirmation email.')
      ).slice(0, 240);

      await updateDoc(doc(db, 'orders', order.id), {
        emailNotificationStatus: nextStatus,
        emailNotificationNote: nextNote,
        updatedAt: serverTimestamp(),
      });

      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? { ...o, emailNotificationStatus: nextStatus, emailNotificationNote: nextNote }
            : o
        )
      );

      showToast(
        emailSent
          ? `Confirmation email sent to ${order.email}.`
          : `Email send failed for ${order.orderCode}: ${nextNote}`
      );
    } catch {
      showToast(`Could not retry confirmation email for ${order.orderCode}.`);
    } finally {
      setRetryingEmailOrderId(null);
    }
  };

  const handleRejectUpiPayment = async (order: OrderRecord, payment: PaymentRecord) => {
    setSaving(true);
    try {
      const adminNote = (
        adminNotesMap[order.id] || 'Payment could not be matched with our UPI statement.'
      )
        .trim()
        .slice(0, 300);
      const batch = writeBatch(db);
      batch.update(doc(db, 'payments', `pay_${order.id}`), {
        status: 'failed',
        adminNote,
      });
      batch.update(doc(db, 'orders', order.id), {
        paymentStatus: 'failed',
        status: 'pending_payment',
        updatedAt: serverTimestamp(),
      });
      await attachTrackingUpdate(batch, order, {
        paymentStatus: 'failed',
        status: 'pending_payment',
      });
      await batch.commit();
      setConfirmVerifyOrderId(null);
      setOrderPaymentsMap((prev) => ({
        ...prev,
        [order.id]: { ...payment, status: 'failed', adminNote },
      }));
      await loadOrders();
      showToast(`Order ${order.orderCode} payment marked Rejected so customer can resubmit.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `payments/pay_${order.id}`);
    } finally {
      setSaving(false);
    }
  };

  const persistStoreSettings = async (draft: StoreSettings, successMessage: string) => {
    const cleanUpi = draft.upiId.trim();
    if (draft.upiEnabled && !isValidUpiId(cleanUpi)) {
      showToast('Enter a valid UPI ID (e.g. yourname@okaxis) before enabling UPI payments.');
      return;
    }
    if (cleanUpi && !isValidUpiId(cleanUpi)) {
      showToast('Invalid UPI ID format. Use name@bankhandle format.');
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, 'settings', 'store'), {
        brandName: draft.brandName.trim().slice(0, 80),
        tagline: draft.tagline.trim().slice(0, 160),
        whatsappNumber: draft.whatsappNumber.trim().slice(0, 24),
        instagramHandle: draft.instagramHandle.trim().slice(0, 64),
        deliveryChargeInr: Math.max(0, Number(draft.deliveryChargeInr || 0)),
        freeDeliveryThresholdInr: Math.max(0, Number(draft.freeDeliveryThresholdInr || 0)),
        deliveryRatesConfigured: Boolean(draft.deliveryRatesConfigured),
        serviceabilityMode: draft.serviceabilityMode || 'manual_review',
        serviceablePincodes: (draft.serviceablePincodes || '').slice(0, 2000),
        upiEnabled: Boolean(draft.upiEnabled),
        upiId: cleanUpi.slice(0, 120),
        upiPayeeName: (draft.upiPayeeName || draft.brandName).trim().slice(0, 80),
        upiInstructions: (draft.upiInstructions || '').trim().slice(0, 400),
        announcementText: draft.announcementText.trim().slice(0, 180),
        shippingPolicy: draft.shippingPolicy.slice(0, 2000),
        returnPolicy: draft.returnPolicy.slice(0, 2000),
        privacyPolicy: draft.privacyPolicy.slice(0, 2000),
        termsPolicy: draft.termsPolicy.slice(0, 2000),
        updatedAt: serverTimestamp(),
      });
      await refreshSettings();
      showToast(successMessage);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/store');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistStoreSettings(settingsDraft, 'Store settings saved.');
  };

  const handleSaveUpiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistStoreSettings(settingsDraft, 'Direct UPI settings saved.');
  };

  const handleAddPhotosUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !editingForm) return;

    const remainingSlots = MAX_PRODUCT_PHOTOS - editingForm.photos.length;
    if (remainingSlots <= 0) {
      showToast(`Maximum ${MAX_PRODUCT_PHOTOS} photos allowed per product.`);
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    setPhotoProcessing(true);
    try {
      const added: ProductPhotoDraft[] = [];
      for (const file of toProcess) {
        const dataUrl = await compressProductPhoto(file);
        added.push({ id: makePhotoDraftId('upload'), url: dataUrl, isExisting: false });
      }
      setEditingForm((prev) => {
        if (!prev) return prev;
        const merged = [...prev.photos, ...added].slice(0, MAX_PRODUCT_PHOTOS);
        return {
          ...prev,
          photos: merged,
          imageUrl: merged[0]?.url || prev.imageUrl,
          imagePosition: 'center center',
        };
      });
      showToast(
        files.length > remainingSlots
          ? `Added ${added.length} photo(s). Limit is ${MAX_PRODUCT_PHOTOS} per product.`
          : `Added ${added.length} photo${added.length === 1 ? '' : 's'} — click Save Product to store permanently.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not process one or more image files.');
    } finally {
      setPhotoProcessing(false);
    }
  };

  const handleReplacePhotoUpload = async (
    photoId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editingForm) return;
    setPhotoProcessing(true);
    try {
      const dataUrl = await compressProductPhoto(file);
      setEditingForm((prev) => {
        if (!prev) return prev;
        const nextPhotos = prev.photos.map((ph) =>
          ph.id === photoId ? { ...ph, url: dataUrl } : ph
        );
        return {
          ...prev,
          photos: nextPhotos,
          imageUrl: nextPhotos[0]?.url || prev.imageUrl,
        };
      });
      showToast('Photo replaced — click Save Product to persist the change.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not replace that image.');
    } finally {
      setPhotoProcessing(false);
    }
  };

  const handleAddPhotoByUrl = () => {
    if (!editingForm) return;
    if (editingForm.photos.length >= MAX_PRODUCT_PHOTOS) {
      showToast(`Maximum ${MAX_PRODUCT_PHOTOS} photos allowed per product.`);
      return;
    }
    const clean = sanitizeProductImageUrl(newPhotoUrlInput);
    if (!clean) {
      showToast('Enter a valid https:// image URL or /products/... path.');
      return;
    }
    setEditingForm((prev) => {
      if (!prev) return prev;
      const merged = [
        ...prev.photos,
        { id: makePhotoDraftId('url'), url: clean, isExisting: false },
      ].slice(0, MAX_PRODUCT_PHOTOS);
      return { ...prev, photos: merged, imageUrl: merged[0]?.url || clean };
    });
    setNewPhotoUrlInput('');
    showToast('Photo URL added — click Save Product to store permanently.');
  };

  const handleSetPrimaryPhoto = (photoId: string) => {
    setEditingForm((prev) => {
      if (!prev) return prev;
      const chosen = prev.photos.find((ph) => ph.id === photoId);
      if (!chosen) return prev;
      const rest = prev.photos.filter((ph) => ph.id !== photoId);
      const nextPhotos = [chosen, ...rest];
      return { ...prev, photos: nextPhotos, imageUrl: chosen.url };
    });
  };

  const handleDeletePhoto = (photoId: string) => {
    setEditingForm((prev) => {
      if (!prev) return prev;
      const nextPhotos = prev.photos.filter((ph) => ph.id !== photoId);
      return { ...prev, photos: nextPhotos, imageUrl: nextPhotos[0]?.url || '' };
    });
  };

  // Loading gate
  if (!authReady || authChecking) {
    return (
      <main className="min-h-screen bg-[#FCF9F7] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-7 h-7 border-2 border-[#E6D3D8] border-t-[#A94B65] rounded-full animate-spin mx-auto" />
          <p className="text-sm text-[#6B555B]">Checking admin authorization...</p>
        </div>
      </main>
    );
  }

  // Protected access gate (unauthorized visitors are always blocked & routed to /admin/login)
  if (!user || !isAdmin) {
    return (
      <main className="min-h-screen bg-[#FCF9F7] flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full bg-white border border-[#E6D3D8] p-8 sm:p-10 text-center shadow-sm">
          <Lock className="w-9 h-9 text-[#A94B65] stroke-[1.4] mx-auto mb-4" />
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#8D3A51] mb-2">
            SWES COLLECTIONS · Admin Portal
          </p>
          <h1 className="font-serif text-3xl font-medium text-[#2D2226] mb-3">
            {user ? 'Access Restricted' : 'Admin Login'}
          </h1>
          <p className="text-sm text-[#6B555B] mb-6 leading-relaxed">
            {user
              ? `Signed in as ${user.email}, which is not authorized to access the store Admin Dashboard.`
              : 'Sign in with the authorized store administrator Google account to manage products, inventory, orders, and store settings.'}
          </p>
          {authError && (
            <div
              role="alert"
              className="mb-5 px-4 py-3 bg-[#FFF4F6] border border-[#E5B8C4] text-xs text-[#8D3A51] text-left leading-relaxed"
            >
              {authError}
            </div>
          )}
          <div className="flex flex-col gap-3">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  clearAuthError();
                  void signOutUser();
                }}
                className="w-full px-6 py-3 bg-[#A94B65] text-white text-sm font-medium hover:bg-[#8D3A51] transition-colors cursor-pointer"
              >
                Sign Out &amp; Switch Account
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  clearAuthError();
                  void signInGoogle();
                }}
                className="w-full px-7 py-3 bg-[#A94B65] text-white text-sm font-medium hover:bg-[#8D3A51] transition-colors cursor-pointer"
              >
                Sign in with Google
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate({ page: 'home' })}
              className="w-full px-6 py-2.5 border border-[#E6D3D8] text-xs font-medium text-[#5A464D] hover:bg-[#F5EDE8] transition-colors cursor-pointer"
            >
              Return to Store
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="bg-[#FCF9F7] min-h-screen py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 mb-8 border-b border-[#E6D3D8]">
          <div>
            <p className="text-xs tracking-[0.14em] uppercase text-[#8D3A51] mb-1">
              Store Management · {user.email}
            </p>
            <h1 className="font-serif text-4xl font-medium text-[#2D2226]">
              SWES Admin Dashboard
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                void refreshProducts();
                void refreshCategories();
                void loadOrders();
                void loadEnquiries();
                void refreshSettings();
                void refreshIntegrationsStatus();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#E6D3D8] bg-white text-xs font-medium hover:bg-[#F5EDE8] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={signOutUser}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#2D2226] text-white text-xs font-medium hover:bg-[#A94B65] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F5EDE8] mb-8 max-w-fit">
          {(
            [
              { id: 'analytics', label: 'Analytics' },
              { id: 'products', label: 'Products' },
              { id: 'categories', label: 'Categories' },
              {
                id: 'orders',
                label:
                  metrics.verificationPendingOrders > 0
                    ? `Orders (${metrics.verificationPendingOrders} Verify)`
                    : 'Orders',
              },
              {
                id: 'messages',
                label:
                  enquiries.filter((e) => e.status === 'new').length > 0
                    ? `Contact Messages (${enquiries.filter((e) => e.status === 'new').length} New)`
                    : 'Contact Messages',
              },
              { id: 'settings', label: 'Store Settings' },
              { id: 'payments', label: 'UPI Setup' },
              { id: 'notifications', label: 'Integrations' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                tab === t.id
                  ? 'bg-white text-[#2D2226] shadow-sm'
                  : 'text-[#6B555B] hover:text-[#2D2226]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: ANALYTICS */}
        {tab === 'analytics' && (
          <div className="space-y-8">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
              {[
                { label: 'Total Products', value: String(metrics.totalProducts) },
                { label: 'Verified Sales', value: formatInr(metrics.verifiedSales) },
                { label: 'Pending Orders', value: String(metrics.pendingOrders) },
                { label: 'Available Stock', value: String(metrics.totalStock) },
              ].map((stat) => (
                <div key={stat.label} className="bg-white border border-[#E6D3D8] p-5">
                  <p className="text-xs text-[#6B555B] mb-2">{stat.label}</p>
                  <p className="font-mono tabular-nums text-2xl font-medium text-[#2D2226]">
                    {stat.value}
                  </p>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setTab('orders')}
                className="bg-white border border-[#E6D3D8] hover:border-[#A94B65] p-5 text-left transition-colors cursor-pointer"
              >
                <p className="text-xs text-[#6B555B] mb-2">Total Orders</p>
                <p className="font-mono tabular-nums text-2xl font-medium text-[#2D2226]">
                  {String(metrics.totalOrders)}
                </p>
                <p className="text-[11px] text-[#8D3A51] mt-1">
                  {metrics.totalOrders > 0 ? 'View / Clear orders' : 'Open orders'}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setTab('messages')}
                className="bg-white border border-[#E6D3D8] hover:border-[#A94B65] p-5 text-left transition-colors cursor-pointer"
              >
                <p className="text-xs text-[#8D3A51] font-medium mb-2">Contact Messages</p>
                <p className="font-mono tabular-nums text-2xl font-medium text-[#2D2226]">
                  {enquiries.filter((e) => e.status === 'new').length} New
                </p>
                <p className="text-[11px] text-[#6B555B] mt-1">
                  {enquiries.length} total · View inbox
                </p>
              </button>
            </div>

            <div className="bg-white border border-[#E6D3D8] p-6">
              <div className="flex items-center gap-2 mb-4">
                <AlertTriangle className="w-4 h-4 text-[#A94B65]" />
                <h2 className="font-serif text-2xl font-medium text-[#2D2226]">
                  Low &amp; Out of Stock Alerts ({metrics.lowStock.length})
                </h2>
              </div>
              {metrics.lowStock.length === 0 ? (
                <p className="text-sm text-[#6B555B]">All items are stocked above 5 units.</p>
              ) : (
                <div className="divide-y divide-[#F0E3E7]">
                  {metrics.lowStock.map((p) => (
                    <div key={p.id} className="py-3 flex items-center justify-between text-sm">
                      <div>
                        <span className="font-medium text-[#2D2226]">{p.name}</span>
                        <span className="text-xs font-mono text-[#6B555B] ml-2">{p.sku}</span>
                      </div>
                      <span
                        className={`font-mono tabular-nums text-xs px-2 py-0.5 border ${
                          !isProductInStock(p)
                            ? 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51] font-medium'
                            : 'bg-[#FBF6EB] border-[#E6D6B8] text-[#8D6E2E]'
                        }`}
                      >
                        {!isProductInStock(p) ? 'OUT OF STOCK' : `${p.stock} left`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: PRODUCTS */}
        {tab === 'products' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-[#6B555B]">
                {hasFirestoreProducts
                  ? `Showing ${firestoreProductIds.size} live Firestore product(s) (${products.length} total, ${metrics.outOfStockCount} out of stock).`
                  : 'Firestore catalog is empty. Import the 50-product catalog or add items manually to manage photos, stock, and availability.'}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {missingCatalogCount > 0 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleImportCatalogBatch}
                    className="inline-flex items-center gap-2 px-4 py-2 border border-[#2D2226] text-xs font-medium text-[#2D2226] hover:bg-[#F5EDE8] cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Import {missingCatalogCount === DEMO_PRODUCTS.length ? '50-Product Catalog' : `${missingCatalogCount} Missing Catalog Items`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setNewPhotoUrlInput('');
                    setEditingForm(createEmptyProductForm());
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Product
                </button>
              </div>
            </div>

            {editingForm && (
              <form
                onSubmit={handleSaveProduct}
                className="bg-white border border-[#E6D3D8] p-6 sm:p-8 space-y-4"
              >
                <div className="flex items-center justify-between pb-3 border-b border-[#E6D3D8]">
                  <h2 className="font-serif text-2xl font-medium">
                    {editingForm.id ? 'Edit Product' : 'New Product'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEditingForm(null)}
                    className="text-xs text-[#6B555B] hover:text-[#2D2226] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <input
                    type="text"
                    required
                    placeholder="SKU (e.g. SWES-HC-010)"
                    value={editingForm.sku}
                    onChange={(e) => setEditingForm({ ...editingForm, sku: e.target.value })}
                    className="px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Product Name"
                    value={editingForm.name}
                    onChange={(e) => setEditingForm({ ...editingForm, name: e.target.value })}
                    className="px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm sm:col-span-2"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  <select
                    value={editingForm.category}
                    onChange={(e) => setEditingForm({ ...editingForm, category: e.target.value })}
                    className="px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm"
                  >
                    {categories.filter((c) => !c.isVirtual).map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    required
                    min={1}
                    placeholder="Price (INR)"
                    value={editingForm.priceInr}
                    onChange={(e) => setEditingForm({ ...editingForm, priceInr: e.target.value })}
                    className="px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="Discount Price (Optional)"
                    value={editingForm.discountPriceInr}
                    onChange={(e) =>
                      setEditingForm({ ...editingForm, discountPriceInr: e.target.value })
                    }
                    className="px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono"
                  />
                  <input
                    type="number"
                    required
                    min={0}
                    placeholder="Stock Qty"
                    value={editingForm.stock}
                    onChange={(e) => setEditingForm({ ...editingForm, stock: e.target.value })}
                    className="px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono"
                  />
                </div>

                <textarea
                  rows={2}
                  placeholder="Product description"
                  value={editingForm.description}
                  onChange={(e) => setEditingForm({ ...editingForm, description: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm"
                />

                <div className="border border-[#E6D3D8] bg-[#FCF9F7] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs uppercase tracking-[0.1em] text-[#8D3A51] font-medium flex items-center gap-1.5">
                        <ImagePlus className="w-3.5 h-3.5" />
                        Product Photos ({editingForm.photos.length}/{MAX_PRODUCT_PHOTOS})
                      </p>
                      <p className="text-[11px] text-[#6B555B] mt-0.5">
                        Upload multiple photos directly from computer or mobile. Saved permanently in cloud storage; the first photo is shown as the cover.
                      </p>
                    </div>
                    <label
                      className={`inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#2D2226] text-xs font-medium text-[#2D2226] hover:bg-[#F5EDE8] ${
                        photoProcessing || editingForm.photos.length >= MAX_PRODUCT_PHOTOS
                          ? 'opacity-50 cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {photoProcessing ? 'Processing...' : 'Upload Photo(s)'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        disabled={photoProcessing || editingForm.photos.length >= MAX_PRODUCT_PHOTOS}
                        onChange={handleAddPhotosUpload}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {loadingEditPhotos ? (
                    <p className="text-xs text-[#6B555B]">Loading saved product photos...</p>
                  ) : editingForm.photos.length === 0 ? (
                    <div className="border border-dashed border-[#D9BFC6] bg-white p-6 text-center text-xs text-[#6B555B]">
                      No photos added yet. Upload one or more photos (JPG, PNG, WebP) or paste an image URL below.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                      {editingForm.photos.map((photo, idx) => (
                        <div
                          key={photo.id}
                          className={`bg-white border p-1.5 space-y-1.5 ${
                            idx === 0 ? 'border-[#A94B65]' : 'border-[#E6D3D8]'
                          }`}
                        >
                          <div className="relative aspect-square bg-[#F5EDE8] overflow-hidden">
                            <img
                              src={photo.url}
                              alt={`Product preview ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                            {idx === 0 && (
                              <span className="absolute top-1 left-1 px-1.5 py-0.5 bg-[#A94B65] text-white text-[9px] uppercase tracking-wider font-medium">
                                Cover
                              </span>
                            )}
                          </div>
                          <div className="flex flex-col gap-1">
                            {idx !== 0 && (
                              <button
                                type="button"
                                onClick={() => handleSetPrimaryPhoto(photo.id)}
                                className="inline-flex items-center justify-center gap-1 px-1.5 py-1 border border-[#E6D3D8] text-[10px] text-[#2D2226] hover:bg-[#F5EDE8] cursor-pointer"
                              >
                                <Star className="w-2.5 h-2.5 text-[#A94B65]" />
                                Set Cover
                              </button>
                            )}
                            <label className="inline-flex items-center justify-center gap-1 px-1.5 py-1 border border-[#E6D3D8] text-[10px] text-[#2D2226] hover:bg-[#F5EDE8] cursor-pointer">
                              <Upload className="w-2.5 h-2.5" />
                              Replace
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                disabled={photoProcessing}
                                onChange={(e) => handleReplacePhotoUpload(photo.id, e)}
                                className="hidden"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => handleDeletePhoto(photo.id)}
                              className="inline-flex items-center justify-center gap-1 px-1.5 py-1 border border-[#F5C6CE] bg-[#FFF1F2] text-[10px] text-[#8D3A51] hover:opacity-90 cursor-pointer"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Or paste an image URL (https://... or /products/...)"
                      value={newPhotoUrlInput}
                      onChange={(e) => setNewPhotoUrlInput(e.target.value)}
                      className="flex-1 min-w-[220px] px-3 py-2 border border-[#E6D3D8] bg-white text-xs font-mono"
                    />
                    <button
                      type="button"
                      disabled={editingForm.photos.length >= MAX_PRODUCT_PHOTOS}
                      onClick={handleAddPhotoByUrl}
                      className="px-3.5 py-2 border border-[#E6D3D8] bg-white text-xs font-medium text-[#2D2226] hover:bg-[#F5EDE8] disabled:opacity-50 cursor-pointer"
                    >
                      Add URL
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6 text-xs text-[#2D2226]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingForm.manualOutOfStock}
                      onChange={(e) =>
                        setEditingForm({ ...editingForm, manualOutOfStock: e.target.checked })
                      }
                      className="accent-[#A94B65]"
                    />
                    Manually mark OUT OF STOCK
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingForm.isNewArrival}
                      onChange={(e) =>
                        setEditingForm({ ...editingForm, isNewArrival: e.target.checked })
                      }
                      className="accent-[#A94B65]"
                    />
                    New Arrival
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingForm.isBestSeller}
                      onChange={(e) =>
                        setEditingForm({ ...editingForm, isBestSeller: e.target.checked })
                      }
                      className="accent-[#A94B65]"
                    />
                    Best Seller
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingForm.isDemo}
                      onChange={(e) => setEditingForm({ ...editingForm, isDemo: e.target.checked })}
                      className="accent-[#A94B65]"
                    />
                    Mark as Demo Sample
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingForm.isActive}
                      onChange={(e) =>
                        setEditingForm({ ...editingForm, isActive: e.target.checked })
                      }
                      className="accent-[#A94B65]"
                    />
                    Visible in Storefront
                  </label>
                </div>
                {Number(editingForm.stock) === 0 && (
                  <p className="text-xs text-[#8D3A51] bg-[#FFF1F2] border border-[#F5C6CE] px-3 py-2">
                    Stock is 0 — this product will automatically display as <strong>OUT OF STOCK</strong> on the website until stock is replenished.
                  </p>
                )}

                <button
                  type="submit"
                  disabled={saving || photoProcessing}
                  className="px-6 py-2.5 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Product'}
                </button>
              </form>
            )}

            <div className="bg-white border border-[#E6D3D8] overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EDE8] text-xs text-[#6B555B] border-b border-[#E6D3D8]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Product</th>
                    <th className="py-3 px-4 font-medium">Category</th>
                    <th className="py-3 px-4 font-medium text-right">Price</th>
                    <th className="py-3 px-4 font-medium text-right">Stock Qty</th>
                    <th className="py-3 px-4 font-medium">Availability</th>
                    <th className="py-3 px-4 font-medium">Visibility</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E3E7]">
                  {products.map((p) => {
                    const inStock = isProductInStock(p);
                    const draftValue = stockDrafts[p.id];
                    const hasStockChange =
                      draftValue !== undefined && Number(draftValue) !== p.stock;
                    return (
                      <tr key={p.id} className="hover:bg-[#FCF9F7]">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-[#F5EDE8] shrink-0 overflow-hidden">
                              <SmartImage
                                src={p.imageUrl}
                                alt={p.name}
                                objectPosition={p.imagePosition}
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="font-medium text-[#2D2226] truncate max-w-[200px]">
                                {p.name}
                              </p>
                              <div className="flex items-center gap-2 text-[11px] font-mono text-[#6B555B]">
                                <span>{p.sku}</span>
                                {(p.galleryCount || 0) > 1 && (
                                  <span className="font-sans text-[#A94B65]">
                                    · {p.galleryCount} photos
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 capitalize text-xs text-[#6B555B]">
                          {p.category.replace(/-/g, ' ')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {formatInr(p.priceInr)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {p.fromFirestore ? (
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                max={100000}
                                aria-label={`Stock quantity for ${p.name}`}
                                value={draftValue ?? String(p.stock)}
                                onChange={(e) =>
                                  setStockDrafts((prev) => ({
                                    ...prev,
                                    [p.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleInlineStockSave(p);
                                  }
                                }}
                                className={`w-16 px-2 py-1 border text-xs text-right font-mono tabular-nums bg-[#FCF9F7] ${
                                  p.stock <= 5
                                    ? 'border-[#E6A6B4] text-[#8D3A51] font-medium'
                                    : 'border-[#E6D3D8] text-[#2D2226]'
                                }`}
                              />
                              {hasStockChange && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleInlineStockSave(p)}
                                  className="px-2 py-1 bg-[#A94B65] text-white text-[10px] font-medium hover:bg-[#8D3A51] disabled:opacity-50 cursor-pointer"
                                >
                                  Save
                                </button>
                              )}
                            </div>
                          ) : (
                            <span
                              className={`font-mono tabular-nums ${
                                p.stock <= 5 ? 'text-[#A94B65] font-medium' : 'text-[#2D2226]'
                              }`}
                            >
                              {p.stock}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          {p.fromFirestore ? (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleToggleStockStatus(p)}
                              title={
                                inStock
                                  ? 'Click to manually mark Out of Stock'
                                  : p.stock <= 0
                                    ? 'Stock is 0 — increase stock above 0 to restore In Stock'
                                    : 'Click to mark In Stock'
                              }
                              className={`px-2 py-0.5 text-[10px] tracking-[0.06em] uppercase font-medium border cursor-pointer disabled:opacity-50 ${
                                inStock
                                  ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                                  : 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51]'
                              }`}
                            >
                              {inStock ? 'IN STOCK' : 'OUT OF STOCK'}
                            </button>
                          ) : (
                            <span
                              className={`px-2 py-0.5 text-[10px] tracking-[0.06em] uppercase font-medium border ${
                                inStock
                                  ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                                  : 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51]'
                              }`}
                            >
                              {inStock ? 'IN STOCK' : 'OUT OF STOCK'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          {p.fromFirestore ? (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleToggleProductActive(p)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium border cursor-pointer disabled:opacity-50 ${
                                p.isActive
                                  ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                                  : 'bg-[#F8E9EC] border-[#E6D3D8] text-[#8D3A51]'
                              }`}
                            >
                              {p.isActive ? (
                                <>
                                  <Eye className="w-3 h-3" />
                                  Enabled
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3 h-3" />
                                  Disabled
                                </>
                              )}
                            </button>
                          ) : (
                            <span className="text-[#6B555B]">Catalog Preview</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void handleOpenEditProduct(p)}
                            aria-label={`Edit ${p.name}`}
                            className="p-1.5 text-[#5A464C] hover:text-[#A94B65] cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p)}
                            aria-label={`Delete ${p.name}`}
                            className="p-1.5 text-[#5A464C] hover:text-[#8D3A51] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2B: CATEGORIES */}
        {tab === 'categories' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-[#6B555B]">
                Manage storefront categories. Changes sync live to the Home page, Collection filters, and Product Editor.
              </p>
              <button
                type="button"
                onClick={() =>
                  setCategoryForm({
                    slug: '',
                    name: '',
                    description: '',
                    sortOrder: String((categories.length + 1) * 10),
                    isEdit: false,
                  })
                }
                className="inline-flex items-center gap-2 px-5 py-2 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Category
              </button>
            </div>

            {categoryForm && (
              <form
                onSubmit={handleSaveCategory}
                className="bg-white border border-[#E6D3D8] p-6 space-y-4 max-w-2xl"
              >
                <div className="flex items-center justify-between pb-2 border-b border-[#E6D3D8]">
                  <h2 className="font-serif text-xl font-medium">
                    {categoryForm.isEdit ? 'Edit Category' : 'New Category'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setCategoryForm(null)}
                    className="text-xs text-[#6B555B] hover:text-[#2D2226] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <input
                    type="text"
                    required
                    readOnly={categoryForm.isEdit}
                    placeholder="slug (e.g. anklets)"
                    value={categoryForm.slug}
                    onChange={(e) => setCategoryForm({ ...categoryForm, slug: e.target.value })}
                    className="px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono read-only:opacity-70"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Category Name"
                    value={categoryForm.name}
                    onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                    className="px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm"
                  />
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    placeholder="Sort Order"
                    value={categoryForm.sortOrder}
                    onChange={(e) => setCategoryForm({ ...categoryForm, sortOrder: e.target.value })}
                    className="px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono"
                  />
                </div>
                <input
                  type="text"
                  maxLength={400}
                  placeholder="Short description"
                  value={categoryForm.description}
                  onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Category'}
                </button>
              </form>
            )}

            <div className="bg-white border border-[#E6D3D8] overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EDE8] text-xs text-[#6B555B] border-b border-[#E6D3D8]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Name</th>
                    <th className="py-3 px-4 font-medium">Slug</th>
                    <th className="py-3 px-4 font-medium">Description</th>
                    <th className="py-3 px-4 font-medium text-right">Products</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E3E7]">
                  {categories
                    .filter((c) => !c.isVirtual)
                    .map((cat) => {
                      const count = products.filter(
                        (p) => p.category === cat.slug || p.collections.includes(cat.slug)
                      ).length;
                      return (
                        <tr key={cat.slug} className="hover:bg-[#FCF9F7]">
                          <td className="py-3 px-4 font-medium text-[#2D2226]">{cat.name}</td>
                          <td className="py-3 px-4 font-mono text-xs text-[#6B555B]">{cat.slug}</td>
                          <td className="py-3 px-4 text-xs text-[#6B555B] max-w-sm truncate">
                            {cat.description}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">{count}</td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                setCategoryForm({
                                  slug: cat.slug,
                                  name: cat.name,
                                  description: cat.description,
                                  sortOrder: String(cat.sortOrder ?? 10),
                                  isEdit: true,
                                })
                              }
                              aria-label={`Edit ${cat.name}`}
                              className="p-1.5 text-[#5A464C] hover:text-[#A94B65] cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            {cat.fromFirestore && (
                              <button
                                type="button"
                                onClick={() => handleDeleteCategory(cat)}
                                aria-label={`Delete ${cat.name}`}
                                className="p-1.5 text-[#5A464C] hover:text-[#8D3A51] cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: ORDERS */}
        {tab === 'orders' && (
          <div className="space-y-4">
            {integrationsStatus &&
              (!integrationsStatus.email.configured || integrationsStatus.email.usingTestSender) && (
              <div className="p-4 bg-[#FBF6EB] border border-[#E6D6B8] text-xs text-[#6B5E42] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#8D6E2E] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-medium text-[#2D2226]">
                      {integrationsStatus.email.configured
                        ? 'Admin Notice: Resend is using test sender (onboarding@resend.dev)'
                        : 'Admin Warning: Order confirmation email is incomplete'}
                    </p>
                    <p className="leading-relaxed">
                      {integrationsStatus.email.configured
                        ? 'Emails to real customer addresses require verifying your sender domain in Resend and setting RESEND_USE_CUSTOM_FROM=true. Orders still save safely and can be retried after verification.'
                        : 'Email (Resend) needs RESEND_API_KEY and ORDER_FROM_EMAIL. Orders still save safely and customers do not see this warning.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('notifications')}
                  className="px-3 py-1.5 border border-[#8D6E2E] text-[#6B5E42] font-medium hover:bg-white cursor-pointer shrink-0 self-start sm:self-center"
                >
                  View Integrations
                </button>
              </div>
            )}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E6D3D8] px-4 py-3">
            <div className="text-xs text-[#6B555B]">
              <span className="font-medium text-[#2D2226]">{orders.length}</span> active website order{orders.length === 1 ? '' : 's'} shown
              <span className="hidden sm:inline"> · Google Sheets <span className="font-mono">Sheet1</span> and <span className="font-mono">Contact Messages</span> are never modified here.</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadOrders()}
                disabled={ordersLoading || clearingOrders}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#E6D3D8] text-xs font-medium text-[#2D2226] hover:bg-[#FCF9F7] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
                Refresh Orders
              </button>
              <button
                type="button"
                onClick={() => {
                  setClearOrdersError(null);
                  setSelectedClearOrderIds([]);
                  setClearOrdersConfirmText('');
                  setClearOrdersOpen(true);
                }}
                disabled={clearingOrders || ordersLoading || orders.length === 0}
                title={
                  orders.length === 0
                    ? 'No active website orders to clear'
                    : 'Select and clear active test orders from the website database'
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D497A6] bg-[#FFF4F6] text-xs font-medium text-[#8D3A51] hover:bg-[#F8E9EC] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {orders.length > 0 ? `Clear Orders (${orders.length})` : 'Clear Orders'}
              </button>
            </div>
          </div>

          {clearOrdersOpen && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
              role="dialog"
              aria-modal="true"
              aria-label="Clear active website orders"
            >
              <div className="w-full max-w-2xl bg-white border border-[#E6D3D8] shadow-xl max-h-[90vh] flex flex-col">
                <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#E6D3D8] bg-[#FCF9F7]">
                  <div>
                    <h3 className="font-serif text-xl font-medium text-[#2D2226]">
                      Clear Active Website Orders
                    </h3>
                    <p className="text-xs text-[#6B555B] mt-1">
                      Select only the test orders you want to remove from the website database and Admin Dashboard.
                      Google Sheets <span className="font-mono">Sheet1</span>, headers, <span className="font-mono">Contact Messages</span>, and customer saved addresses are untouched.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={clearingOrders}
                    onClick={() => setClearOrdersOpen(false)}
                    aria-label="Close clear orders dialog"
                    className="p-1 text-[#6B555B] hover:text-[#2D2226] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="px-5 py-3 border-b border-[#F0E3E7] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#5A464C]">
                    Selected: <strong className="text-[#2D2226]">{selectedClearOrderIds.length}</strong> of {orders.length} order{orders.length === 1 ? '' : 's'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedClearOrderIds(orders.map((o) => o.id))}
                      className="px-2.5 py-1 border border-[#E6D3D8] text-[#2D2226] hover:bg-[#FCF9F7] cursor-pointer"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedClearOrderIds([])}
                      className="px-2.5 py-1 border border-[#E6D3D8] text-[#6B555B] hover:bg-[#FCF9F7] cursor-pointer"
                    >
                      Clear Selection
                    </button>
                  </div>
                </div>

                <div className="overflow-y-auto px-5 py-3 divide-y divide-[#F0E3E7] flex-1 min-h-0">
                  {orders.map((o) => {
                    const checked = selectedClearOrderIds.includes(o.id);
                    return (
                      <label
                        key={o.id}
                        className="flex items-start gap-3 py-2.5 text-xs cursor-pointer hover:bg-[#FCF9F7] px-2 -mx-2"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedClearOrderIds((prev) =>
                                prev.includes(o.id) ? prev : [...prev, o.id]
                              );
                            } else {
                              setSelectedClearOrderIds((prev) =>
                                prev.filter((id) => id !== o.id)
                              );
                            }
                          }}
                          className="mt-0.5 accent-[#A94B65]"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-[#2D2226] flex flex-wrap items-center gap-2">
                            <span className="font-mono">{o.orderCode}</span>
                            <span className="font-normal text-[#6B555B]">· {o.customerName}</span>
                            {o.createdAtText && (
                              <span className="font-normal text-[11px] text-[#7D656C]">({o.createdAtText})</span>
                            )}
                          </p>
                          <p className="text-[11px] text-[#6B555B] truncate">
                            {o.email} · {o.mobile} · {formatInr(o.totalInr)} · {ORDER_STATUS_LABELS[o.status] || o.status}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="px-5 py-4 border-t border-[#E6D3D8] bg-[#FCF9F7] space-y-3">
                  {clearOrdersError && (
                    <div className="p-3 bg-[#FFF1F2] border border-[#D497A6] text-[11px] text-[#8D3A51] font-medium">
                      {clearOrdersError}
                    </div>
                  )}
                  <div className="p-3 bg-[#FFF4F6] border border-[#F0D3DA] text-[11px] text-[#8D3A51]">
                    This permanently deletes only the checked orders from the active website database (plus their line items, tracking snapshots, and linked UTR claim locks). Verify no real customer order is selected before continuing.
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#2D2226] mb-1">
                      Type <span className="font-mono">CLEAR</span> to confirm deletion
                    </label>
                    <input
                      type="text"
                      value={clearOrdersConfirmText}
                      onChange={(e) => {
                        setClearOrdersConfirmText(e.target.value);
                        if (clearOrdersError) setClearOrdersError(null);
                      }}
                      placeholder="CLEAR"
                      className="w-full px-3 py-2 border border-[#E6D3D8] bg-white text-xs font-mono focus:outline-none focus:border-[#A94B65]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={clearingOrders}
                      onClick={() => {
                        setClearOrdersError(null);
                        setClearOrdersOpen(false);
                      }}
                      className="px-4 py-2 border border-[#E6D3D8] bg-white text-xs font-medium text-[#2D2226] hover:bg-[#F5EDE8] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={
                        clearingOrders ||
                        selectedClearOrderIds.length === 0 ||
                        clearOrdersConfirmText.trim().toUpperCase() !== 'CLEAR'
                      }
                      onClick={async () => {
                        const targets = orders.filter((o) =>
                          selectedClearOrderIds.includes(o.id)
                        );
                        if (targets.length === 0) return;
                        setClearingOrders(true);
                        setClearOrdersError(null);
                        const succeededIds: string[] = [];
                        const failedDetails: string[] = [];

                        for (const order of targets) {
                          try {
                            // 1. Best-effort delete order line items first
                            try {
                              const itemsSnap = await getDocs(
                                query(collection(db, 'orders', order.id, 'items'), limit(100))
                              );
                              for (const itemDoc of itemsSnap.docs) {
                                try {
                                  await deleteDoc(itemDoc.ref);
                                } catch (itemErr) {
                                  console.warn('Could not delete order item:', itemDoc.id, itemErr);
                                }
                              }
                            } catch (itemsListErr) {
                              console.warn('Could not list order items for cleanup:', order.id, itemsListErr);
                            }

                            // 2. Authoritative delete of the active order document itself
                            await deleteDoc(doc(db, 'orders', order.id));
                            succeededIds.push(order.id);

                            // 3. Independent best-effort cleanup of tracking snapshots (current & legacy formats)
                            const candidateKeys = new Set<string>();
                            if (order.trackingKey && /^[a-f0-9]{64}$/.test(order.trackingKey)) {
                              candidateKeys.add(order.trackingKey);
                            }
                            if (order.orderCode) {
                              try {
                                const codeKey = await computeOrderIdTrackingKey(order.orderCode);
                                if (/^[a-f0-9]{64}$/.test(codeKey)) candidateKeys.add(codeKey);
                              } catch {
                                // Ignore hash generation error
                              }
                              if (order.mobile) {
                                try {
                                  const legacyKey = await computeTrackingKey(order.orderCode, order.mobile);
                                  if (/^[a-f0-9]{64}$/.test(legacyKey)) candidateKeys.add(legacyKey);
                                } catch {
                                  // Ignore hash generation error
                                }
                              }
                            }
                            for (const tk of candidateKeys) {
                              try {
                                await deleteDoc(doc(db, 'order_tracking', tk));
                              } catch (trackErr) {
                                console.warn('Optional tracking snapshot cleanup skipped:', tk, trackErr);
                              }
                            }

                            // 4. Independent best-effort cleanup of linked UTR uniqueness claim
                            if (order.upiUtr && /^[A-Z0-9]{8,22}$/.test(order.upiUtr)) {
                              try {
                                await deleteDoc(doc(db, 'upi_claims', order.upiUtr));
                              } catch (utrErr) {
                                console.warn('Optional UTR claim cleanup skipped:', order.upiUtr, utrErr);
                              }
                            }
                          } catch (err) {
                            const msg = err instanceof Error ? err.message : String(err);
                            console.error('Failed to delete order:', order.id, order.orderCode, err);
                            failedDetails.push(`${order.orderCode}: ${msg}`);
                          }
                        }

                        if (succeededIds.length > 0) {
                          setOrders((prev) =>
                            prev.filter((o) => !succeededIds.includes(o.id))
                          );
                          setOrderItemsMap((prev) => {
                            const next = { ...prev };
                            succeededIds.forEach((id) => {
                              delete next[id];
                            });
                            return next;
                          });
                          setOrderPaymentsMap((prev) => {
                            const next = { ...prev };
                            succeededIds.forEach((id) => {
                              delete next[id];
                            });
                            return next;
                          });
                          if (expandedOrderId && succeededIds.includes(expandedOrderId)) {
                            setExpandedOrderId(null);
                          }
                        }

                        // Refresh directly from Firestore to verify actual remaining active orders
                        let remainingCount: number | null = null;
                        try {
                          const verifySnap = await getDocs(query(collection(db, 'orders'), limit(200)));
                          remainingCount = verifySnap.size;
                        } catch {
                          // Fall back to loadOrders below
                        }
                        await loadOrders();

                        setClearingOrders(false);

                        if (failedDetails.length > 0) {
                          setSelectedClearOrderIds((prev) =>
                            prev.filter((id) => !succeededIds.includes(id))
                          );
                          setClearOrdersError(
                            `Deleted ${succeededIds.length} of ${targets.length} order(s). ${failedDetails.length} failed — ${failedDetails[0]}`
                          );
                          showToast(
                            `Cleared ${succeededIds.length} order(s), but ${failedDetails.length} could not be deleted.`
                          );
                          return;
                        }

                        setClearOrdersOpen(false);
                        setSelectedClearOrderIds([]);
                        setClearOrdersConfirmText('');
                        setClearOrdersError(null);
                        showToast(
                          remainingCount === 0
                            ? `Cleared ${succeededIds.length} order${succeededIds.length === 1 ? '' : 's'}. Active website Orders is now empty (0 orders). Google Sheets Sheet1 and Contact Messages were untouched.`
                            : `Cleared ${succeededIds.length} order${succeededIds.length === 1 ? '' : 's'}. ${remainingCount ?? 'Some'} active order(s) remain. Google Sheets Sheet1 and Contact Messages were untouched.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#8D3A51] text-white text-xs font-medium hover:bg-[#6E2B3E] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {clearingOrders
                        ? 'Clearing Orders...'
                        : `Delete ${selectedClearOrderIds.length} Selected Order${selectedClearOrderIds.length === 1 ? '' : 's'}`}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="bg-white border border-[#E6D3D8] overflow-x-auto">
            {ordersLoading ? (
              <div className="p-10 text-center text-sm text-[#6B555B]">Loading orders...</div>
            ) : ordersError ? (
              <div className="p-10 text-center space-y-3">
                <AlertTriangle className="w-7 h-7 text-[#8D3A51] mx-auto" />
                <p className="text-sm text-[#2D2226] font-medium">{ordersError}</p>
                <button
                  type="button"
                  onClick={() => void loadOrders()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 border border-[#A94B65] text-xs font-medium text-[#8D3A51] hover:bg-[#FFF4F6] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Loading Orders
                </button>
              </div>
            ) : orders.length === 0 ? (
              <div className="p-12 text-center">
                <Package className="w-8 h-8 text-[#D9BFC6] mx-auto mb-3" />
                <p className="font-serif text-xl text-[#2D2226]">No orders yet</p>
                <p className="text-xs text-[#6B555B] mt-1">
                  Customer checkout enquiries and confirmed orders will appear here.
                </p>
              </div>
            ) : (
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EDE8] text-xs text-[#6B555B] border-b border-[#E6D3D8]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Order</th>
                    <th className="py-3 px-4 font-medium">Customer</th>
                    <th className="py-3 px-4 font-medium">Full Delivery Address</th>
                    <th className="py-3 px-4 font-medium text-right">Total</th>
                    <th className="py-3 px-4 font-medium">Payment</th>
                    <th className="py-3 px-4 font-medium">Status Action</th>
                    <th className="py-3 px-4 font-medium text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E3E7]">
                  {orders.map((order) => {
                    const isExpanded = expandedOrderId === order.id;
                    const items = orderItemsMap[order.id] || [];
                    const paymentRec = orderPaymentsMap[order.id];
                    const selectValue: OrderStatus =
                      order.status === 'awaiting_payment' ? 'pending_payment' : order.status;
                    const fullAddr = [
                      order.houseAddress,
                      order.street,
                      order.addressLine,
                      order.landmark ? `Landmark: ${order.landmark}` : '',
                    ]
                      .filter(Boolean)
                      .join(', ');
                    const paymentLabel =
                      PAYMENT_STATUS_LABELS[order.paymentStatus] || 'Payment Pending';
                    const paymentTone =
                      order.paymentStatus === 'paid_verified'
                        ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                        : order.paymentStatus === 'verification_pending'
                          ? 'bg-[#FBF6EB] border-[#E6D6B8] text-[#8D6E2E]'
                          : order.paymentStatus === 'failed'
                            ? 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51]'
                            : 'bg-[#F8E9EC] border-[#E6D3D8] text-[#8D3A51]';
                    const methodLabel =
                      PAYMENT_METHOD_LABELS[(order.paymentMethod || 'upi') as PaymentMethod] || 'UPI';
                    const appLabel =
                      order.paymentMethod === 'cod'
                        ? 'Cash on Delivery'
                        : order.paymentMethod === 'gpay'
                          ? 'GPay'
                          : UPI_APP_OPTIONS.find((a) => a.key === (paymentRec?.upiApp || order.upiApp))
                              ?.label ||
                            paymentRec?.upiApp ||
                            order.upiApp ||
                            'UPI';

                    return (
                      <Fragment key={order.id}>
                        <tr className="hover:bg-[#FCF9F7]">
                          <td className="py-3 px-4">
                            <p className="font-mono text-xs text-[#2D2226]">{order.orderCode}</p>
                            {order.createdAtText && (
                              <p className="text-[11px] text-[#6B555B]">{order.createdAtText}</p>
                            )}
                            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                              <p
                                className={`text-[10px] font-medium ${
                                  order.emailNotificationStatus === 'sent'
                                    ? 'text-[#2D6A4F]'
                                    : order.emailNotificationStatus === 'failed' ||
                                        order.emailNotificationStatus === 'not_configured'
                                      ? 'text-[#8D3A51]'
                                      : 'text-[#8D6E2E]'
                                }`}
                              >
                                Email:{' '}
                                {order.emailNotificationStatus === 'sent'
                                  ? 'Sent'
                                  : order.emailNotificationStatus === 'failed' ||
                                      order.emailNotificationStatus === 'not_configured'
                                    ? 'Failed'
                                    : 'Pending'}
                              </p>
                              {order.emailNotificationStatus !== 'sent' && (
                                <button
                                  type="button"
                                  disabled={retryingEmailOrderId === order.id}
                                  onClick={() => void handleRetryConfirmationEmail(order)}
                                  className="text-[10px] font-medium text-[#A94B65] underline hover:text-[#2D2226] disabled:opacity-50 cursor-pointer"
                                >
                                  {retryingEmailOrderId === order.id ? 'Sending...' : 'Retry'}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-medium text-[#2D2226]">{order.customerName}</p>
                            <p className="text-xs text-[#6B555B] font-mono">{order.mobile}</p>
                            {order.email && (
                              <p className="text-[11px] text-[#5A464C] break-all mt-0.5">
                                {order.email}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs text-[#6B555B] max-w-[240px]">
                            <p className="text-[#4A383E] leading-relaxed">
                              {buildFullAddress({
                                houseAddress: order.houseAddress,
                                street: order.street,
                                addressLine: order.addressLine,
                                landmark: order.landmark,
                                city: order.city,
                                district: order.district,
                                pincode: order.pincode,
                              }) || fullAddr}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {formatInr(order.totalInr)}
                          </td>
                          <td className="py-3 px-4 text-xs space-y-1">
                            <p className="text-[11px] font-medium text-[#2D2226]">{methodLabel}</p>
                            <span
                              className={`inline-block px-2 py-0.5 text-[11px] font-medium border ${paymentTone}`}
                            >
                              {paymentLabel}
                            </span>
                            {(order.paymentTransactionId || order.upiUtr) && (
                              <p className="text-[11px] font-mono text-[#6B555B]">
                                UTR: {order.paymentTransactionId || order.upiUtr}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <select
                              value={selectValue}
                              disabled={saving}
                              onChange={(e) =>
                                handleUpdateOrderStatus(order, e.target.value as OrderStatus)
                              }
                              aria-label={`Update status for ${order.orderCode}`}
                              className="border border-[#E6D3D8] bg-[#FCF9F7] px-2 py-1 text-xs cursor-pointer"
                            >
                              <option value="pending_payment">
                                {ORDER_STATUS_LABELS.pending_payment}
                              </option>
                              <option value="verification_pending">
                                {ORDER_STATUS_LABELS.verification_pending}
                              </option>
                              <option value="confirmed">{ORDER_STATUS_LABELS.confirmed}</option>
                              <option value="processing">{ORDER_STATUS_LABELS.processing}</option>
                              <option value="packed">{ORDER_STATUS_LABELS.packed}</option>
                              <option value="shipped">{ORDER_STATUS_LABELS.shipped}</option>
                              <option value="out_for_delivery">
                                {ORDER_STATUS_LABELS.out_for_delivery}
                              </option>
                              <option value="delivered">{ORDER_STATUS_LABELS.delivered}</option>
                              <option value="cancelled">{ORDER_STATUS_LABELS.cancelled}</option>
                            </select>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleToggleOrderDetails(order.id)}
                              className="text-xs font-medium text-[#A94B65] hover:underline cursor-pointer"
                            >
                              {isExpanded ? 'Hide Details' : 'View Details'}
                            </button>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr key={`${order.id}-details`} className="bg-[#FCF9F7]">
                            <td colSpan={7} className="p-5 border-t border-[#F0E3E7]">
                              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
                                <div className="space-y-1.5">
                                  <p className="uppercase tracking-[0.1em] text-[#8D3A51] font-medium">
                                    Complete Delivery Address
                                  </p>
                                  <p className="text-[#2D2226] font-medium">
                                    {order.customerName} · {order.mobile}
                                  </p>
                                  <p className="text-[#5A464C]">{order.email}</p>
                                  <p className="text-[#5A464C] leading-relaxed">{fullAddr}</p>
                                  <p className="text-[#2D2226] font-medium">
                                    {order.city}, {order.district}, Tamil Nadu - {order.pincode}
                                  </p>
                                  {order.serviceabilityNote && (
                                    <p className="text-[#8D3A51]">{order.serviceabilityNote}</p>
                                  )}
                                  {order.notes && (
                                    <p className="text-[#6B555B] pt-1">
                                      <strong className="text-[#2D2226]">Order Notes:</strong>{' '}
                                      {order.notes}
                                    </p>
                                  )}
                                </div>

                                <div className="space-y-2">
                                  <p className="uppercase tracking-[0.1em] text-[#8D3A51] font-medium">
                                    Products &amp; Totals
                                  </p>
                                  {itemsLoadingId === order.id ? (
                                    <p className="text-[#6B555B]">Loading items...</p>
                                  ) : items.length === 0 ? (
                                    <p className="text-[#6B555B]">
                                      No line item documents found for this order.
                                    </p>
                                  ) : (
                                    <ul className="divide-y divide-[#F0E3E7] border border-[#E6D3D8] bg-white">
                                      {items.map((item) => (
                                        <li
                                          key={`${item.productId}_${item.sku}`}
                                          className="p-2.5 flex items-center justify-between gap-3"
                                        >
                                          <div className="min-w-0">
                                            <p className="font-medium text-[#2D2226] truncate">
                                              {item.name}
                                            </p>
                                            <p className="text-[#6B555B] font-mono">
                                              {item.sku} · Qty {item.quantity} ×{' '}
                                              {formatInr(item.unitPriceInr)}
                                            </p>
                                          </div>
                                          <span className="font-mono tabular-nums text-[#2D2226]">
                                            {formatInr(item.lineTotalInr)}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                  <div className="pt-2 space-y-1 font-mono tabular-nums">
                                    <div className="flex justify-between text-[#6B555B]">
                                      <span>Subtotal</span>
                                      <span>{formatInr(order.subtotalInr)}</span>
                                    </div>
                                    {(order.discountInr || 0) > 0 && (
                                      <div className="flex justify-between text-[#2D6A4F]">
                                        <span>Discount</span>
                                        <span>−{formatInr(order.discountInr || 0)}</span>
                                      </div>
                                    )}
                                    <div className="flex justify-between text-[#6B555B]">
                                      <span>Delivery</span>
                                      <span>{formatInr(order.deliveryChargeInr)}</span>
                                    </div>
                                    <div className="flex justify-between font-medium text-[#2D2226] border-t border-[#E6D3D8] pt-1">
                                      <span>Total</span>
                                      <span>{formatInr(order.totalInr)}</span>
                                    </div>
                                  </div>
                                </div>

                                {/* Payment Details & Verification Panel */}
                                <div className="bg-white border border-[#E6D3D8] p-4 space-y-3">
                                  <p className="uppercase tracking-[0.1em] text-[#8D3A51] font-medium">
                                    Payment Details &amp; Verification
                                  </p>
                                  {itemsLoadingId === order.id ? (
                                    <p className="text-[#6B555B]">Loading payment record...</p>
                                  ) : !paymentRec ? (
                                    <p className="text-[#6B555B]">No payment record attached yet.</p>
                                  ) : (
                                    <>
                                      <div className="space-y-1">
                                        <p className="text-[#5A464C]">
                                          Method: <strong className="text-[#2D2226]">{appLabel}</strong>
                                        </p>
                                        <p className="text-[#5A464C]">
                                          Expected Amount:{' '}
                                          <strong className="font-mono text-[#2D2226]">
                                            {formatInr(paymentRec.amountInr)}
                                          </strong>
                                        </p>
                                        <p className="text-[#5A464C]">
                                          UTR / Ref:{' '}
                                          <strong className="font-mono text-[#2D2226]">
                                            {paymentRec.utrNumber || 'Not submitted yet'}
                                          </strong>
                                        </p>
                                        {paymentRec.submittedAtText && (
                                          <p className="text-[#6B555B]">
                                            Submitted: {paymentRec.submittedAtText}
                                          </p>
                                        )}
                                        {paymentRec.customerNote && (
                                          <p className="text-[#5A464C]">
                                            Customer Note: {paymentRec.customerNote}
                                          </p>
                                        )}
                                      </div>

                                      {paymentRec.screenshotUrl && (
                                        <div className="space-y-1">
                                          <p className="text-[11px] text-[#6B555B]">
                                            Uploaded Screenshot (click to enlarge):
                                          </p>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setLightboxImage({
                                                src: paymentRec.screenshotUrl || '',
                                                title: `${order.orderCode} — UTR ${paymentRec.utrNumber || ''}`,
                                              })
                                            }
                                            className="block w-full border border-[#E6D3D8] overflow-hidden cursor-pointer hover:opacity-90"
                                          >
                                            <img
                                              src={paymentRec.screenshotUrl}
                                              alt={`Payment screenshot for ${order.orderCode}`}
                                              className="w-full max-h-36 object-cover"
                                            />
                                          </button>
                                        </div>
                                      )}

                                      {paymentRec.status === 'verified' ? (
                                        <div className="p-2.5 bg-[#F2F8F5] border border-[#C6E0D3] text-[#2D6A4F] space-y-0.5">
                                          <p className="font-medium flex items-center gap-1.5">
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            Manually Verified &amp; Paid
                                          </p>
                                          {paymentRec.verifiedBy && (
                                            <p className="text-[11px]">By: {paymentRec.verifiedBy}</p>
                                          )}
                                          {paymentRec.verifiedAtText && (
                                            <p className="text-[11px]">{paymentRec.verifiedAtText}</p>
                                          )}
                                        </div>
                                      ) : paymentRec.utrNumber || order.paymentMethod === 'cod' || order.paymentMethod === 'gpay' ? (
                                        <div className="space-y-2.5 pt-2 border-t border-[#F0E3E7]">
                                          {!paymentRec.utrNumber && order.paymentMethod === 'gpay' && (
                                            <p className="text-[11px] text-[#8D6E2E] bg-[#FBF6EB] border border-[#E6D6B8] p-2 flex items-center gap-1.5">
                                              <Clock className="w-3.5 h-3.5 shrink-0" />
                                              Customer has not submitted a UTR yet. Verify receipt in your GPay/bank app before confirming.
                                            </p>
                                          )}
                                          {order.paymentMethod === 'cod' && (
                                            <p className="text-[11px] text-[#5A464C] bg-[#F8E9EC] border border-[#E6D3D8] p-2">
                                              Cash on Delivery — mark Paid only after cash is collected.
                                            </p>
                                          )}
                                          <input
                                            type="text"
                                            maxLength={300}
                                            placeholder="Optional admin verification note"
                                            value={adminNotesMap[order.id] || ''}
                                            onChange={(e) =>
                                              setAdminNotesMap((prev) => ({
                                                ...prev,
                                                [order.id]: e.target.value,
                                              }))
                                            }
                                            className="w-full px-2.5 py-1.5 border border-[#E6D3D8] bg-[#FCF9F7] text-xs"
                                          />
                                          {order.paymentMethod !== 'cod' && (
                                            <p className="text-[11px] text-[#6B555B]">
                                              Check your bank/UPI app statement first. Never rely only on a screenshot.
                                            </p>
                                          )}
                                          <div className="flex flex-wrap gap-2">
                                            {confirmVerifyOrderId === order.id ? (
                                              <>
                                                <button
                                                  type="button"
                                                  disabled={saving}
                                                  onClick={() =>
                                                    handleVerifyUpiPayment(order, paymentRec)
                                                  }
                                                  className="px-3 py-1.5 bg-[#2D6A4F] text-white text-xs font-medium hover:opacity-90 cursor-pointer"
                                                >
                                                  Yes, Mark Paid &amp; Confirm
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => setConfirmVerifyOrderId(null)}
                                                  className="px-2.5 py-1.5 border border-[#E6D3D8] text-xs text-[#5A464C] cursor-pointer"
                                                >
                                                  Cancel
                                                </button>
                                              </>
                                            ) : (
                                              <>
                                                <button
                                                  type="button"
                                                  disabled={saving}
                                                  onClick={() => setConfirmVerifyOrderId(order.id)}
                                                  className="px-3 py-1.5 bg-[#2D6A4F] text-white text-xs font-medium hover:opacity-90 cursor-pointer"
                                                >
                                                  {order.paymentMethod === 'cod'
                                                    ? 'Mark Cash Received & Confirm'
                                                    : 'Verify Payment & Confirm'}
                                                </button>
                                                {order.paymentMethod !== 'cod' && (
                                                  <button
                                                    type="button"
                                                    disabled={saving}
                                                    onClick={() =>
                                                      handleRejectUpiPayment(order, paymentRec)
                                                    }
                                                    className="px-3 py-1.5 border border-[#8D3A51] text-[#8D3A51] text-xs font-medium hover:bg-[#FFF1F2] cursor-pointer"
                                                  >
                                                    Reject Payment
                                                  </button>
                                                )}
                                              </>
                                            )}
                                          </div>
                                        </div>
                                      ) : (
                                        <p className="text-[11px] text-[#8D6E2E] bg-[#FBF6EB] border border-[#E6D6B8] p-2.5 flex items-center gap-1.5">
                                          <Clock className="w-3.5 h-3.5 shrink-0" />
                                          Customer has not submitted a UTR reference yet.
                                        </p>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>

                              {/* Notification Delivery Status (Admin Only) */}
                              <div className="mt-4 pt-4 border-t border-[#E6D3D8] text-xs">
                                <div className="bg-white border border-[#E6D3D8] p-3 flex flex-wrap items-start justify-between gap-3">
                                  <div className="space-y-0.5 min-w-0 flex-1">
                                    <p className="font-medium text-[#2D2226] flex items-center gap-1.5">
                                      <Mail className="w-3.5 h-3.5 text-[#8D3A51]" />
                                      Confirmation Email
                                    </p>
                                    <p className="text-[11px] text-[#6B555B] leading-relaxed">
                                      {order.emailNotificationNote || 'No email delivery record logged yet.'}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span
                                      className={`px-2 py-0.5 text-[10px] font-medium border shrink-0 ${
                                        order.emailNotificationStatus === 'sent'
                                          ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                                          : order.emailNotificationStatus === 'failed' ||
                                              order.emailNotificationStatus === 'not_configured'
                                            ? 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51]'
                                            : 'bg-[#FBF6EB] border-[#E6D6B8] text-[#8D6E2E]'
                                      }`}
                                    >
                                      {order.emailNotificationStatus === 'sent'
                                        ? 'Sent'
                                        : order.emailNotificationStatus === 'failed'
                                          ? 'Failed'
                                          : order.emailNotificationStatus === 'not_configured'
                                            ? 'Missing Secrets'
                                            : 'Pending'}
                                    </span>
                                    {order.emailNotificationStatus !== 'sent' && (
                                      <button
                                        type="button"
                                        disabled={retryingEmailOrderId === order.id}
                                        onClick={() => void handleRetryConfirmationEmail(order)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#A94B65] text-white text-[11px] font-medium hover:bg-[#8D3A51] disabled:opacity-50 cursor-pointer"
                                      >
                                        <RefreshCw
                                          className={`w-3 h-3 ${
                                            retryingEmailOrderId === order.id ? 'animate-spin' : ''
                                          }`}
                                        />
                                        {retryingEmailOrderId === order.id
                                          ? 'Sending...'
                                          : 'Retry Send Email'}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Inline Delivery Date & Courier Tracking Editor */}
                              <div className="mt-5 pt-4 border-t border-[#E6D3D8]">
                                <p className="text-xs uppercase tracking-[0.1em] text-[#8D3A51] font-medium mb-3 flex items-center gap-1.5">
                                  <Truck className="w-3.5 h-3.5" />
                                  Delivery &amp; Courier Tracking Details (Shown on Customer Track Page)
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                                  <input
                                    type="text"
                                    maxLength={40}
                                    placeholder="Expected Delivery Date (e.g. 26 Dec 2026)"
                                    value={trackingDrafts[order.id]?.expectedDeliveryDate ?? ''}
                                    onChange={(e) =>
                                      setTrackingDrafts((prev) => ({
                                        ...prev,
                                        [order.id]: {
                                          expectedDeliveryDate: e.target.value,
                                          courierName: prev[order.id]?.courierName || '',
                                          courierTrackingId: prev[order.id]?.courierTrackingId || '',
                                          courierTrackingUrl: prev[order.id]?.courierTrackingUrl || '',
                                        },
                                      }))
                                    }
                                    className="px-3 py-2 border border-[#E6D3D8] bg-white"
                                  />
                                  <input
                                    type="text"
                                    maxLength={80}
                                    placeholder="Courier Name (e.g. ST Courier)"
                                    value={trackingDrafts[order.id]?.courierName ?? ''}
                                    onChange={(e) =>
                                      setTrackingDrafts((prev) => ({
                                        ...prev,
                                        [order.id]: {
                                          expectedDeliveryDate: prev[order.id]?.expectedDeliveryDate || '',
                                          courierName: e.target.value,
                                          courierTrackingId: prev[order.id]?.courierTrackingId || '',
                                          courierTrackingUrl: prev[order.id]?.courierTrackingUrl || '',
                                        },
                                      }))
                                    }
                                    className="px-3 py-2 border border-[#E6D3D8] bg-white"
                                  />
                                  <input
                                    type="text"
                                    maxLength={80}
                                    placeholder="Courier Tracking ID"
                                    value={trackingDrafts[order.id]?.courierTrackingId ?? ''}
                                    onChange={(e) =>
                                      setTrackingDrafts((prev) => ({
                                        ...prev,
                                        [order.id]: {
                                          expectedDeliveryDate: prev[order.id]?.expectedDeliveryDate || '',
                                          courierName: prev[order.id]?.courierName || '',
                                          courierTrackingId: e.target.value,
                                          courierTrackingUrl: prev[order.id]?.courierTrackingUrl || '',
                                        },
                                      }))
                                    }
                                    className="px-3 py-2 border border-[#E6D3D8] bg-white font-mono"
                                  />
                                  <input
                                    type="url"
                                    maxLength={300}
                                    placeholder="Courier Tracking URL (https://...)"
                                    value={trackingDrafts[order.id]?.courierTrackingUrl ?? ''}
                                    onChange={(e) =>
                                      setTrackingDrafts((prev) => ({
                                        ...prev,
                                        [order.id]: {
                                          expectedDeliveryDate: prev[order.id]?.expectedDeliveryDate || '',
                                          courierName: prev[order.id]?.courierName || '',
                                          courierTrackingId: prev[order.id]?.courierTrackingId || '',
                                          courierTrackingUrl: e.target.value,
                                        },
                                      }))
                                    }
                                    className="px-3 py-2 border border-[#E6D3D8] bg-white"
                                  />
                                </div>
                                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] text-[#6B555B]">
                                    Leave Expected Delivery Date blank until confirmed by courier.
                                  </span>
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => handleSaveTrackingDetails(order)}
                                    className="px-4 py-1.5 bg-[#2D2226] text-white text-xs font-medium hover:bg-[#A94B65] disabled:opacity-50 cursor-pointer"
                                  >
                                    Save Tracking Details
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          </div>
        )}

        {/* TAB 4: STORE SETTINGS */}
        {tab === 'settings' && (
          <form
            onSubmit={handleSaveSettings}
            className="bg-white border border-[#E6D3D8] p-6 sm:p-8 max-w-3xl space-y-5"
          >
            <h2 className="font-serif text-2xl font-medium text-[#2D2226] pb-3 border-b border-[#E6D3D8]">
              Store Configuration &amp; Delivery Rates
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-[#F0E3E7]">
              <div>
                <label className="block text-xs font-medium mb-1.5">
                  Business WhatsApp Number (for Enquiries)
                </label>
                <input
                  type="tel"
                  maxLength={24}
                  placeholder="+91 8870315002"
                  value={settingsDraft.whatsappNumber}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      whatsappNumber: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono focus:outline-none focus:border-[#A94B65]"
                />
                <p className="text-[11px] text-[#6B555B] mt-1">
                  Powers customer-initiated WhatsApp Enquiry buttons on product cards, product pages, home, and contact. No automatic WhatsApp confirmations are sent.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Instagram Handle</label>
                <input
                  type="text"
                  maxLength={64}
                  placeholder="@swes_softies"
                  value={settingsDraft.instagramHandle}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      instagramHandle: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">Delivery Charge (INR)</label>
                <input
                  type="number"
                  min={0}
                  value={settingsDraft.deliveryChargeInr}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      deliveryChargeInr: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">
                  Free Delivery Threshold (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={settingsDraft.freeDeliveryThresholdInr}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      freeDeliveryThresholdInr: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono"
                />
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[#2D2226] cursor-pointer">
              <input
                type="checkbox"
                checked={settingsDraft.deliveryRatesConfigured}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    deliveryRatesConfigured: e.target.checked,
                  })
                }
                className="accent-[#A94B65]"
              />
              Enable delivery rate calculation at checkout
            </label>
            <div className="pt-4 border-t border-[#F0E3E7] space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">
                  Tamil Nadu Pincode Serviceability Mode
                </label>
                <select
                  value={settingsDraft.serviceabilityMode || 'manual_review'}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      serviceabilityMode: e.target.value as PincodeServiceabilityMode,
                    })
                  }
                  className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm cursor-pointer"
                >
                  <option value="manual_review">
                    Verify availability before dispatch (Recommended default)
                  </option>
                  <option value="allowlist_only">
                    Allow only listed serviceable pincodes
                  </option>
                  <option value="all_tn">Accept all Tamil Nadu pincodes (600001–643253)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">
                  Serviceable Pincodes Allowlist (comma or newline separated)
                </label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={settingsDraft.serviceablePincodes || ''}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      serviceablePincodes: e.target.value,
                    })
                  }
                  placeholder="e.g. 600001, 641001, 625001"
                  className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono"
                />
                <p className="text-[11px] text-[#6B555B] mt-1">
                  Enter verified 6-digit pincodes your courier supports. Used strictly in allowlist mode, or to mark pincodes as confirmed in manual review mode.
                </p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Announcement Banner</label>
              <input
                type="text"
                maxLength={180}
                value={settingsDraft.announcementText}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, announcementText: e.target.value })
                }
                className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Shipping Policy</label>
              <textarea
                rows={3}
                value={settingsDraft.shippingPolicy}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, shippingPolicy: e.target.value })
                }
                className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Return &amp; Refund Policy</label>
              <textarea
                rows={3}
                value={settingsDraft.returnPolicy}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, returnPolicy: e.target.value })
                }
                className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </form>
        )}

        {/* TAB 5: DIRECT UPI PAYMENT SETUP */}
        {tab === 'payments' && (
          <form
            onSubmit={handleSaveUpiSettings}
            className="bg-white border border-[#E6D3D8] p-6 sm:p-8 max-w-3xl space-y-6"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#E6D3D8] pb-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[#A94B65] shrink-0 mt-1" />
                <div>
                  <h2 className="font-serif text-2xl font-medium text-[#2D2226]">
                    Direct UPI Payment Setup
                  </h2>
                  <p className="text-sm text-[#6B555B] mt-1">
                    Accept direct transfers via Google Pay, PhonePe, Paytm, and other UPI apps with manual UTR verification. No payment gateway fees required.
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 text-[11px] font-medium border shrink-0 ${
                  settings.upiEnabled && isValidUpiId(settings.upiId)
                    ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                    : 'bg-[#F8E9EC] border-[#E6D3D8] text-[#8D3A51]'
                }`}
              >
                {settings.upiEnabled && isValidUpiId(settings.upiId)
                  ? 'Active'
                  : 'Not Configured'}
              </span>
            </div>

            <label className="inline-flex items-center gap-2 text-sm text-[#2D2226] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settingsDraft.upiEnabled)}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, upiEnabled: e.target.checked })
                }
                className="accent-[#A94B65]"
              />
              Enable direct UPI QR code &amp; Pay Now links at checkout
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  Your Merchant / Personal UPI ID *
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={settingsDraft.upiId || ''}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, upiId: e.target.value })
                  }
                  placeholder="yourname@okaxis"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono focus:outline-none focus:border-[#A94B65]"
                />
                <p className="text-[11px] text-[#6B555B] mt-1">
                  Enter your real UPI ID (e.g. from Google Pay, PhonePe, or Paytm). We never invent one.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  Payee Display Name
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={settingsDraft.upiPayeeName || ''}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, upiPayeeName: e.target.value })
                  }
                  placeholder="SWES COLLECTIONS"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                Customer Payment Instructions
              </label>
              <textarea
                rows={3}
                maxLength={400}
                value={settingsDraft.upiInstructions || ''}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, upiInstructions: e.target.value })
                }
                placeholder="Instructions shown above the QR code and UTR form..."
                className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save UPI Settings'}
            </button>

            <div className="bg-[#FCF9F7] border border-[#E6D3D8] p-5 text-xs text-[#5A464C] space-y-2 leading-relaxed">
              <p className="font-medium text-[#2D2226]">Verification Safety Checklist:</p>
              <p>1. When a customer pays and submits a UTR, the order becomes <strong>Verification Pending</strong> — never automatically Paid.</p>
              <p>2. Open your Google Pay / PhonePe / Paytm or bank app and confirm the exact amount arrived with the matching UTR number.</p>
              <p>3. Go to <strong>Orders → View Details</strong> and click <strong>Verify Payment &amp; Confirm</strong> to mark the order Paid &amp; Confirmed.</p>
            </div>
          </form>
        )}

        {/* TAB 6: INTEGRATIONS STATUS (EMAIL, WHATSAPP, SHEETS) */}
        {tab === 'notifications' && (
          <div className="max-w-3xl space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-serif text-2xl font-medium text-[#2D2226]">
                  Order Sync &amp; Notification Integrations
                </h2>
                <p className="text-sm text-[#6B555B] mt-1">
                  Live server configuration status. Credentials stay strictly in server environment secrets and are never exposed to browsers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshIntegrationsStatus()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#E6D3D8] bg-white text-xs font-medium hover:bg-[#F5EDE8] cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh Status
              </button>
            </div>

            <GoogleSheetsManager />

            <div className="grid grid-cols-1 gap-4">
              {[
                {
                  title: 'Google Sheets Sync (Orders & Contact Messages)',
                  active: Boolean(integrationsStatus?.googleSheets.configured),
                  badgeLabel: integrationsStatus?.googleSheets.configured
                    ? 'Configured'
                    : 'Not Configured',
                  description:
                    'Logs placed orders (including Customer Email & complete Full Address) to the Orders tab and customer enquiries to the Contact Messages tab via the server-side Apps Script relay.',
                  vars: integrationsStatus?.googleSheets.requiredEnvVars || [],
                },
                {
                  title: 'Admin WhatsApp Notification (Cloud API)',
                  active: Boolean(integrationsStatus?.whatsappAdmin?.configured),
                  badgeLabel: integrationsStatus?.whatsappAdmin?.configured
                    ? 'Configured'
                    : 'Not Configured',
                  description: integrationsStatus?.whatsappAdmin?.configured
                    ? 'Server-side Meta WhatsApp Cloud API is configured to send instant alerts to your admin WhatsApp number when customers submit contact messages.'
                    : 'Sends instant WhatsApp alerts to your admin WhatsApp number whenever a customer submits a contact message. Contact messages still save to Google Sheets and the Contact Messages tab even while unconfigured.',
                  vars:
                    integrationsStatus?.whatsappAdmin?.requiredEnvVars || [
                      'WHATSAPP_ACCESS_TOKEN',
                      'WHATSAPP_PHONE_NUMBER_ID',
                      'ADMIN_WHATSAPP_NUMBER',
                    ],
                },
                {
                  title: 'Customer Confirmation Email (Resend)',
                  active: Boolean(
                    integrationsStatus?.email.configured &&
                      !integrationsStatus?.email.usingTestSender
                  ),
                  badgeLabel: !integrationsStatus?.email.configured
                    ? 'Not Configured'
                    : integrationsStatus?.email.usingTestSender
                      ? 'Test Sender Only'
                      : 'Configured',
                  description: integrationsStatus?.email.usingTestSender
                    ? `Active test sender: ${integrationsStatus.email.activeSender || 'onboarding@resend.dev'}. Resend test mode only delivers to your own Resend account email until ${integrationsStatus.email.customFromDomain ? `domain "${integrationsStatus.email.customFromDomain}"` : 'your custom domain'} is verified and RESEND_USE_CUSTOM_FROM is set to true.`
                    : `Sends "Your SWES COLLECTIONS Order is Confirmed!" directly to each customer's checkout email from ${integrationsStatus?.email.activeSender || 'your verified sender'}.`,
                  vars:
                    integrationsStatus?.email.requiredEnvVars || [
                      'RESEND_API_KEY',
                      'ORDER_FROM_EMAIL',
                    ],
                },
                {
                  title: 'Direct UPI / Google Pay',
                  active: Boolean(settings.upiEnabled && isValidUpiId(settings.upiId)),
                  badgeLabel:
                    settings.upiEnabled && isValidUpiId(settings.upiId)
                      ? 'Configured'
                      : 'Not Configured',
                  description:
                    'Shows your configured UPI ID and dynamic QR code at checkout with manual UTR verification before confirmation.',
                  vars: ['Configure in UPI Setup tab'],
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="bg-white border border-[#E6D3D8] p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <h3 className="font-serif text-xl font-medium text-[#2D2226]">{item.title}</h3>
                    <p className="text-xs text-[#6B555B] leading-relaxed">{item.description}</p>
                    {item.vars.length > 0 && (
                      <p className="text-[11px] font-mono text-[#5A464C] pt-1">
                        Required: {item.vars.join(', ')}
                      </p>
                    )}
                  </div>
                  <span
                    className={`px-2.5 py-1 text-[11px] font-medium border shrink-0 self-start ${
                      item.active
                        ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                        : 'bg-[#FBF6EB] border-[#E6D6B8] text-[#8D6E2E]'
                    }`}
                  >
                    {item.badgeLabel}
                  </span>
                </div>
              ))}
            </div>

            <div className="bg-white border border-[#E6D3D8] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-serif text-lg font-medium text-[#2D2226]">
                    Resend Sender Domain Verification Check
                  </h3>
                  <p className="text-xs text-[#6B555B]">
                    Checks whether your custom sender domain is verified inside Resend so all customers can receive confirmation emails.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={domainCheckLoading}
                  onClick={() => {
                    setDomainCheckLoading(true);
                    void fetch('/api/integrations/email/domain-status')
                      .then((r) => r.json())
                      .then((data) => setDomainCheckResult(data))
                      .catch(() =>
                        setDomainCheckResult({
                          domainsChecked: false,
                          message: 'Could not reach server domain status endpoint.',
                        })
                      )
                      .finally(() => setDomainCheckLoading(false));
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#A94B65] text-xs font-medium text-[#8D3A51] hover:bg-[#FFF4F6] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${domainCheckLoading ? 'animate-spin' : ''}`} />
                  {domainCheckLoading ? 'Checking...' : 'Check Domain Status'}
                </button>
              </div>
              {domainCheckResult && (
                <div className="p-3 bg-[#FCF9F7] border border-[#E6D3D8] text-xs text-[#4A383E] space-y-1.5">
                  {domainCheckResult.customFromDomain && (
                    <p>
                      Configured sender domain:{' '}
                      <span className="font-mono font-medium">{domainCheckResult.customFromDomain}</span>
                    </p>
                  )}
                  {domainCheckResult.domainsChecked && domainCheckResult.domains ? (
                    domainCheckResult.domains.length === 0 ? (
                      <p className="text-[#8D3A51]">
                        No custom domains found in Resend yet. Add and verify your domain in the Resend dashboard, then set RESEND_USE_CUSTOM_FROM=true.
                      </p>
                    ) : (
                      <ul className="space-y-1">
                        {domainCheckResult.domains.map((d) => (
                          <li key={d.name} className="flex items-center justify-between gap-2 font-mono text-[11px]">
                            <span>{d.name}</span>
                            <span
                              className={
                                d.status === 'verified' ? 'text-[#2D6A4F] font-semibold' : 'text-[#8D6E2E] font-semibold'
                              }
                            >
                              {d.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )
                  ) : (
                    <p className="text-[#6B555B]">
                      {domainCheckResult.message || 'Could not retrieve domain list (your API key may be send-only).'}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: CONTACT MESSAGES */}
        {tab === 'messages' && (() => {
          const searchTerm = enquirySearch.trim().toLowerCase();
          const filteredEnquiries = enquiries.filter((enq) => {
            if (enquiryFilter !== 'all' && enq.status !== enquiryFilter) return false;
            if (!searchTerm) return true;
            return (
              enq.name.toLowerCase().includes(searchTerm) ||
              enq.email.toLowerCase().includes(searchTerm) ||
              enq.phone.toLowerCase().includes(searchTerm) ||
              enq.message.toLowerCase().includes(searchTerm)
            );
          });

          return (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h2 className="font-serif text-2xl font-medium text-[#2D2226]">
                    Customer Contact Messages
                  </h2>
                  <p className="text-xs text-[#6B555B] mt-1">
                    Real submitted messages shown newest first. Click any message to open and read the full text.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-xs text-[#5A464C] bg-white border border-[#E6D3D8] px-3 py-1.5">
                    <span className="font-medium text-[#2D2226]">{enquiries.length}</span> total ·{' '}
                    <span className="font-medium text-[#8D3A51]">
                      {enquiries.filter((e) => e.status === 'new').length} New
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadEnquiries()}
                    disabled={enquiriesLoading}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 border border-[#E6D3D8] bg-white text-xs font-medium hover:bg-[#F5EDE8] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${enquiriesLoading ? 'animate-spin' : ''}`} />
                    Sync &amp; Refresh
                  </button>
                </div>
              </div>

              {sheetsSyncInfo.status !== 'idle' && sheetsSyncInfo.status !== 'syncing' && sheetsSyncInfo.message && (
                <div
                  className={`p-3 border text-xs flex items-start gap-2 ${
                    sheetsSyncInfo.status === 'synced'
                      ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                      : 'bg-[#FBF6EB] border-[#E6D6B8] text-[#6B5E42]'
                  }`}
                >
                  {sheetsSyncInfo.status === 'synced' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#8D6E2E]" />
                  )}
                  <p className="leading-relaxed">{sheetsSyncInfo.message}</p>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: `All (${enquiries.length})` },
                      { id: 'new', label: `New (${enquiries.filter((e) => e.status === 'new').length})` },
                      { id: 'read', label: `Read (${enquiries.filter((e) => e.status === 'read').length})` },
                      { id: 'replied', label: `Replied (${enquiries.filter((e) => e.status === 'replied').length})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setEnquiryFilter(f.id)}
                      className={`px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                        enquiryFilter === f.id
                          ? 'bg-[#2D2226] text-white border-[#2D2226]'
                          : 'bg-white text-[#5A464C] border-[#E6D3D8] hover:bg-[#F5EDE8]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  placeholder="Search name, email, phone, message..."
                  value={enquirySearch}
                  onChange={(e) => setEnquirySearch(e.target.value)}
                  className="w-full sm:w-72 px-3 py-1.5 border border-[#E6D3D8] bg-white text-xs text-[#2D2226] focus:outline-none focus:border-[#A94B65]"
                />
              </div>

              <div className="bg-white border border-[#E6D3D8]">
                {enquiriesLoading ? (
                  <div className="p-10 text-center text-sm text-[#6B555B]">
                    Loading contact messages...
                  </div>
                ) : enquiriesError ? (
                  <div className="p-10 text-center space-y-3">
                    <AlertTriangle className="w-7 h-7 text-[#8D3A51] mx-auto" />
                    <p className="text-sm text-[#2D2226] font-medium">{enquiriesError}</p>
                    <button
                      type="button"
                      onClick={() => void loadEnquiries()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 border border-[#A94B65] text-xs font-medium text-[#8D3A51] hover:bg-[#FFF4F6] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry Loading Messages
                    </button>
                  </div>
                ) : filteredEnquiries.length === 0 ? (
                  <div className="p-12 text-center">
                    <MessageCircle className="w-8 h-8 text-[#D9BFC6] mx-auto mb-3" />
                    <p className="font-serif text-xl text-[#2D2226]">
                      {enquiries.length === 0 ? 'No contact messages yet' : 'No matching messages'}
                    </p>
                    <p className="text-xs text-[#6B555B] mt-1">
                      {enquiries.length === 0
                        ? 'Messages submitted through the customer Contact page will appear here newest first.'
                        : 'Try clearing the search or switching status filters.'}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F0E3E7]">
                    {filteredEnquiries.map((enq) => {
                      const statusTone =
                        enq.status === 'replied'
                          ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                          : enq.status === 'read'
                            ? 'bg-[#F5EDE8] border-[#E6D3D8] text-[#5A464C]'
                            : 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51]';
                      const sheetsLabel =
                        enq.sheetsStatus === 'saved'
                          ? 'Sheets: Saved'
                          : enq.sheetsStatus === 'failed'
                            ? 'Sheets: Failed'
                            : enq.sheetsStatus === 'not_configured'
                              ? 'Sheets: Not Configured'
                              : 'Sheets: Unverified';
                      const waLabel =
                        enq.whatsappStatus === 'sent'
                          ? 'WhatsApp: Sent'
                          : enq.whatsappStatus === 'failed'
                            ? 'WhatsApp: Failed'
                            : enq.whatsappStatus === 'not_configured'
                              ? 'WhatsApp: Not Configured'
                              : 'WhatsApp: Not Sent';

                      return (
                        <div key={enq.id} className="p-5 space-y-3 hover:bg-[#FCF9F7] transition-colors">
                          <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setSelectedEnquiry(enq)}
                                  className="font-medium text-base text-[#2D2226] hover:text-[#A94B65] text-left cursor-pointer"
                                >
                                  {enq.name}
                                </button>
                                <span className={`px-2 py-0.5 text-[11px] font-medium border ${statusTone}`}>
                                  {ENQUIRY_STATUS_LABELS[enq.status]}
                                </span>
                                {enq.source === 'sheets' && (
                                  <span className="px-2 py-0.5 text-[10px] font-medium border bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]">
                                    From Google Sheets
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B555B]">
                                <span className="break-all">{enq.email}</span>
                                {enq.phone && <span className="font-mono">{enq.phone}</span>}
                                {enq.createdAtText && <span>{enq.createdAtText}</span>}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setSelectedEnquiry(enq)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#A94B65] text-[#8D3A51] text-xs font-medium hover:bg-[#FFF4F6] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Open Message
                              </button>
                              <select
                                id={`enquiry-status-${enq.id}`}
                                aria-label={`Update status for message from ${enq.name}`}
                                value={enq.status}
                                disabled={updatingEnquiryId === enq.id}
                                onChange={(e) =>
                                  void handleUpdateEnquiryStatus(enq, e.target.value as EnquiryStatus)
                                }
                                className="border border-[#E6D3D8] bg-[#FCF9F7] px-2.5 py-1.5 text-xs text-[#2D2226] cursor-pointer disabled:opacity-50"
                              >
                                <option value="new">{ENQUIRY_STATUS_LABELS.new}</option>
                                <option value="read">{ENQUIRY_STATUS_LABELS.read}</option>
                                <option value="replied">{ENQUIRY_STATUS_LABELS.replied}</option>
                              </select>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setSelectedEnquiry(enq)}
                            className="w-full text-left text-sm text-[#4A383E] bg-[#FCF9F7] border border-[#F0E3E7] p-3.5 whitespace-pre-wrap leading-relaxed line-clamp-3 hover:border-[#D9BFC6] cursor-pointer"
                          >
                            {enq.message}
                          </button>

                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span
                              className={`px-2 py-0.5 border font-medium ${
                                enq.sheetsStatus === 'saved'
                                  ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                                  : enq.sheetsStatus === 'failed'
                                    ? 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51]'
                                    : 'bg-[#FBF6EB] border-[#E6D6B8] text-[#8D6E2E]'
                              }`}
                            >
                              {sheetsLabel}
                            </span>
                            <span
                              className={`px-2 py-0.5 border font-medium ${
                                enq.whatsappStatus === 'sent'
                                  ? 'bg-[#F2F8F5] border-[#C6E0D3] text-[#2D6A4F]'
                                  : enq.whatsappStatus === 'failed'
                                    ? 'bg-[#FFF1F2] border-[#F5C6CE] text-[#8D3A51]'
                                    : 'bg-[#FBF6EB] border-[#E6D6B8] text-[#8D6E2E]'
                              }`}
                            >
                              {waLabel}
                            </span>
                            {enq.sheetsStatus !== 'saved' && (
                              <button
                                type="button"
                                disabled={retryingEnquiryId === enq.id}
                                onClick={() => void handleRetryEnquirySheets(enq)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#A94B65] text-[#8D3A51] font-medium hover:bg-[#FFF4F6] disabled:opacity-50 cursor-pointer"
                              >
                                <RefreshCw className={`w-3 h-3 ${retryingEnquiryId === enq.id ? 'animate-spin' : ''}`} />
                                {retryingEnquiryId === enq.id ? 'Syncing...' : 'Retry Sheets Sync'}
                              </button>
                            )}
                            {enq.whatsappNote && (
                              <span className="text-[#6B555B]">{enq.whatsappNote}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Contact Message Reader Modal */}
      {selectedEnquiry && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setSelectedEnquiry(null)}
        >
          <div
            className="bg-white border border-[#E6D3D8] max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#F0E3E7] pb-4">
              <div className="space-y-1 min-w-0">
                <p className="text-[11px] uppercase tracking-[0.14em] text-[#8D3A51] font-medium">
                  Contact Message · {selectedEnquiry.id}
                </p>
                <h3 className="font-serif text-2xl font-medium text-[#2D2226] break-words">
                  {selectedEnquiry.name}
                </h3>
                {selectedEnquiry.createdAtText && (
                  <p className="text-xs text-[#6B555B] inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {selectedEnquiry.createdAtText}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedEnquiry(null)}
                aria-label="Close message reader"
                className="p-1.5 text-[#5A464C] hover:text-[#2D2226] cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#FCF9F7] border border-[#F0E3E7] p-4">
              <div>
                <p className="text-[#6B555B] mb-0.5">Email Address</p>
                <p className="font-medium text-[#2D2226] break-all">{selectedEnquiry.email}</p>
              </div>
              <div>
                <p className="text-[#6B555B] mb-0.5">Phone / WhatsApp</p>
                <p className="font-mono font-medium text-[#2D2226]">
                  {selectedEnquiry.phone || 'Not provided'}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] uppercase tracking-[0.12em] text-[#8D3A51] font-medium">
                Complete Message
              </p>
              <div className="p-4 bg-[#FCF9F7] border border-[#E6D3D8] text-sm text-[#2D2226] whitespace-pre-wrap leading-relaxed min-h-[120px]">
                {selectedEnquiry.message}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#F0E3E7]">
              <div className="flex flex-wrap items-center gap-2">
                {(['new', 'read', 'replied'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={updatingEnquiryId === selectedEnquiry.id || selectedEnquiry.status === st}
                    onClick={() => void handleUpdateEnquiryStatus(selectedEnquiry, st)}
                    className={`px-3 py-1.5 text-xs font-medium border cursor-pointer disabled:opacity-60 ${
                      selectedEnquiry.status === st
                        ? 'bg-[#2D2226] text-white border-[#2D2226]'
                        : 'bg-white text-[#5A464C] border-[#E6D3D8] hover:bg-[#F5EDE8]'
                    }`}
                  >
                    Mark {ENQUIRY_STATUS_LABELS[st]}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedEnquiry.email && (
                  <a
                    href={`mailto:${encodeURIComponent(selectedEnquiry.email)}?subject=${encodeURIComponent('Re: Your SWES COLLECTIONS Enquiry')}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51]"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Reply by Email
                  </a>
                )}
                {selectedEnquiry.phone && /^\d{10,15}$/.test(selectedEnquiry.phone.replace(/\D/g, '')) && (
                  <a
                    href={`https://wa.me/${selectedEnquiry.phone.replace(/\D/g, '').length === 10 ? `91${selectedEnquiry.phone.replace(/\D/g, '')}` : selectedEnquiry.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Hello ${selectedEnquiry.name}, thank you for contacting SWES COLLECTIONS.`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 border border-[#2D6A4F] text-[#2D6A4F] text-xs font-medium hover:bg-[#F2F8F5]"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Reply on WhatsApp
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Screenshot Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="bg-white max-w-2xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E6D3D8] pb-2">
              <p className="font-mono text-xs text-[#2D2226]">{lightboxImage.title}</p>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Close screenshot preview"
                className="p-1 text-[#5A464C] hover:text-[#2D2226] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightboxImage.src}
              alt={lightboxImage.title}
              className="w-full max-h-[75vh] object-contain bg-[#FCF9F7]"
            />
          </div>
        </div>
      )}
    </main>
  );
}
