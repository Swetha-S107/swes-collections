import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useStore } from '../context/StoreContext';
import { getEffectivePrice } from '../lib/pricing';
import { isProductInStock } from '../lib/inventory';
import { db, OperationType } from '../lib/firebase';
import {
  buildFullAddress,
  computeAddressId,
  isSameAddressContent,
  normalizeEmail,
  normalizeMobile,
} from '../lib/addresses';
import {
  buildWhatsAppLink,
  formatInr,
  TAMIL_NADU_DISTRICTS,
  validateIndianPincode,
} from '../lib/pincode';
import { computeOrderIdTrackingKey } from '../lib/tracking';
import { buildUpiIntentUrl, isValidUpiId, isValidUtr, normalizeUtr } from '../lib/upi';
import { SmartImage } from '../components/SmartImage';
import { UpiPaymentPanel } from '../components/UpiPaymentPanel';
import {
  PAYMENT_METHOD_LABELS,
  type NotificationDispatchResult,
  type OrderItemRecord,
  type OrderRecord,
  type PaymentMethod,
  type PaymentStatus,
  type SavedAddress,
} from '../types';

const IDEMPOTENCY_STORAGE_KEY = 'swes_checkout_idem_v2';

function getPendingSheetsKey(uid: string): string {
  return `swes_pending_sheets_orders_${uid}`;
}

function queuePendingSheetsOrder(uid: string, orderId: string, payload: Record<string, unknown>): void {
  try {
    const key = getPendingSheetsKey(uid);
    const raw = sessionStorage.getItem(key);
    const existing = raw ? JSON.parse(raw) : {};
    existing[orderId] = payload;
    sessionStorage.setItem(key, JSON.stringify(existing));
  } catch {
    // The order remains safely saved in Firestore even if retry storage is unavailable.
  }
}

function removePendingSheetsOrder(uid: string, orderId: string): void {
  try {
    const key = getPendingSheetsKey(uid);
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const existing = JSON.parse(raw) as Record<string, unknown>;
    delete existing[orderId];
    sessionStorage.setItem(key, JSON.stringify(existing));
  } catch {}
}

function getUserIdempotencyKey(uid: string): string {
  return `${IDEMPOTENCY_STORAGE_KEY}_${uid}`;
}

interface ConfirmedOrderView extends OrderRecord {
  items: OrderItemRecord[];
  originalSubtotalInr: number;
}

function generateOrderCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return `SWES-${new Date().getFullYear()}-${chars.slice(0, 6)}-${chars.slice(6, 12)}`;
}

export function CheckoutPage() {
  const {
    cart,
    products,
    cartOriginalSubtotal,
    cartDiscount,
    cartSubtotal,
    deliveryCharge,
    cartTotal,
    settings,
    user,
    authReady,
    authChecking,
    signInGoogle,
    clearCart,
    refreshProducts,
    navigate,
    showToast,
  } = useStore();

  const [fullName, setFullName] = useState(user?.displayName || '');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [houseAddress, setHouseAddress] = useState('');
  const [street, setStreet] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [landmark, setLandmark] = useState('');
  const [district, setDistrict] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'gpay'>('cod');
  const [gpayUtr, setGpayUtr] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);

  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [addressMode, setAddressMode] = useState<'saved' | 'new'>('new');
  const [saveNewAddress, setSaveNewAddress] = useState(true);
  const [addressLabel, setAddressLabel] = useState('');
  const [addressesLoaded, setAddressesLoaded] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    label: string;
    customerName: string;
    email: string;
    mobile: string;
    houseAddress: string;
    street: string;
    addressLine: string;
    landmark: string;
    city: string;
    district: string;
    pincode: string;
  } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [pendingDeleteAddrId, setPendingDeleteAddrId] = useState<string | null>(null);
  const [deletingAddrId, setDeletingAddrId] = useState<string | null>(null);

  const [pinMsg, setPinMsg] = useState<{
    status: 'yes' | 'check_required' | 'no';
    text: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<ConfirmedOrderView | null>(null);
  const [sheetsSavedToSheet, setSheetsSavedToSheet] = useState(false);
  const [notificationResult, setNotificationResult] = useState<NotificationDispatchResult | null>(
    null
  );

  const inFlightRef = useRef(false);

  // Autofill name/email once user signs in if fields are still blank
  useEffect(() => {
    if (user?.displayName && !fullName) {
      setFullName(user.displayName);
    }
    if (user?.email && !email) {
      setEmail(user.email);
    }
  }, [user, fullName, email]);

  // Retry previously queued Orders-sheet writes after reconnect/authentication.
  useEffect(() => {
    if (!authReady || authChecking || !user || !user.emailVerified) return;
    const key = getPendingSheetsKey(user.uid);
    let queue: Record<string, Record<string, unknown>> = {};
    try {
      const raw = sessionStorage.getItem(key);
      queue = raw ? JSON.parse(raw) as Record<string, Record<string, unknown>> : {};
    } catch {
      return;
    }

    for (const [orderId, payload] of Object.entries(queue)) {
      void (async () => {
        try {
          const response = await fetch('/api/sheets/order', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${await user.getIdToken()}`,
            },
            body: JSON.stringify(payload),
          });
          const json = await response.json().catch(() => ({})) as { ok?: boolean };
          if (response.ok && json.ok) {
            removePendingSheetsOrder(user.uid, orderId);
            setSheetsSavedToSheet(true);
          }
        } catch {
          // Leave the queue intact for a later retry.
        }
      })();
    }
  }, [authReady, authChecking, user]);

  // Load private saved delivery addresses for signed-in verified customer
  // Falls back non-destructively to the user's OWN prior orders if no saved address docs exist yet
  useEffect(() => {
    let active = true;
    setSavedAddresses([]);
    setAddressesLoaded(false);
    // Reset every delivery field immediately when the authenticated UID changes.
    setFullName(user?.displayName || '');
    setMobile('');
    setEmail(user?.email || '');
    setHouseAddress('');
    setStreet('');
    setAddressLine('');
    setLandmark('');
    setDistrict('');
    setCity('');
    setPincode('');
    setNotes('');
    setSaveNewAddress(true);
    setAddressLabel('');
    setFormError(null);
    setSheetsSavedToSheet(false);
    setConfirmedOrder(null);
    setNotificationResult(null);
    // Always reset selection/edit/delete UI state when the signed-in account changes
    setSelectedAddressId(null);
    setAddressMode('new');
    setEditingAddressId(null);
    setEditDraft(null);
    setEditError(null);
    setPendingDeleteAddrId(null);
    const loadUserAddresses = async () => {
      if (!authReady || authChecking || !user || !user.emailVerified) {
        if (active) {
          setSavedAddresses([]);
          setAddressesLoaded(true);
        }
        return;
      }
      try {
        const addrSnap = await getDocs(
          query(
            collection(db, 'users', user.uid, 'addresses'),
            where('ownerId', '==', user.uid),
            limit(20)
          )
        );
        const list: SavedAddress[] = addrSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId || user.uid),
            label: typeof data.label === 'string' ? data.label : '',
            customerName: String(data.customerName || ''),
            email: String(data.email || ''),
            mobile: String(data.mobile || ''),
            houseAddress: String(data.houseAddress || ''),
            street: String(data.street || ''),
            addressLine: typeof data.addressLine === 'string' ? data.addressLine : '',
            landmark: typeof data.landmark === 'string' ? data.landmark : '',
            city: String(data.city || ''),
            district: String(data.district || ''),
            state: 'Tamil Nadu',
            pincode: String(data.pincode || ''),
            fullAddress: String(data.fullAddress || ''),
            source: 'saved',
          };
        });

        // Add addresses from this customer's successfully placed, non-cancelled orders.
        // This also fills gaps when an account has both saved addresses and older order snapshots.
        const ordersSnap = await getDocs(
          query(
            collection(db, 'orders'),
            where('ownerId', '==', user.uid),
            limit(50)
          )
        );
        const successfulOrders = ordersSnap.docs.filter((od) => {
          const o = od.data();
          return String(o.status || '') !== 'cancelled' && String(o.orderCode || '').trim().length >= 6;
        });
        const seen = new Set<string>();
        for (const address of list) {
          seen.add(await computeAddressId(address));
        }
        for (const od of successfulOrders) {
          const o = od.data();
          if (!od.id || String(o.orderCode || '').trim().length < 6) continue;
          const addrCandidate: SavedAddress = {
              id: '',
              ownerId: user.uid,
              label: o.district ? `${o.district} - ${o.pincode}` : 'Previous Order',
              customerName: String(o.customerName || ''),
              email: String(o.email || ''),
              mobile: String(o.mobile || ''),
              houseAddress: String(o.houseAddress || ''),
              street: String(o.street || ''),
              addressLine: typeof o.addressLine === 'string' ? o.addressLine : '',
              landmark: typeof o.landmark === 'string' ? o.landmark : '',
              city: String(o.city || ''),
              district: String(o.district || ''),
              state: 'Tamil Nadu',
              pincode: String(o.pincode || ''),
              fullAddress: buildFullAddress({
                houseAddress: String(o.houseAddress || ''),
                street: String(o.street || ''),
                addressLine: typeof o.addressLine === 'string' ? o.addressLine : '',
                landmark: typeof o.landmark === 'string' ? o.landmark : '',
                city: String(o.city || ''),
                district: String(o.district || ''),
                pincode: String(o.pincode || ''),
              }),
              source: 'order',
          };
          if (!addrCandidate.houseAddress || !addrCandidate.pincode || !addrCandidate.mobile) {
            continue;
          }
          const id = await computeAddressId(addrCandidate);
          if (!seen.has(id)) {
            seen.add(id);
            list.push({ ...addrCandidate, id });
          }
        }

        if (active) {
          setSavedAddresses(list);
          setAddressesLoaded(true);
        }
      } catch {
        if (active) {
          setSavedAddresses([]);
          setAddressesLoaded(true);
        }
      }
    };
    void loadUserAddresses();
    return () => {
      active = false;
    };
  }, [authReady, authChecking, user]);

  // Strictly show only the signed-in customer's own saved addresses from their verified account
  const availableAddresses = useMemo(() => {
    const cleanEmail = normalizeEmail(email);
    const cleanMobile = normalizeMobile(mobile);
    return [...savedAddresses].sort((a, b) => {
      const aExact =
        cleanEmail && cleanMobile && normalizeEmail(a.email) === cleanEmail && normalizeMobile(a.mobile) === cleanMobile ? 1 : 0;
      const bExact =
        cleanEmail && cleanMobile && normalizeEmail(b.email) === cleanEmail && normalizeMobile(b.mobile) === cleanMobile ? 1 : 0;
      return bExact - aExact;
    });
  }, [savedAddresses, email, mobile]);

  const selectedAddressObj = useMemo(
    () => availableAddresses.find((a) => a.id === selectedAddressId) || null,
    [availableAddresses, selectedAddressId]
  );

  const editedFromSelected = useMemo(() => {
    if (addressMode !== 'saved' || !selectedAddressObj) return false;
    return !isSameAddressContent(selectedAddressObj, {
      customerName: fullName,
      email,
      mobile,
      houseAddress,
      street,
      addressLine,
      landmark,
      city,
      district,
      pincode,
    });
  }, [
    addressMode,
    selectedAddressObj,
    fullName,
    email,
    mobile,
    houseAddress,
    street,
    addressLine,
    landmark,
    city,
    district,
    pincode,
  ]);

  const handleUseSavedAddress = (addr: SavedAddress) => {
    setSelectedAddressId(addr.id);
    setAddressMode('saved');
    setFullName(addr.customerName);
    setMobile(addr.mobile);
    setEmail(addr.email);
    setHouseAddress(addr.houseAddress);
    setStreet(addr.street);
    setAddressLine(addr.addressLine || '');
    setLandmark(addr.landmark || '');
    setDistrict(addr.district);
    setCity(addr.city);
    setPincode(addr.pincode);
    setFormError(null);
    const localPin = validateIndianPincode(
      addr.pincode,
      settings.serviceabilityMode,
      settings.serviceablePincodes
    );
    setPinMsg({ status: localPin.serviceable, text: localPin.message });
    showToast('Saved delivery address selected.');
  };

  const handleAddNewAddress = () => {
    setSelectedAddressId(null);
    setAddressMode('new');
    setHouseAddress('');
    setStreet('');
    setAddressLine('');
    setLandmark('');
    setDistrict('');
    setCity('');
    setPincode('');
    setAddressLabel('');
    setSaveNewAddress(true);
    setPinMsg(null);
    setFormError(null);
  };

  const handleStartEditAddress = (addr: SavedAddress) => {
    setPendingDeleteAddrId(null);
    setEditError(null);
    setEditingAddressId(addr.id);
    setEditDraft({
      label: addr.label || '',
      customerName: addr.customerName,
      email: addr.email,
      mobile: addr.mobile,
      houseAddress: addr.houseAddress,
      street: addr.street,
      addressLine: addr.addressLine || '',
      landmark: addr.landmark || '',
      city: addr.city,
      district: addr.district,
      pincode: addr.pincode,
    });
  };

  const handleCancelEditAddress = () => {
    setEditingAddressId(null);
    setEditDraft(null);
    setEditError(null);
  };

  const handleSaveEditedAddress = async (addr: SavedAddress) => {
    if (!user || !user.emailVerified || !editDraft) return;
    const cleanName = editDraft.customerName.trim().slice(0, 100);
    const cleanMobile = normalizeMobile(editDraft.mobile);
    const cleanEmail = normalizeEmail(editDraft.email).slice(0, 140);
    const cleanHouse = editDraft.houseAddress.trim().slice(0, 200);
    const cleanStreet = editDraft.street.trim().slice(0, 200);
    const cleanLine = editDraft.addressLine.trim().slice(0, 240);
    const cleanLandmark = editDraft.landmark.trim().slice(0, 160);
    const cleanCity = editDraft.city.trim().slice(0, 80);
    const cleanDistrict = editDraft.district.trim().slice(0, 80);
    const cleanPincode = editDraft.pincode.replace(/\D/g, '').slice(0, 6);
    const cleanLabel = editDraft.label.trim().slice(0, 60) || `${cleanDistrict} - ${cleanPincode}`.slice(0, 60);

    if (cleanName.length < 2) {
      setEditError('Please enter a valid customer name (at least 2 characters).');
      return;
    }
    if (!/^[6-9][0-9]{9}$/.test(cleanMobile)) {
      setEditError('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setEditError('Please enter a valid email address.');
      return;
    }
    if (!cleanHouse || cleanStreet.length < 2 || cleanCity.length < 2 || cleanDistrict.length < 2) {
      setEditError('House/door number, street, city, and district are required.');
      return;
    }
    if (!/^[1-9][0-9]{5}$/.test(cleanPincode)) {
      setEditError('Please enter a valid 6-digit pincode.');
      return;
    }

    const updatedFull = buildFullAddress({
      houseAddress: cleanHouse,
      street: cleanStreet,
      addressLine: cleanLine,
      landmark: cleanLandmark,
      city: cleanCity,
      district: cleanDistrict,
      pincode: cleanPincode,
    });

    setSavingEdit(true);
    setEditError(null);
    try {
      const addrRef = doc(db, 'users', user.uid, 'addresses', addr.id);
      if (addr.source === 'saved') {
        await updateDoc(addrRef, {
          label: cleanLabel,
          customerName: cleanName,
          email: cleanEmail,
          mobile: cleanMobile,
          houseAddress: cleanHouse,
          street: cleanStreet,
          addressLine: cleanLine,
          landmark: cleanLandmark,
          city: cleanCity,
          district: cleanDistrict,
          pincode: cleanPincode,
          fullAddress: updatedFull,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(addrRef, {
          ownerId: user.uid,
          label: cleanLabel,
          customerName: cleanName,
          email: cleanEmail,
          mobile: cleanMobile,
          houseAddress: cleanHouse,
          street: cleanStreet,
          addressLine: cleanLine,
          landmark: cleanLandmark,
          city: cleanCity,
          district: cleanDistrict,
          state: 'Tamil Nadu',
          pincode: cleanPincode,
          fullAddress: updatedFull,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const updatedObj: SavedAddress = {
        ...addr,
        label: cleanLabel,
        customerName: cleanName,
        email: cleanEmail,
        mobile: cleanMobile,
        houseAddress: cleanHouse,
        street: cleanStreet,
        addressLine: cleanLine,
        landmark: cleanLandmark,
        city: cleanCity,
        district: cleanDistrict,
        state: 'Tamil Nadu',
        pincode: cleanPincode,
        fullAddress: updatedFull,
        source: 'saved',
      };
      setSavedAddresses((prev) => prev.map((item) => (item.id === addr.id ? updatedObj : item)));
      if (selectedAddressId === addr.id && addressMode === 'saved') {
        setFullName(cleanName);
        setMobile(cleanMobile);
        setEmail(cleanEmail);
        setHouseAddress(cleanHouse);
        setStreet(cleanStreet);
        setAddressLine(cleanLine);
        setLandmark(cleanLandmark);
        setDistrict(cleanDistrict);
        setCity(cleanCity);
        setPincode(cleanPincode);
      }
      setEditingAddressId(null);
      setEditDraft(null);
      showToast('Saved address updated. Past orders keep their original address.');
    } catch {
      setEditError('Could not update this saved address right now. Please try again.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDeleteSavedAddress = async (addr: SavedAddress) => {
    if (addr.source !== 'saved' || !user || !user.emailVerified) {
      setPendingDeleteAddrId(null);
      return;
    }
    setDeletingAddrId(addr.id);
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'addresses', addr.id));
      setSavedAddresses((prev) => prev.filter((item) => item.id !== addr.id));
      if (selectedAddressId === addr.id) {
        setSelectedAddressId(null);
        setAddressMode('new');
      }
      if (editingAddressId === addr.id) {
        setEditingAddressId(null);
        setEditDraft(null);
      }
      setPendingDeleteAddrId(null);
      showToast('Saved address deleted. Past orders remain unchanged.');
    } catch {
      showToast('Could not remove saved address right now.');
    } finally {
      setDeletingAddrId(null);
    }
  };

  const cartFingerprint = useMemo(() => {
    const itemsKey = [...cart]
      .sort((a, b) => a.productId.localeCompare(b.productId))
      .map((i) => `${i.productId}:${i.quantity}`)
      .join('|');
    return `${user?.uid || 'anon'}::${itemsKey}::${pincode.trim()}::${district}::${paymentMethod}`;
  }, [cart, user?.uid, pincode, district, paymentMethod]);

  const upiConfigured = Boolean(
    settings.upiEnabled && settings.upiId.trim() && isValidUpiId(settings.upiId)
  );

  const handleCopyCheckoutUpi = async () => {
    const value = settings.upiId.trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedUpi(true);
      showToast('UPI ID copied.');
    } catch {
      const el = document.createElement('textarea');
      el.value = value;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      try {
        document.execCommand('copy');
        setCopiedUpi(true);
        showToast('UPI ID copied.');
      } catch {
        showToast('Please select and copy the UPI ID manually.');
      }
      document.body.removeChild(el);
    }
    window.setTimeout(() => setCopiedUpi(false), 2500);
  };

  const handlePincodeBlur = async () => {
    if (!pincode.trim()) {
      setPinMsg(null);
      return;
    }
    const local = validateIndianPincode(
      pincode,
      settings.serviceabilityMode,
      settings.serviceablePincodes
    );
    if (!local.valid) {
      setPinMsg({ status: 'no', text: local.message });
      return;
    }
    try {
      const res = await fetch('/api/pincodes/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pincode: pincode.trim(),
          mode: settings.serviceabilityMode,
          serviceablePincodes: settings.serviceablePincodes,
        }),
      });
      const json = (await res.json()) as {
        valid: boolean;
        serviceable?: 'yes' | 'check_required' | 'no';
        suggestedDistrict?: string;
        district?: string;
        message: string;
      };
      const status =
        json.serviceable || (json.valid ? local.serviceable : 'no');
      setPinMsg({ status, text: json.message || local.message });
      const suggested = json.suggestedDistrict || json.district || local.suggestedDistrict;
      if (
        json.valid &&
        suggested &&
        !district &&
        TAMIL_NADU_DISTRICTS.includes(suggested)
      ) {
        setDistrict(suggested);
      }
    } catch {
      setPinMsg({ status: local.serviceable, text: local.message });
      if (
        local.suggestedDistrict &&
        !district &&
        TAMIL_NADU_DISTRICTS.includes(local.suggestedDistrict)
      ) {
        setDistrict(local.suggestedDistrict);
      }
    }
  };

  const validateForm = (): { error: string | null; pinMessage: string } => {
    if (cart.length === 0) return { error: 'Your shopping bag is empty.', pinMessage: '' };

    // Validate cart product references and quantities
    for (const c of cart) {
      const prod = products.find((p) => p.id === c.productId);
      if (!prod || !prod.isActive) {
        return {
          error: 'One or more products in your bag are no longer available. Please review your bag.',
          pinMessage: '',
        };
      }
      if (!Number.isInteger(c.quantity) || c.quantity < 1) {
        return { error: `Invalid quantity for ${prod.name}.`, pinMessage: '' };
      }
      if (!isProductInStock(prod)) {
        return {
          error: `${prod.name} is currently out of stock. Please remove it from your bag.`,
          pinMessage: '',
        };
      }
      if (c.quantity > prod.stock) {
        return {
          error: `Only ${prod.stock} unit(s) available for ${prod.name}.`,
          pinMessage: '',
        };
      }
    }

    if (fullName.trim().length < 2) {
      return { error: 'Please enter your full name.', pinMessage: '' };
    }
    if (!/^[6-9][0-9]{9}$/.test(mobile.trim())) {
      return { error: 'Please enter a valid 10-digit Indian mobile number.', pinMessage: '' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return { error: 'Please enter a valid email address.', pinMessage: '' };
    }
    if (houseAddress.trim().length < 1) {
      return { error: 'Please enter your House / Door Number.', pinMessage: '' };
    }
    if (street.trim().length < 2) {
      return { error: 'Please enter your Street Name.', pinMessage: '' };
    }
    if (addressLine.trim().length > 240) {
      return { error: 'Address Line / Area must be 240 characters or fewer.', pinMessage: '' };
    }
    if (!district || !TAMIL_NADU_DISTRICTS.includes(district)) {
      return {
        error: 'Please select your district from the Tamil Nadu District dropdown.',
        pinMessage: '',
      };
    }
    if (city.trim().length < 2) {
      return { error: 'Please enter your City / Town.', pinMessage: '' };
    }
    const pinCheck = validateIndianPincode(
      pincode,
      settings.serviceabilityMode,
      settings.serviceablePincodes
    );
    if (!pinCheck.valid) {
      return { error: pinCheck.message, pinMessage: pinCheck.message };
    }
    if (paymentMethod === 'gpay' && gpayUtr.trim()) {
      const cleanUtr = normalizeUtr(gpayUtr);
      if (!isValidUtr(cleanUtr)) {
        return {
          error:
            'Enter a valid GPay UTR / transaction reference number (8 to 22 letters or digits), or leave it blank to submit after paying.',
          pinMessage: '',
        };
      }
    }
    return { error: null, pinMessage: pinCheck.message };
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current) return;

    setFormError(null);
    const { error: validationError, pinMessage } = validateForm();
    if (validationError) {
      setFormError(validationError);
      return;
    }

    if (!user) {
      setFormError('Please sign in to place your order securely.');
      return;
    }
    if (!user.emailVerified) {
      setFormError('Your email address must be verified before placing an order.');
      return;
    }

    // Prevent duplicate order submission and reuse pending order code on retry
    let pendingAttempt: { orderCode: string; idempotencyKey: string } | null = null;
    try {
      const prevRaw = sessionStorage.getItem(getUserIdempotencyKey(user.uid));
      if (prevRaw) {
        const prev = JSON.parse(prevRaw) as {
          fingerprint?: string;
          orderCode?: string;
          idempotencyKey?: string;
          submitted?: boolean;
        };
        if (prev.fingerprint === cartFingerprint && prev.orderCode) {
          if (prev.submitted) {
            setFormError(
              `Order ${prev.orderCode} was already placed for this bag. Visit Track Order to view its status and avoid placing a duplicate.`
            );
            return;
          }
          if (prev.idempotencyKey) {
            pendingAttempt = {
              orderCode: prev.orderCode,
              idempotencyKey: prev.idempotencyKey,
            };
          }
        }
      }
    } catch {
      // Non-blocking if sessionStorage is unavailable
    }

    inFlightRef.current = true;
    setSubmitting(true);

    try {
      // Verify live Firestore stock & pricing for products stored in Firestore
      const verifiedItems: {
        productId: string;
        sku: string;
        name: string;
        imageUrl?: string;
        unitPriceInr: number;
        originalPriceInr?: number;
        quantity: number;
        lineTotalInr: number;
        fromFirestore: boolean;
      }[] = [];

      let originalSubtotal = 0;

      for (const c of cart) {
        const localProd = products.find((p) => p.id === c.productId);
        if (!localProd) {
          setFormError('A product in your bag is no longer available.');
          return;
        }

        let unitPrice = getEffectivePrice(localProd);
        let originalPrice = localProd.priceInr;
        let availableStock = localProd.stock;
        let isActive = localProd.isActive;
        let manualOutOfStock = Boolean(localProd.manualOutOfStock);
        let sku = localProd.sku;
        let name = localProd.name;
        let imageUrl = localProd.imageUrl;

        if (localProd.fromFirestore) {
          const snap = await getDoc(doc(db, 'products', localProd.id));
          if (!snap.exists()) {
            setFormError(`${localProd.name} is no longer available in our catalog.`);
            return;
          }
          const d = snap.data();
          availableStock = Number(d.stock ?? 0);
          isActive = Boolean(d.isActive);
          manualOutOfStock = Boolean(d.manualOutOfStock);
          originalPrice = Number(d.priceInr || 0);
          const discountVal =
            typeof d.discountPriceInr === 'number' &&
            d.discountPriceInr > 0 &&
            d.discountPriceInr < originalPrice
              ? d.discountPriceInr
              : 0;
          unitPrice = discountVal > 0 ? discountVal : originalPrice;
          sku = String(d.sku || sku);
          name = String(d.name || name);
          imageUrl = typeof d.imageUrl === 'string' ? d.imageUrl : imageUrl;
        }

        if (!isActive || manualOutOfStock || availableStock <= 0) {
          setFormError(`${name} is currently out of stock. Please update your bag.`);
          return;
        }
        if (c.quantity > availableStock) {
          setFormError(`Only ${availableStock} unit(s) remaining for ${name}.`);
          return;
        }

        originalSubtotal += originalPrice * c.quantity;
        const itemPayload: {
          productId: string;
          sku: string;
          name: string;
          imageUrl?: string;
          unitPriceInr: number;
          originalPriceInr?: number;
          quantity: number;
          lineTotalInr: number;
          fromFirestore: boolean;
        } = {
          productId: localProd.id,
          sku: sku.slice(0, 40),
          name: name.slice(0, 120),
          unitPriceInr: unitPrice,
          quantity: c.quantity,
          lineTotalInr: unitPrice * c.quantity,
          fromFirestore: Boolean(localProd.fromFirestore),
        };
        if (imageUrl && imageUrl.length <= 200000) {
          itemPayload.imageUrl = imageUrl;
        }
        if (originalPrice > unitPrice) {
          itemPayload.originalPriceInr = originalPrice;
        }
        verifiedItems.push(itemPayload);
      }

      const itemCount = verifiedItems.reduce((sum, i) => sum + i.quantity, 0);
      const subtotal = verifiedItems.reduce((sum, i) => sum + i.lineTotalInr, 0);
      const discountInr = Math.max(0, originalSubtotal - subtotal);
      const computedDelivery =
        !settings.deliveryRatesConfigured || subtotal <= 0
          ? 0
          : settings.freeDeliveryThresholdInr > 0 &&
              subtotal >= settings.freeDeliveryThresholdInr
            ? 0
            : Math.max(0, settings.deliveryChargeInr);
      const total = subtotal + computedDelivery;

      const orderCode = pendingAttempt?.orderCode || generateOrderCode();
      const orderId = orderCode.toLowerCase();
      const idempotencyKey = pendingAttempt?.idempotencyKey || `idem_${Date.now()}_${orderId}`;
      const serviceabilityNote = pinMessage.slice(0, 240);
      const cleanUtr = paymentMethod === 'gpay' && gpayUtr.trim() ? normalizeUtr(gpayUtr) : '';

      // Save pending attempt key before calling external relay so retries remain idempotent
      try {
        sessionStorage.setItem(
          getUserIdempotencyKey(user.uid),
          JSON.stringify({
            fingerprint: cartFingerprint,
            orderCode,
            orderId,
            idempotencyKey,
            submitted: false,
          })
        );
      } catch {
        // Ignore sessionStorage restrictions
      }

      const completeSheetsAddress = buildFullAddress({
        houseAddress: houseAddress.trim(),
        street: street.trim(),
        addressLine: addressLine.trim(),
        landmark: landmark.trim(),
        city: city.trim(),
        district,
        pincode: pincode.trim(),
      });
      const cleanCustomerEmail = email.trim().toLowerCase().slice(0, 140);

      // Step 1: Persist the canonical order and inventory atomically in Firestore.
      // Sheets synchronization happens only after this transaction succeeds.
      // COD -> Pending | GPay -> Verification Pending (never auto-marked Paid)
      const initialOrderStatus: OrderRecord['status'] =
        paymentMethod === 'cod' ? 'pending_payment' : 'verification_pending';
      const initialPaymentStatus: PaymentStatus =
        paymentMethod === 'cod' ? 'unpaid' : 'verification_pending';
      const trackingKey = await computeOrderIdTrackingKey(orderCode);
      const orderDateText = new Date().toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      const itemsSummary = verifiedItems
        .map((i) => `${i.name} (x${i.quantity})`)
        .join(', ')
        .slice(0, 580);

      const firestoreItems = verifiedItems.filter((item) => item.fromFirestore);

      const orderPayload: Record<string, unknown> = {
        orderCode,
        idempotencyKey,
        trackingKey,
        ownerId: user.uid,
        customerName: fullName.trim().slice(0, 100),
        mobile: mobile.trim(),
        email: email.trim().slice(0, 140),
        houseAddress: houseAddress.trim().slice(0, 200),
        street: street.trim().slice(0, 200),
        addressLine: addressLine.trim().slice(0, 240),
        landmark: landmark.trim().slice(0, 160),
        city: city.trim().slice(0, 80),
        district,
        state: 'Tamil Nadu',
        pincode: pincode.trim(),
        serviceabilityNote,
        subtotalInr: subtotal,
        discountInr,
        deliveryChargeInr: computedDelivery,
        totalInr: total,
        itemCount,
        status: initialOrderStatus,
        paymentMethod,
        paymentStatus: initialPaymentStatus,
        stockAdjusted: firestoreItems.length > 0,
        notes: notes.trim().slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanUtr) {
        orderPayload.upiUtr = cleanUtr;
        orderPayload.upiApp = 'gpay';
      }

      // Privacy-minimized tracking snapshot keyed by SHA-256(lower(orderCode))
      // No street address, no phone, no email stored here
      const trackingPayload: Record<string, unknown> = {
        orderCode,
        orderId,
        ownerId: user.uid,
        orderDateText,
        status: initialOrderStatus,
        paymentMethod,
        paymentStatus: initialPaymentStatus,
        totalInr: total,
        itemCount,
        itemsSummary,
        city: city.trim().slice(0, 80),
        district,
        pincode: pincode.trim(),
        updatedAt: serverTimestamp(),
      };
      if (cleanUtr) {
        trackingPayload.upiUtr = cleanUtr;
      }

      const savedItemRecords: OrderItemRecord[] = verifiedItems.map(
        ({ fromFirestore: _omit, ...item }) => ({
          orderId,
          ownerId: user.uid,
          ...item,
        })
      );

      const paymentPayload: Record<string, unknown> = {
        orderId,
        ownerId: user.uid,
        gateway: paymentMethod,
        status: paymentMethod === 'cod' ? 'pending' : 'verification_pending',
        amountInr: total,
        currency: 'INR',
        createdAt: serverTimestamp(),
      };
      if (cleanUtr) {
        paymentPayload.upiApp = 'gpay';
        paymentPayload.utrNumber = cleanUtr;
        paymentPayload.submittedAt = serverTimestamp();
      }

      // Atomic Firestore transaction: validates live stock + prevents duplicate stock decrements via stock_events
      await runTransaction(db, async (tx) => {
        const orderRef = doc(db, 'orders', orderId);
        const liveProductUpdates: {
          ref: ReturnType<typeof doc>;
          eventId: string;
          productId: string;
          quantity: number;
          nextStock: number;
        }[] = [];

        for (const item of firestoreItems) {
          const prodRef = doc(db, 'products', item.productId);
          const prodSnap = await tx.get(prodRef);
          if (!prodSnap.exists()) {
            throw new Error(
              `STOCK_ERROR:${item.name} is no longer available in our catalog.`
            );
          }
          const d = prodSnap.data();
          const liveStock = Number(d.stock ?? 0);
          const liveActive = Boolean(d.isActive);
          const liveManualOut = Boolean(d.manualOutOfStock);
          if (!liveActive || liveManualOut || liveStock <= 0) {
            throw new Error(
              `STOCK_ERROR:${item.name} just went out of stock. Please update your bag and try again.`
            );
          }
          if (item.quantity > liveStock) {
            throw new Error(
              `STOCK_ERROR:Only ${liveStock} unit(s) remaining for ${item.name}. Please adjust the quantity in your bag.`
            );
          }
          liveProductUpdates.push({
            ref: prodRef,
            eventId: `dec_${orderId}_${item.productId}`,
            productId: item.productId,
            quantity: item.quantity,
            nextStock: liveStock - item.quantity,
          });
        }

        tx.set(orderRef, orderPayload);
        tx.set(doc(db, 'order_tracking', trackingKey), trackingPayload);

        savedItemRecords.forEach((record, idx) => {
          tx.set(doc(db, 'orders', orderId, 'items', `item_${idx + 1}`), record);
        });

        if (cleanUtr) {
          tx.set(doc(db, 'upi_claims', cleanUtr), {
            utrNumber: cleanUtr,
            orderId,
            ownerId: user.uid,
            amountInr: total,
            createdAt: serverTimestamp(),
          });
        }

        tx.set(doc(db, 'payments', `pay_${orderId}`), paymentPayload);

        for (const upd of liveProductUpdates) {
          tx.set(doc(db, 'stock_events', upd.eventId), {
            orderId,
            productId: upd.productId,
            ownerId: user.uid,
            type: 'decrement',
            quantity: upd.quantity,
            createdAt: serverTimestamp(),
          });
          tx.update(upd.ref, {
            stock: upd.nextStock,
            lastStockEventId: upd.eventId,
            updatedAt: serverTimestamp(),
          });
        }
      });

      // Immediately refresh storefront product cache so stock counts and OUT OF STOCK badges update live
      void refreshProducts();

      // Step 2: Synchronize the already-saved order to the Orders sheet.
      // A Sheets failure does not falsify the Firestore order or decrement stock twice.
      const sheetsPayload = {
          orderId: orderCode,
          ownerId: user.uid,
          idempotencyKey,
          customerName: fullName.trim().slice(0, 100),
          phone: mobile.trim(),
          email: cleanCustomerEmail,
          customerEmail: cleanCustomerEmail,
          fullAddress: completeSheetsAddress.slice(0, 600),
          houseAddress: houseAddress.trim().slice(0, 200),
          street: street.trim().slice(0, 200),
          addressLine: addressLine.trim().slice(0, 240),
          landmark: landmark.trim().slice(0, 160),
          city: city.trim().slice(0, 80),
          district,
          state: 'Tamil Nadu',
          pincode: pincode.trim(),
          paymentMethod,
          upiUtr: cleanUtr,
          notes: notes.trim().slice(0, 400),
          deliveryCharge: computedDelivery,
          discount: discountInr,
          items: verifiedItems.map((i) => ({
            productId: i.productId,
            sku: i.sku,
            name: i.name,
            quantity: i.quantity,
            unitPrice: i.unitPriceInr,
          })),
      };
      queuePendingSheetsOrder(user.uid, orderCode, sheetsPayload);
      const sheetsResponse = await fetch('/api/sheets/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await user.getIdToken()}`,
        },
        body: JSON.stringify(sheetsPayload),
      });

      const sheetsJson = (await sheetsResponse.json().catch(() => ({}))) as {
        ok?: boolean;
        duplicate?: boolean;
        message?: string;
      };

      let sheetsSyncConfirmed = false;
      let sheetsSyncMessage = '';
      if (sheetsResponse.ok && sheetsJson.ok) {
        sheetsSyncConfirmed = true;
        setSheetsSavedToSheet(true);
        sheetsSyncMessage = 'Saved to Google Sheets.';
        removePendingSheetsOrder(user.uid, orderCode);
      } else {
        sheetsSyncMessage =
          sheetsJson.message ||
          'Google Sheets synchronization is pending. Your order is safely saved in Firestore.';
      }

      // Step 2b: Securely save new delivery address ONLY after order saved successfully
      // Never overwrites an existing saved address; uses deterministic address hash ID
      const currentAddressInput = {
        customerName: fullName.trim().slice(0, 100),
        email: email.trim().slice(0, 140),
        mobile: mobile.trim(),
        houseAddress: houseAddress.trim().slice(0, 200),
        street: street.trim().slice(0, 200),
        addressLine: addressLine.trim().slice(0, 240),
        landmark: landmark.trim().slice(0, 160),
        city: city.trim().slice(0, 80),
        district,
        pincode: pincode.trim(),
      };
      const fullFormattedAddress = buildFullAddress(currentAddressInput);
      const shouldSaveAddress =
        saveNewAddress &&
        (addressMode === 'new' ||
          availableAddresses.length === 0 ||
          editedFromSelected);

      if (shouldSaveAddress) {
        const alreadySavedMatch = savedAddresses.some((a) =>
          isSameAddressContent(a, currentAddressInput)
        );
        try {
          const newAddrId = await computeAddressId(currentAddressInput);
          const cleanLabel =
            addressLabel.trim().slice(0, 60) ||
            `${district} - ${pincode.trim()}`.slice(0, 60);
          const newSavedRecord: SavedAddress = {
            id: newAddrId,
            ownerId: user.uid,
            label: cleanLabel,
            customerName: currentAddressInput.customerName,
            email: currentAddressInput.email,
            mobile: currentAddressInput.mobile,
            houseAddress: currentAddressInput.houseAddress,
            street: currentAddressInput.street,
            addressLine: currentAddressInput.addressLine,
            landmark: currentAddressInput.landmark,
            city: currentAddressInput.city,
            district: currentAddressInput.district,
            state: 'Tamil Nadu',
            pincode: currentAddressInput.pincode,
            fullAddress: fullFormattedAddress,
            source: 'saved',
          };

          if (!alreadySavedMatch) {
            const addrRef = doc(db, 'users', user.uid, 'addresses', newAddrId);
            const existingAddrSnap = await getDoc(addrRef);
            if (!existingAddrSnap.exists()) {
              await setDoc(addrRef, {
                ownerId: user.uid,
                label: cleanLabel,
                customerName: currentAddressInput.customerName,
                email: currentAddressInput.email,
                mobile: currentAddressInput.mobile,
                houseAddress: currentAddressInput.houseAddress,
                street: currentAddressInput.street,
                addressLine: currentAddressInput.addressLine,
                landmark: currentAddressInput.landmark,
                city: currentAddressInput.city,
                district: currentAddressInput.district,
                state: 'Tamil Nadu',
                pincode: currentAddressInput.pincode,
                fullAddress: fullFormattedAddress,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            setSavedAddresses((prev) =>
              prev.some((a) => a.id === newAddrId) ? prev : [newSavedRecord, ...prev]
            );
          }
        } catch {
          // Non-blocking: order is already saved safely in Google Sheets & Firestore
        }
      }

      // Step 3: Trigger mandatory Order Confirmation Email (Resend) ONLY after save succeeded
      const websiteUrl = window.location.origin;
      const trackUrl = `${websiteUrl}/?track=${encodeURIComponent(orderCode)}`;
      const paymentStatusLabel =
        initialPaymentStatus === 'verification_pending'
          ? 'Verification Pending'
          : 'Payment Pending';
      let finalNotifResult: NotificationDispatchResult;
      try {
        const notifRes = await fetch('/api/notifications/order-confirmation', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${await user.getIdToken()}`,
          },
          body: JSON.stringify({
            ownerId: user.uid,
            orderId: orderCode,
            orderDate: orderDateText,
            customerName: currentAddressInput.customerName,
            email: currentAddressInput.email,
            phone: currentAddressInput.mobile,
            paymentMethod: PAYMENT_METHOD_LABELS[paymentMethod],
            paymentStatus: paymentStatusLabel,
            total,
            deliveryAddress: fullFormattedAddress,
            items: verifiedItems.map((i) => ({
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
        const notifJson = (await notifRes.json().catch(() => null)) as
          | (NotificationDispatchResult & { message?: string })
          | null;
        if (notifRes.ok && notifJson?.email) {
          finalNotifResult = notifJson;
        } else {
          finalNotifResult = {
            email: {
              configured: Boolean(notifJson?.email?.configured),
              sent: false,
              status: notifJson?.email?.status || 'failed',
              message:
                notifJson?.email?.message ||
                notifJson?.message ||
                'Could not reach the email confirmation service.',
            },
          };
        }
      } catch {
        finalNotifResult = {
          email: {
            configured: false,
            sent: false,
            status: 'failed',
            message: 'Email confirmation could not be delivered right now.',
          },
        };
      }
      setNotificationResult(finalNotifResult);

      // Persist notification status onto the saved order so Admin Dashboard shows delivery state
      // Never fail checkout if status recording encounters a network hiccup
      try {
        await updateDoc(doc(db, 'orders', orderId), {
          emailNotificationStatus: finalNotifResult.email.status,
          emailNotificationNote: (finalNotifResult.email.message || '').slice(0, 240),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Order itself is already safely saved in Google Sheets and Firestore
      }

      try {
        sessionStorage.setItem(
          getUserIdempotencyKey(user.uid),
          JSON.stringify({
            fingerprint: cartFingerprint,
            orderCode,
            orderId,
            idempotencyKey,
            submitted: true,
          })
        );
      } catch {
        // Ignore sessionStorage restrictions
      }

      if (!sheetsSyncConfirmed) {
        console.warn('Order saved, Google Sheets sync pending:', {
          orderCode,
          message: sheetsSyncMessage,
        });
      }

      setConfirmedOrder({
        id: orderId,
        orderCode,
        idempotencyKey,
        trackingKey,
        ownerId: user.uid,
        customerName: fullName.trim().slice(0, 100),
        mobile: mobile.trim(),
        email: email.trim().slice(0, 140),
        houseAddress: houseAddress.trim().slice(0, 200),
        street: street.trim().slice(0, 200),
        addressLine: addressLine.trim().slice(0, 240),
        landmark: landmark.trim().slice(0, 160),
        city: city.trim().slice(0, 80),
        district,
        state: 'Tamil Nadu',
        pincode: pincode.trim(),
        serviceabilityNote,
        subtotalInr: subtotal,
        discountInr,
        deliveryChargeInr: computedDelivery,
        totalInr: total,
        originalSubtotalInr: originalSubtotal,
        itemCount,
        status: initialOrderStatus,
        paymentMethod,
        paymentStatus: initialPaymentStatus,
        upiUtr: cleanUtr || undefined,
        upiApp: cleanUtr ? 'gpay' : undefined,
        notes: notes.trim().slice(0, 500),
        createdAtText: orderDateText,
        items: savedItemRecords,
      });

      clearCart();
      showToast(
        paymentMethod === 'cod'
          ? `Order ${orderCode} saved — Cash on Delivery (Payment Pending).${sheetsSyncConfirmed ? '' : ' Google Sheets sync pending.'}`
          : `Order ${orderCode} saved — GPay (Verification Pending).${sheetsSyncConfirmed ? '' : ' Google Sheets sync pending.'}`
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      // Log structured context without crashing the checkout page to ErrorBoundary
      const errCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      const errMessage = error instanceof Error ? error.message : String(error);
      console.error('Checkout order write failed:', {
        operationType: OperationType.WRITE,
        path: 'orders',
        code: errCode,
        message: errMessage,
        userId: user?.uid,
      });
      if (errMessage.startsWith('STOCK_ERROR:')) {
        setFormError(errMessage.slice('STOCK_ERROR:'.length).trim());
        void refreshProducts();
      } else if (errMessage.startsWith('ORDER_EXISTS:')) {
        setFormError(errMessage.slice('ORDER_EXISTS:'.length).trim());
      } else if (errCode === 'already-exists') {
        setFormError(
          'That GPay UTR / reference number has already been used for another order. Please check your receipt or leave it blank to submit later.'
        );
      } else if (errCode === 'permission-denied' || errMessage.toLowerCase().includes('permission')) {
        setFormError(
          'Your order could not be saved because Firebase rejected the order write. Check that your account is signed in and verified, then try again. No duplicate order was created.'
        );
      } else {
        setFormError(
          'Could not submit your order right now. Please check your internet connection and try again.'
        );
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const whatsappSummary = () => {
    const itemsText = cart
      .map((item) => {
        const p = products.find((x) => x.id === item.productId);
        if (!p) return '';
        return `- ${p.name} (${p.sku}) × ${item.quantity} = ${formatInr(getEffectivePrice(p) * item.quantity)}`;
      })
      .filter(Boolean)
      .join('\n');

    const addrParts = [houseAddress, street, addressLine, landmark ? `Landmark: ${landmark}` : '']
      .filter(Boolean)
      .join(', ');

    return buildWhatsAppLink(
      `Hello SWES COLLECTIONS! I would like assistance with this order (${PAYMENT_METHOD_LABELS[paymentMethod]}):\n\n${itemsText}\n\nSubtotal: ${formatInr(cartSubtotal)}${cartDiscount > 0 ? `\nDiscount: -${formatInr(cartDiscount)}` : ''}\nDelivery: ${settings.deliveryRatesConfigured ? (deliveryCharge === 0 ? 'Free' : formatInr(deliveryCharge)) : 'To be confirmed'}\nTotal: ${formatInr(cartTotal)}\n\nCustomer: ${fullName || 'Not entered'}\nMobile: ${mobile || 'Not entered'}\nAddress: ${addrParts}, ${city}, ${district}, Tamil Nadu - ${pincode}`
    );
  };

  // Order Confirmation Page (shown ONLY after successful Google Sheets + Firestore save)
  if (confirmedOrder) {
    const isCod = confirmedOrder.paymentMethod === 'cod';
    const methodLabel =
      PAYMENT_METHOD_LABELS[(confirmedOrder.paymentMethod || 'upi') as PaymentMethod] || 'UPI';
    const isPaidVerified = confirmedOrder.paymentStatus === 'paid_verified';
    const isVerificationPending = confirmedOrder.paymentStatus === 'verification_pending';
    const fullAddr = [
      confirmedOrder.houseAddress,
      confirmedOrder.street,
      confirmedOrder.addressLine,
      confirmedOrder.landmark ? `Landmark: ${confirmedOrder.landmark}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    const supportLink = buildWhatsAppLink(
      `Hello SWES COLLECTIONS! I just placed order ${confirmedOrder.orderCode}.\nCustomer: ${confirmedOrder.customerName}\nDistrict: ${confirmedOrder.district}, Pincode: ${confirmedOrder.pincode}\nTotal: ${formatInr(confirmedOrder.totalInr)}\nPayment Method: ${methodLabel}\nPayment Status: ${
        isPaidVerified
          ? 'Paid'
          : isVerificationPending
            ? `Verification Pending${confirmedOrder.upiUtr ? ` (UTR: ${confirmedOrder.upiUtr})` : ''}`
            : 'Payment Pending'
      }\nPlease assist me with the next steps.`
    );

    return (
      <main className="bg-[#FCF9F7] min-h-screen py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto bg-white border border-[#E6D3D8] p-6 sm:p-10 space-y-8">
          <div className="text-center border-b border-[#E6D3D8] pb-6">
            {isPaidVerified ? (
              <CheckCircle2 className="w-11 h-11 text-[#2D6A4F] mx-auto mb-4 stroke-[1.5]" />
            ) : (
              <Clock className="w-11 h-11 text-[#A94B65] mx-auto mb-4 stroke-[1.5]" />
            )}
            <h1 className="font-serif text-3xl sm:text-4xl font-medium text-[#2D2226] mb-2">
              {isPaidVerified
                ? 'Thank you for shopping with SWES COLLECTIONS!'
                : isVerificationPending
                  ? 'Order Placed — Verification Pending'
                  : 'Order Placed — Payment Pending'}
            </h1>
            <p className="text-sm text-[#6B555B] max-w-xl mx-auto leading-relaxed">
              {isPaidVerified
                ? 'Your payment has been manually verified and your order is confirmed for processing.'
                : isCod
                  ? 'Your Cash on Delivery order has been saved successfully. Status remains Payment Pending until delivery and payment collection are confirmed by our team.'
                  : confirmedOrder.upiUtr
                    ? 'Your GPay order has been saved with your UTR reference and is awaiting manual verification by SWES COLLECTIONS before moving to Confirmed.'
                    : 'Your GPay order has been saved as Verification Pending. Complete your GPay payment below and submit your UTR reference number for manual verification.'}
            </p>
            {!sheetsSavedToSheet && (
              <p className="mt-3 text-xs font-medium text-[#8D3A51]">
                Your order is safely saved in SWES. Google Sheets synchronization is pending retry.
              </p>
            )}
            <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-[#F8E9EC] border border-[#E6D3D8]">
              <span className="text-xs text-[#6B555B]">Order ID:</span>
              <strong className="font-mono text-sm text-[#2D2226]">
                {confirmedOrder.orderCode}
              </strong>
            </div>
          </div>

          {/* Calm customer confirmation status — never exposes missing server secrets or "Not Configured" */}
          <div className="bg-[#FCF9F7] border border-[#E6D3D8] p-4 space-y-2 text-xs text-[#5A464C]">
            <p className="font-medium text-[#2D2226]">
              Estimated delivery: 3–4 days{' '}
              <span className="font-normal text-[#6B555B]">
                (estimate only, not a guaranteed delivery date)
              </span>
            </p>
            <p className="leading-relaxed">
              You can track your order anytime on our{' '}
              <button
                type="button"
                onClick={() => navigate({ page: 'track', orderCode: confirmedOrder.orderCode })}
                className="text-[#A94B65] font-medium underline cursor-pointer"
              >
                Track Order
              </button>{' '}
              page using Order ID <strong className="font-mono text-[#2D2226]">{confirmedOrder.orderCode}</strong> and your registered mobile number.
            </p>
            {notificationResult?.email.sent ? (
              <p className="flex items-center gap-1.5 text-[#2D6A4F] font-medium pt-1">
                <Mail className="w-3.5 h-3.5 shrink-0" />
                Confirmation email sent to {confirmedOrder.email}.
              </p>
            ) : (
              <p className="flex items-center gap-1.5 text-[#8D6E2E] pt-1">
                <Mail className="w-3.5 h-3.5 shrink-0" />
                Order saved safely. Confirmation email to {confirmedOrder.email} is pending delivery — our team will follow up if needed.
              </p>
            )}
          </div>

          {/* Show Direct UPI / GPay Payment Panel only for GPay/UPI orders */}
          {!isCod && (
            <UpiPaymentPanel
              order={confirmedOrder}
              onPaymentSubmitted={({ upiUtr, upiApp }) => {
                setConfirmedOrder((prev) =>
                  prev
                    ? {
                        ...prev,
                        status: 'verification_pending',
                        paymentStatus: 'verification_pending',
                        upiUtr,
                        upiApp,
                      }
                    : prev
                );
              }}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
            <div className="bg-[#FCF9F7] border border-[#E6D3D8] p-5 space-y-1.5">
              <p className="text-xs uppercase tracking-[0.12em] text-[#8D3A51] font-medium mb-2">
                Delivery Details
              </p>
              <p className="font-medium text-[#2D2226]">{confirmedOrder.customerName}</p>
              <p className="text-[#5A464C] font-mono text-xs">{confirmedOrder.mobile}</p>
              <p className="text-[#5A464C] text-xs">{confirmedOrder.email}</p>
              <p className="text-[#5A464C] text-xs pt-1 leading-relaxed">{fullAddr}</p>
              <p className="text-[#2D2226] text-xs font-medium">
                {confirmedOrder.city}, {confirmedOrder.district}, {confirmedOrder.state} -{' '}
                {confirmedOrder.pincode}
              </p>
              {confirmedOrder.serviceabilityNote && (
                <p className="text-[11px] text-[#8D3A51] pt-1">
                  {confirmedOrder.serviceabilityNote}
                </p>
              )}
            </div>

            <div className="bg-[#FCF9F7] border border-[#E6D3D8] p-5 space-y-2">
              <p className="text-xs uppercase tracking-[0.12em] text-[#8D3A51] font-medium mb-2">
                Order &amp; Payment Status
              </p>
              <p className="text-xs text-[#5A464C]">
                Method: <strong className="text-[#2D2226]">{methodLabel}</strong>
              </p>
              <p className="text-sm font-medium text-[#2D2226]">
                {isPaidVerified
                  ? 'Paid & Verified'
                  : isVerificationPending
                    ? 'Verification Pending'
                    : 'Payment Pending'}
              </p>
              <p className="text-xs text-[#6B555B] leading-relaxed">
                {isPaidVerified && confirmedOrder.paymentTransactionId
                  ? `Verified Reference: ${confirmedOrder.paymentTransactionId}`
                  : isCod
                    ? 'Pay in cash when your order arrives. Our team will contact you to confirm delivery availability before dispatch.'
                    : isVerificationPending && confirmedOrder.upiUtr
                      ? `Submitted UTR: ${confirmedOrder.upiUtr}. Confirmed only after manual admin check.`
                      : 'GPay orders remain Verification Pending until your payment is manually verified by our team.'}
              </p>
            </div>
          </div>

          <div>
            <h2 className="font-serif text-2xl font-medium text-[#2D2226] mb-3">
              Products Ordered ({confirmedOrder.itemCount})
            </h2>
            <ul className="divide-y divide-[#F0E3E7] border-t border-b border-[#E6D3D8]">
              {confirmedOrder.items.map((item) => (
                <li
                  key={`${item.productId}_${item.sku}`}
                  className="py-3.5 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {item.imageUrl ? (
                      <div className="w-12 h-12 bg-[#F5EDE8] shrink-0 overflow-hidden">
                        <SmartImage src={item.imageUrl} alt={item.name} />
                      </div>
                    ) : null}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#2D2226] truncate">
                        {item.name}
                      </p>
                      <p className="text-xs text-[#6B555B]">
                        Qty: {item.quantity} × {formatInr(item.unitPriceInr)}
                        {item.originalPriceInr && item.originalPriceInr > item.unitPriceInr ? (
                          <span className="line-through ml-1.5 text-[#9A848B]">
                            {formatInr(item.originalPriceInr)}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-sm font-medium text-[#2D2226] shrink-0">
                    {formatInr(item.lineTotalInr)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2 text-sm max-w-sm ml-auto">
            <div className="flex justify-between text-[#6B555B]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums text-[#2D2226]">
                {formatInr(confirmedOrder.originalSubtotalInr)}
              </span>
            </div>
            {(confirmedOrder.discountInr || 0) > 0 && (
              <div className="flex justify-between text-[#2D6A4F]">
                <span>Discount Saved</span>
                <span className="font-mono tabular-nums">
                  −{formatInr(confirmedOrder.discountInr || 0)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[#6B555B]">
              <span>Delivery Charges</span>
              <span className="font-mono tabular-nums text-[#2D2226]">
                {settings.deliveryRatesConfigured
                  ? confirmedOrder.deliveryChargeInr === 0
                    ? 'Free'
                    : formatInr(confirmedOrder.deliveryChargeInr)
                  : 'To be confirmed'}
              </span>
            </div>
            <div className="flex justify-between pt-3 border-t border-[#E6D3D8] items-baseline">
              <span className="font-serif text-xl font-medium">Total Payable</span>
              <span className="font-mono tabular-nums text-lg font-semibold text-[#2D2226]">
                {formatInr(confirmedOrder.totalInr)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-4 border-t border-[#E6D3D8]">
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', slug: 'all' })}
              className="px-6 py-2.5 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] cursor-pointer"
            >
              Continue Shopping
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'track' })}
              className="px-6 py-2.5 bg-[#2D2226] text-white text-xs font-medium hover:bg-[#A94B65] cursor-pointer"
            >
              Track Order
            </button>
            <a
              href={supportLink}
              target="_blank"
              rel="noopener noreferrer"
              className="px-6 py-2.5 border border-[#2D2226] text-[#2D2226] text-xs font-medium hover:bg-[#F5EDE8] inline-flex items-center gap-2"
            >
              <MessageCircle className="w-4 h-4" />
              WhatsApp Support
            </a>
          </div>
        </div>
      </main>
    );
  }

  if (!authReady || authChecking) {
    return (
      <main className="bg-[#FCF9F7] min-h-screen py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto text-sm text-[#68525A]">Checking sign-in status...</div>
      </main>
    );
  }

  if (!user || !user.emailVerified) {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('swes_post_login_checkout', '/checkout');
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('swes-open-account', { detail: { mode: 'signin' } }));
      }, 0);
    }
    return (
      <main className="bg-[#FCF9F7] min-h-screen py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto border border-[#E6D3D8] bg-white p-6 text-center">
          <h1 className="font-serif text-2xl text-[#2D2226] mb-2">Sign in to continue</h1>
          <p className="text-sm text-[#68525A]">You must sign in with an email account before entering checkout details.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="bg-[#FCF9F7] min-h-screen py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto">
        <h1 className="font-serif text-4xl font-medium text-[#2D2226] mb-2">Checkout</h1>
        <p className="text-sm text-[#6B555B] mb-8">
          Deliveries are supported within Tamil Nadu, India. Availability is verified per pincode before dispatch.
        </p>

        {/* Payment Options Callout */}
        <div className="mb-8 bg-[#F8E9EC] border border-[#E6D3D8] p-5 flex items-start gap-3">
          <Smartphone className="w-5 h-5 text-[#8D3A51] shrink-0 mt-0.5" />
          <div className="text-sm text-[#2D2226]">
            <p className="font-medium">
              Cash on Delivery &amp; GPay Accepted
            </p>
            <p className="text-xs text-[#6B555B] mt-1 leading-relaxed">
              Cash on Delivery orders save as <strong className="font-medium text-[#2D2226]">Payment Pending</strong>. GPay orders save as <strong className="font-medium text-[#2D2226]">Verification Pending</strong> until our team manually verifies your transfer.
            </p>
          </div>
        </div>

        <form
          onSubmit={handlePlaceOrder}
          noValidate
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
        >
          <div className="lg:col-span-7 bg-white border border-[#E6D3D8] p-6 sm:p-8 space-y-5">
            <h2 className="font-serif text-2xl font-medium text-[#2D2226] pb-3 border-b border-[#E6D3D8]">
              Customer &amp; Delivery Address
            </h2>

            {formError && (
              <div
                role="alert"
                className="p-3 bg-[#FFF1F2] border border-[#F5C6CE] text-xs text-[#8D3A51] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  Customer Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  Mobile Number (10 digits) *
                </label>
                <input
                  type="tel"
                  required
                  inputMode="numeric"
                  maxLength={10}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
                  placeholder="9876543210"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono focus:outline-none focus:border-[#A94B65]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                Email Address *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
              />
              <p className="text-[11px] text-[#6B555B] mt-1">
                Required — your order confirmation with full order details will be sent automatically to this email.
              </p>
            </div>

            {/* Returning Customer: Choose Delivery Address */}
            {addressesLoaded && availableAddresses.length > 0 && (
              <div className="p-4 bg-[#FCF9F7] border border-[#E6D3D8] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#8D3A51] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" />
                    Choose Delivery Address
                  </p>
                  <button
                    type="button"
                    onClick={handleAddNewAddress}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                      addressMode === 'new'
                        ? 'bg-[#2D2226] border-[#2D2226] text-white'
                        : 'bg-white border-[#2D2226] text-[#2D2226] hover:bg-[#F5EDE8]'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add New Address
                  </button>
                </div>

                <div className="space-y-2.5">
                  {availableAddresses.map((addr) => {
                    const isSelected = addressMode === 'saved' && selectedAddressId === addr.id;
                    const isEditing = editingAddressId === addr.id && editDraft !== null;
                    const isConfirmingDelete = pendingDeleteAddrId === addr.id;
                    return (
                      <div
                        key={addr.id}
                        className={`p-3.5 border transition-colors bg-white space-y-3 ${
                          isSelected ? 'border-[#A94B65] bg-[#FDF7F8]' : 'border-[#E6D3D8]'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5 text-xs text-[#5A464C] min-w-0 flex-1">
                            <p className="font-medium text-[#2D2226] flex flex-wrap items-center gap-2">
                              <span>{addr.customerName}</span>
                              {addr.label ? (
                                <span className="text-[10px] font-normal px-1.5 py-0.5 bg-[#F8E9EC] text-[#8D3A51] border border-[#E6D3D8]">
                                  {addr.label}
                                </span>
                              ) : null}
                            </p>
                            <p className="font-mono text-[11px] text-[#6B555B]">
                              {addr.mobile} · {addr.email}
                            </p>
                            <p className="leading-relaxed pt-0.5">
                              {addr.fullAddress ||
                                buildFullAddress({
                                  houseAddress: addr.houseAddress,
                                  street: addr.street,
                                  addressLine: addr.addressLine,
                                  landmark: addr.landmark,
                                  city: addr.city,
                                  district: addr.district,
                                  pincode: addr.pincode,
                                })}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleUseSavedAddress(addr)}
                              className={`px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#A94B65] border-[#A94B65] text-white'
                                  : 'bg-[#F8E9EC] border-[#A94B65] text-[#8D3A51] hover:bg-[#A94B65] hover:text-white'
                              }`}
                            >
                              {isSelected ? 'Selected' : 'Use This Address'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                isEditing ? handleCancelEditAddress() : handleStartEditAddress(addr)
                              }
                              aria-label="Edit saved address"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#E6D3D8] text-[#5A464C] hover:text-[#8D3A51] hover:border-[#A94B65] cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            {addr.source === 'saved' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAddressId(null);
                                  setEditDraft(null);
                                  setPendingDeleteAddrId(isConfirmingDelete ? null : addr.id);
                                }}
                                aria-label="Delete saved address"
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs border border-[#E6D3D8] text-[#7D656C] hover:text-[#8D3A51] hover:border-[#A94B65] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {isConfirmingDelete && (
                          <div className="p-3 bg-[#FFF4F6] border border-[#F0D3DA] flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-[#8D3A51]">
                              Delete this saved address? Past orders will keep their original delivery address.
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={deletingAddrId === addr.id}
                                onClick={() => setPendingDeleteAddrId(null)}
                                className="px-3 py-1 border border-[#E6D3D8] bg-white text-[#2D2226] hover:bg-[#FCF9F7] cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={deletingAddrId === addr.id}
                                onClick={() => void handleConfirmDeleteSavedAddress(addr)}
                                className="px-3 py-1 bg-[#8D3A51] text-white font-medium hover:bg-[#6E2B3E] disabled:opacity-50 cursor-pointer"
                              >
                                {deletingAddrId === addr.id ? 'Deleting...' : 'Confirm Delete'}
                              </button>
                            </div>
                          </div>
                        )}

                        {isEditing && editDraft && (
                          <div className="p-3.5 bg-[#FCF9F7] border border-[#E6D3D8] space-y-2.5 text-xs">
                            <div className="flex items-center justify-between">
                              <p className="font-medium text-[#2D2226]">Edit Saved Address</p>
                              <button
                                type="button"
                                onClick={handleCancelEditAddress}
                                aria-label="Close edit form"
                                className="p-1 text-[#6B555B] hover:text-[#2D2226] cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <input
                                type="text"
                                maxLength={60}
                                value={editDraft.label}
                                onChange={(e) => setEditDraft({ ...editDraft, label: e.target.value })}
                                placeholder="Label (e.g. Home, Office)"
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white focus:outline-none focus:border-[#A94B65]"
                              />
                              <input
                                type="text"
                                maxLength={100}
                                value={editDraft.customerName}
                                onChange={(e) => setEditDraft({ ...editDraft, customerName: e.target.value })}
                                placeholder="Full Name *"
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white focus:outline-none focus:border-[#A94B65]"
                              />
                              <input
                                type="tel"
                                maxLength={10}
                                value={editDraft.mobile}
                                onChange={(e) => setEditDraft({ ...editDraft, mobile: e.target.value.replace(/\D/g, '') })}
                                placeholder="Mobile Number (10 digits) *"
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white font-mono focus:outline-none focus:border-[#A94B65]"
                              />
                              <input
                                type="email"
                                maxLength={140}
                                value={editDraft.email}
                                onChange={(e) => setEditDraft({ ...editDraft, email: e.target.value })}
                                placeholder="Email Address *"
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white focus:outline-none focus:border-[#A94B65]"
                              />
                              <input
                                type="text"
                                maxLength={200}
                                value={editDraft.houseAddress}
                                onChange={(e) => setEditDraft({ ...editDraft, houseAddress: e.target.value })}
                                placeholder="House / Door No. *"
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white focus:outline-none focus:border-[#A94B65]"
                              />
                              <input
                                type="text"
                                maxLength={200}
                                value={editDraft.street}
                                onChange={(e) => setEditDraft({ ...editDraft, street: e.target.value })}
                                placeholder="Street Name *"
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white focus:outline-none focus:border-[#A94B65]"
                              />
                              <input
                                type="text"
                                maxLength={240}
                                value={editDraft.addressLine}
                                onChange={(e) => setEditDraft({ ...editDraft, addressLine: e.target.value })}
                                placeholder="Area / Colony"
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white focus:outline-none focus:border-[#A94B65]"
                              />
                              <input
                                type="text"
                                maxLength={160}
                                value={editDraft.landmark}
                                onChange={(e) => setEditDraft({ ...editDraft, landmark: e.target.value })}
                                placeholder="Landmark (optional)"
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white focus:outline-none focus:border-[#A94B65]"
                              />
                              <select
                                value={editDraft.district}
                                onChange={(e) => setEditDraft({ ...editDraft, district: e.target.value })}
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white focus:outline-none focus:border-[#A94B65]"
                              >
                                <option value="">Select District *</option>
                                {TAMIL_NADU_DISTRICTS.map((d) => (
                                  <option key={d} value={d}>
                                    {d}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                maxLength={80}
                                value={editDraft.city}
                                onChange={(e) => setEditDraft({ ...editDraft, city: e.target.value })}
                                placeholder="City / Town *"
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white focus:outline-none focus:border-[#A94B65]"
                              />
                              <input
                                type="text"
                                maxLength={6}
                                inputMode="numeric"
                                value={editDraft.pincode}
                                onChange={(e) => setEditDraft({ ...editDraft, pincode: e.target.value.replace(/\D/g, '') })}
                                placeholder="Pincode (6 digits) *"
                                className="px-2.5 py-2 border border-[#E6D3D8] bg-white font-mono focus:outline-none focus:border-[#A94B65]"
                              />
                            </div>
                            {editError && (
                              <p className="text-[11px] text-[#8D3A51]">{editError}</p>
                            )}
                            <div className="flex items-center justify-end gap-2 pt-1">
                              <button
                                type="button"
                                disabled={savingEdit}
                                onClick={handleCancelEditAddress}
                                className="px-3 py-1.5 border border-[#E6D3D8] bg-white text-[#2D2226] hover:bg-[#F5EDE8] cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={savingEdit}
                                onClick={() => void handleSaveEditedAddress(addr)}
                                className="px-3.5 py-1.5 bg-[#A94B65] text-white font-medium hover:bg-[#8D3A51] disabled:opacity-50 cursor-pointer"
                              >
                                {savingEdit ? 'Saving...' : 'Save Changes'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  House / Door Number *
                </label>
                <input
                  type="text"
                  required
                  value={houseAddress}
                  onChange={(e) => setHouseAddress(e.target.value)}
                  placeholder="e.g. 12A, Rose Villa"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  Street Name *
                </label>
                <input
                  type="text"
                  required
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  placeholder="e.g. Anna Nagar Main Road"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                Address Line / Area
              </label>
              <input
                type="text"
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
                placeholder="Area, Colony, or Apartment details"
                className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  State
                </label>
                <input
                  type="text"
                  value="Tamil Nadu"
                  readOnly
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#F5EDE8] text-sm text-[#5A464C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  District *
                </label>
                <select
                  required
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  aria-label="Tamil Nadu District"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65] cursor-pointer"
                >
                  <option value="">Select District</option>
                  {TAMIL_NADU_DISTRICTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  City / Town *
                </label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Enter city or town"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  Pincode (6 digits) *
                </label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => {
                    setPincode(e.target.value.replace(/\D/g, ''));
                    if (pinMsg) setPinMsg(null);
                  }}
                  onBlur={handlePincodeBlur}
                  placeholder="e.g. 600001"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm font-mono focus:outline-none focus:border-[#A94B65]"
                />
                {pinMsg && (
                  <p
                    className={`text-xs mt-1.5 ${
                      pinMsg.status === 'yes'
                        ? 'text-[#2D6A4F]'
                        : pinMsg.status === 'check_required'
                          ? 'text-[#8D6E2E]'
                          : 'text-[#8D3A51]'
                    }`}
                  >
                    {pinMsg.text}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                  Landmark (optional)
                </label>
                <input
                  type="text"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="Near temple, park, or bus stop"
                  className="w-full px-3 py-2.5 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
                />
              </div>
            </div>

            {(addressMode === 'new' || availableAddresses.length === 0 || editedFromSelected) && (
              <div className="p-3.5 bg-[#FCF9F7] border border-[#E6D3D8] space-y-2.5">
                <label className="flex items-start gap-2.5 text-xs text-[#2D2226] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveNewAddress}
                    onChange={(e) => setSaveNewAddress(e.target.checked)}
                    className="mt-0.5 accent-[#A94B65]"
                  />
                  <span>
                    Save this delivery address for future orders
                    {editedFromSelected && (
                      <span className="block text-[11px] text-[#6B555B] mt-0.5">
                        Saved as a separate new address — your previously saved address will not be overwritten.
                      </span>
                    )}
                  </span>
                </label>
                {saveNewAddress && (
                  <input
                    type="text"
                    maxLength={60}
                    value={addressLabel}
                    onChange={(e) => setAddressLabel(e.target.value)}
                    placeholder="Optional label (e.g. Home, Office, Hostel)"
                    className="w-full px-3 py-2 border border-[#E6D3D8] bg-white text-xs focus:outline-none focus:border-[#A94B65]"
                  />
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#2D2226] mb-1.5">
                Order Notes (optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Gift note or delivery preference..."
                className="w-full px-3 py-2 border border-[#E6D3D8] bg-[#FCF9F7] text-sm focus:outline-none focus:border-[#A94B65]"
              />
            </div>
          </div>

          <aside className="lg:col-span-5 bg-white border border-[#E6D3D8] p-6 sm:p-8 space-y-5">
            <h2 className="font-serif text-2xl font-medium text-[#2D2226] pb-3 border-b border-[#E6D3D8]">
              Order Summary
            </h2>

            {cart.length === 0 ? (
              <div className="space-y-3">
                <p className="text-sm text-[#6B555B]">No items in your bag.</p>
                <button
                  type="button"
                  onClick={() => navigate({ page: 'collection', slug: 'all' })}
                  className="px-4 py-2 border border-[#2D2226] text-xs font-medium text-[#2D2226] hover:bg-[#F5EDE8] cursor-pointer"
                >
                  Browse Collections
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-[#F0E3E7] text-sm max-h-72 overflow-y-auto pr-1">
                {cart.map((item) => {
                  const p = products.find((x) => x.id === item.productId);
                  if (!p) return null;
                  const effective = getEffectivePrice(p);
                  const hasDiscount = effective < p.priceInr;
                  return (
                    <li key={item.productId} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-12 bg-[#F5EDE8] shrink-0 overflow-hidden">
                          <SmartImage
                            src={p.imageUrl}
                            alt={p.name}
                            objectPosition={p.imagePosition}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[#2D2226] font-medium truncate">{p.name}</p>
                          <p className="text-xs text-[#6B555B]">
                            Qty {item.quantity} × {formatInr(effective)}
                            {hasDiscount && (
                              <span className="line-through ml-1.5 text-[#9A848B]">
                                {formatInr(p.priceInr)}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono tabular-nums text-[#2D2226] shrink-0">
                        {formatInr(effective * item.quantity)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="pt-3 border-t border-[#E6D3D8] space-y-2 text-sm">
              <div className="flex justify-between text-[#6B555B]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums text-[#2D2226]">
                  {formatInr(cartOriginalSubtotal)}
                </span>
              </div>
              {cartDiscount > 0 && (
                <div className="flex justify-between text-[#2D6A4F]">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">
                    −{formatInr(cartDiscount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-[#6B555B]">
                <span>Delivery Charges</span>
                <span className="font-mono tabular-nums text-[#2D2226]">
                  {settings.deliveryRatesConfigured
                    ? deliveryCharge === 0
                      ? 'Free'
                      : formatInr(deliveryCharge)
                    : 'To be confirmed'}
                </span>
              </div>
              <div className="flex justify-between pt-3 border-t border-[#F0E3E7] items-baseline">
                <span className="font-serif text-xl font-medium">Total Payable</span>
                <span className="font-mono tabular-nums text-lg font-semibold text-[#2D2226]">
                  {formatInr(cartTotal)}
                </span>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="pt-3 border-t border-[#E6D3D8] space-y-3">
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#8D3A51]">
                Payment Method *
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('cod')}
                  aria-pressed={paymentMethod === 'cod'}
                  className={`p-3 text-left border transition-colors cursor-pointer ${
                    paymentMethod === 'cod'
                      ? 'bg-[#F8E9EC] border-[#A94B65] text-[#2D2226]'
                      : 'bg-[#FCF9F7] border-[#E6D3D8] text-[#5A464C] hover:border-[#C9A3AE]'
                  }`}
                >
                  <p className="text-xs font-medium flex items-center gap-1.5">
                    <Banknote className="w-3.5 h-3.5 text-[#A94B65]" />
                    Cash on Delivery
                  </p>
                  <p className="text-[11px] text-[#6B555B] mt-0.5">Payment Pending</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('gpay')}
                  aria-pressed={paymentMethod === 'gpay'}
                  className={`p-3 text-left border transition-colors cursor-pointer ${
                    paymentMethod === 'gpay'
                      ? 'bg-[#F8E9EC] border-[#A94B65] text-[#2D2226]'
                      : 'bg-[#FCF9F7] border-[#E6D3D8] text-[#5A464C] hover:border-[#C9A3AE]'
                  }`}
                >
                  <p className="text-xs font-medium flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#A94B65]" />
                    GPay (Google Pay)
                  </p>
                  <p className="text-[11px] text-[#6B555B] mt-0.5">Verification Pending</p>
                </button>
              </div>

              {paymentMethod === 'gpay' && (
                <div className="p-3.5 bg-[#FCF9F7] border border-[#E6D3D8] space-y-3 text-xs">
                  {upiConfigured ? (
                    <div className="space-y-2">
                      <p className="text-[#5A464C]">
                        Pay <strong className="font-mono text-[#2D2226]">{formatInr(cartTotal)}</strong> to UPI ID:
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-[#E6D3D8] px-3 py-2">
                        <span className="font-mono font-medium text-[#2D2226] break-all">
                          {settings.upiId}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyCheckoutUpi}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-[#F5EDE8] hover:bg-[#EBDCE1] text-[11px] font-medium text-[#2D2226] cursor-pointer"
                        >
                          {copiedUpi ? (
                            <Check className="w-3 h-3 text-[#2D6A4F]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedUpi ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <a
                        href={buildUpiIntentUrl('gpay', {
                          upiId: settings.upiId,
                          payeeName: settings.upiPayeeName || settings.brandName,
                          amountInr: cartTotal,
                          orderCode: 'SWES-ORDER',
                        })}
                        className="inline-block text-[11px] font-medium text-[#8D3A51] underline hover:text-[#2D2226]"
                      >
                        Open GPay App ({formatInr(cartTotal)})
                      </a>
                    </div>
                  ) : (
                    <p className="text-[#5A464C] leading-relaxed">
                      UPI ID is pending setup in Admin → UPI Setup. You can still place your GPay order now — it will save as <strong>Verification Pending</strong>, and our team will share payment details on WhatsApp.
                    </p>
                  )}

                  <div>
                    <label className="block text-[11px] font-medium text-[#2D2226] mb-1">
                      GPay UTR / Reference No. (Optional — can also submit on next screen)
                    </label>
                    <input
                      type="text"
                      maxLength={22}
                      value={gpayUtr}
                      onChange={(e) => setGpayUtr(normalizeUtr(e.target.value))}
                      placeholder="e.g. 435612345678"
                      className="w-full px-3 py-2 border border-[#E6D3D8] bg-white text-xs font-mono uppercase focus:outline-none focus:border-[#A94B65]"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3 pt-2">
              {(() => {
                const unavailableItem = cart.find((c) => {
                  const p = products.find((prod) => prod.id === c.productId);
                  return !p || !isProductInStock(p) || c.quantity > p.stock;
                });
                const hasUnavailable = Boolean(unavailableItem);
                return (
                  <>
                    {hasUnavailable && (
                      <p className="text-[11px] font-medium text-[#8D3A51] bg-[#FFF1F2] border border-[#F5C6CE] px-3 py-2 text-center">
                        One or more items in your bag are now out of stock or exceed available quantity. Please return to your bag to update before ordering.
                      </p>
                    )}
                    {!user ? (
                      <button
                        type="button"
                        onClick={() => {
                          setFormError('Please sign in to place your order securely.');
                          signInGoogle();
                        }}
                        className="w-full py-3 px-4 bg-[#2D2226] text-white text-xs font-medium hover:bg-[#A94B65] transition-colors cursor-pointer"
                      >
                        Sign in to Place Order
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={submitting || cart.length === 0 || hasUnavailable}
                        className="w-full py-3 px-4 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {submitting
                          ? 'Placing Order...'
                          : paymentMethod === 'cod'
                            ? 'Place Order (Cash on Delivery)'
                            : 'Place Order (GPay)'}
                      </button>
                    )}
                  </>
                );
              })()}

              <p className="text-[11px] text-[#6B555B] text-center leading-relaxed">
                {paymentMethod === 'cod' ? (
                  <>
                    Saved as <strong className="font-medium text-[#2D2226]">Payment Pending</strong>. Pay cash upon delivery in Tamil Nadu.
                  </>
                ) : (
                  <>
                    Saved as <strong className="font-medium text-[#2D2226]">Verification Pending</strong>. Never marked Paid until manually verified by our team.
                  </>
                )}
              </p>

              <a
                href={whatsappSummary()}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 border border-[#2D2226] text-[#2D2226] text-xs font-medium hover:bg-[#F5EDE8] transition-colors inline-flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp Support (+91 8870315002)
              </a>
            </div>
          </aside>
        </form>
      </div>
    </main>
  );
}
