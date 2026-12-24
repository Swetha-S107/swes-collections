import {
  useCallback,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  inMemoryPersistence,
  setPersistence,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { COLLECTIONS, DEFAULT_STORE_SETTINGS, DEMO_PRODUCTS } from '../data/catalog';
import { isProductInStock } from '../lib/inventory';
import { getEffectivePrice } from '../lib/pricing';
import { clearLegacyGuestAddresses } from '../lib/addresses';
import type {
  CartItem,
  CollectionDef,
  IntegrationsStatus,
  Product,
  RazorpayStatus,
  RouteView,
  StoreSettings,
} from '../types';



interface StoreContextValue {
  route: RouteView;
  navigate: (view: RouteView) => void;
  user: User | null;
  authReady: boolean;
  authChecking: boolean;
  authError: string | null;
  clearAuthError: () => void;
  isAdmin: boolean;
  signInGoogle: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  products: Product[];
  productsLoading: boolean;
  hasFirestoreProducts: boolean;
  refreshProducts: () => Promise<void>;
  categories: CollectionDef[];
  refreshCategories: () => Promise<void>;
  settings: StoreSettings;
  refreshSettings: () => Promise<void>;
  cart: CartItem[];
  cartCount: number;
  cartOriginalSubtotal: number;
  cartDiscount: number;
  cartSubtotal: number;
  deliveryCharge: number;
  cartTotal: number;
  addToCart: (productId: string, quantity?: number) => void;
  updateCartQuantity: (productId: string, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  cartDrawerOpen: boolean;
  setCartDrawerOpen: (open: boolean) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  razorpayStatus: RazorpayStatus | null;
  refreshRazorpayStatus: () => Promise<void>;
  integrationsStatus: IntegrationsStatus | null;
  refreshIntegrationsStatus: () => Promise<void>;
  toast: string | null;
  showToast: (msg: string) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

function getEmptyCart(): CartItem[] {
  return [];
}

function getEmptyWishlist(): string[] {
  return [];
}

const GUEST_CART_STORAGE_KEY = 'swes_guest_cart_v2';
const GUEST_WISHLIST_STORAGE_KEY = 'swes_guest_wishlist_v2';

function loadGuestCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const map = new Map<string, number>();
    for (const item of parsed) {
      if (
        item &&
        typeof item.productId === 'string' &&
        /^[a-zA-Z0-9_-]{2,80}$/.test(item.productId) &&
        typeof item.quantity === 'number'
      ) {
        const quantity = Math.max(1, Math.min(100, Math.round(item.quantity)));
        map.set(item.productId, Math.max(map.get(item.productId) || 0, quantity));
      }
    }
    return Array.from(map, ([productId, quantity]) => ({ productId, quantity }));
  } catch {
    return [];
  }
}

function saveGuestCart(cart: CartItem[]): void {
  try {
    localStorage.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(cart));
  } catch {}
}

function clearGuestCart(): void {
  try {
    localStorage.removeItem(GUEST_CART_STORAGE_KEY);
  } catch {}
}

function loadGuestWishlist(): string[] {
  try {
    const raw = localStorage.getItem(GUEST_WISHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.filter((id): id is string =>
      typeof id === 'string' && /^[a-zA-Z0-9_-]{2,80}$/.test(id)
    )));
  } catch {
    return [];
  }
}

function saveGuestWishlist(wishlist: string[]): void {
  try {
    localStorage.setItem(GUEST_WISHLIST_STORAGE_KEY, JSON.stringify(wishlist));
  } catch {}
}

function clearGuestWishlist(): void {
  try {
    localStorage.removeItem(GUEST_WISHLIST_STORAGE_KEY);
  } catch {}
}

function clearCheckoutSessionData(): void {
  try {
    sessionStorage.removeItem('swes_post_login_checkout');
    sessionStorage.removeItem('swes_checkout_idem_v2');
    for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = sessionStorage.key(index);
      if (key && key.startsWith('swes_checkout_idem_v2_')) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {}
}


function isAdminLocation(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (path === '/admin' || path === '/admin/login') return true;
  const hash = window.location.hash.replace(/\/+$/, '').toLowerCase();
  if (hash === '#admin' || hash === '#/admin' || hash === '#/admin/login') return true;
  const params = new URLSearchParams(window.location.search);
  return params.has('admin');
}

function parseRouteFromLocation(): RouteView {
  if (isAdminLocation()) {
    return { page: 'admin' };
  }
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (path === '/cart') return { page: 'cart' };
  if (path === '/checkout') return { page: 'checkout' };
  if (path === '/wishlist') return { page: 'wishlist' };
  if (path === '/track') return { page: 'track' };
  if (path === '/contact') return { page: 'contact' };
  if (path === '/about') return { page: 'about' };
  if (path === '/collection' || path === '/shop') return { page: 'collection', slug: 'all' };
  const params = new URLSearchParams(window.location.search);
  const trackParam = params.get('track');
  const productParam = params.get('product');
  if (trackParam && /^SWES-[A-Z0-9-]{4,32}$/i.test(trackParam.trim())) {
    return { page: 'track', orderCode: trackParam.trim().toUpperCase() };
  }
  if (productParam && /^[a-zA-Z0-9_-]{2,80}$/.test(productParam.trim())) {
    return { page: 'product', id: productParam.trim() };
  }
  return { page: 'home' };
}

function safeHistoryUpdate(method: 'pushState' | 'replaceState', url: string) {
  try {
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (current !== url) {
      window.history[method](null, '', url);
    }
  } catch {
    // Ignore history API restrictions inside sandboxed frames
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<RouteView>(() => parseRouteFromLocation());
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authChecking, setAuthChecking] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const probedUidRef = useRef<string | null>(null);
  const cartHydratedUidRef = useRef<string | null>(null);
  const previousRemoteCartRef = useRef<Map<string, number>>(new Map());
  const previousUserUidRef = useRef<string | null>(null);
  const pendingGuestCartRef = useRef<CartItem[]>(loadGuestCart());
  const pendingGuestWishlistRef = useRef<string[]>(loadGuestWishlist());
  const mergingGuestDataUidRef = useRef<string | null>(null);
  const routeRef = useRef<RouteView>(route);
  const [firestoreProducts, setFirestoreProducts] = useState<Product[]>([]);
  const [firestoreCategories, setFirestoreCategories] = useState<CollectionDef[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [cart, setCart] = useState<CartItem[]>(() => loadGuestCart());
  const [wishlist, setWishlist] = useState<string[]>(() => loadGuestWishlist());
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [razorpayStatus, setRazorpayStatus] = useState<RazorpayStatus | null>(null);
  const [integrationsStatus, setIntegrationsStatus] = useState<IntegrationsStatus | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    clearLegacyGuestAddresses();
  }, []);

  useEffect(() => {
    routeRef.current = route;
  }, [route]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const verifyAdminAccess = useCallback(
    async (currentUser: User | null, allowRuleProbe: boolean): Promise<boolean> => {
      if (!currentUser || !currentUser.emailVerified) return false;
      try {
        const adminSnap = await getDoc(doc(db, 'admins', currentUser.uid));
        if (adminSnap.exists()) {
          probedUidRef.current = currentUser.uid;
          return true;
        }
      } catch {
        // Fall through to rule-protected probe when permitted
      }
      if (!allowRuleProbe) return false;
      probedUidRef.current = currentUser.uid;
      try {
        // enquiries list rule strictly enforces isAdmin() server-side in Firestore Rules
        await getDocs(query(collection(db, 'enquiries'), limit(1)));
        return true;
      } catch {
        return false;
      }
    },
    []
  );

  const navigate = useCallback(
    (next: RouteView) => {
      setRoute(next);
      if (next.page === 'admin') {
        safeHistoryUpdate('pushState', isAdmin ? '/admin' : '/admin/login');
      } else if (next.page === 'product') {
        safeHistoryUpdate('pushState', `/?product=${encodeURIComponent(next.id)}`);
      } else if (next.page === 'track' && next.orderCode) {
        safeHistoryUpdate('pushState', `/?track=${encodeURIComponent(next.orderCode)}`);
      } else if (next.page === 'cart') {
        safeHistoryUpdate('pushState', '/cart');
      } else if (next.page === 'checkout') {
        if (!authReady || !user || !user.emailVerified) {
          sessionStorage.setItem('swes_post_login_checkout', '/checkout');
          safeHistoryUpdate('replaceState', '/signin?return=/checkout');
          setRoute({ page: 'cart' });
          window.dispatchEvent(new CustomEvent('swes-open-account', { detail: { mode: 'signin' } }));
        } else {
          safeHistoryUpdate('pushState', '/checkout');
        }
      } else if (next.page === 'wishlist') {
        safeHistoryUpdate('pushState', '/wishlist');
      } else if (next.page === 'contact') {
        safeHistoryUpdate('pushState', '/contact');
      } else if (next.page === 'about') {
        safeHistoryUpdate('pushState', '/about');
      } else if (next.page === 'collection') {
        safeHistoryUpdate('pushState', next.slug === 'all' ? '/collection' : `/collection/${encodeURIComponent(next.slug)}`);
      } else if (
        isAdminLocation() ||
        window.location.search.includes('product=') ||
        window.location.search.includes('track=')
      ) {
        safeHistoryUpdate('pushState', '/');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [authReady, isAdmin, user]
  );

  // Browser back/forward navigation support
  useEffect(() => {
    const handlePopState = () => {
      setRoute(parseRouteFromLocation());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!authReady || authChecking) return;
    if (route.page !== 'checkout') return;
    if (!user || !user.emailVerified) {
      sessionStorage.setItem('swes_post_login_checkout', '/checkout');
      setRoute({ page: 'cart' });
      safeHistoryUpdate('replaceState', '/signin?return=/checkout');
      window.dispatchEvent(new CustomEvent('swes-open-account', { detail: { mode: 'signin' } }));
    }
  }, [authReady, authChecking, route.page, user]);

  // Auth listener + server-rule-verified admin check (zero hardcoded admin emails in client)
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    const initializeAuth = async () => {
      try {
        await setPersistence(auth, inMemoryPersistence);
        if (auth.currentUser) {
          await signOut(auth);
        }
      } catch (error) {
        console.error('Could not enforce logged-out startup state:', error);
      }
      if (!active) return;

      unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!active) return;
      setAuthChecking(true);
      setUser(currentUser);
      if (!currentUser) {
        probedUidRef.current = null;
        cartHydratedUidRef.current = null;
        previousUserUidRef.current = null;
        pendingGuestCartRef.current = loadGuestCart();
        pendingGuestWishlistRef.current = loadGuestWishlist();
        mergingGuestDataUidRef.current = null;
        setIsAdmin(false);
        setCart(pendingGuestCartRef.current);
        setWishlist(pendingGuestWishlistRef.current);
        clearCheckoutSessionData();
        if (routeRef.current.page === 'checkout') {
          sessionStorage.setItem('swes_post_login_checkout', '/checkout');
          setRoute({ page: 'cart' });
          safeHistoryUpdate('replaceState', '/signin?return=/checkout');
          window.dispatchEvent(new CustomEvent('swes-open-account', { detail: { mode: 'signin' } }));
        }
        setAuthChecking(false);
        setAuthReady(true);
        return;
      }
      const previousUid = previousUserUidRef.current;
      if (previousUid && previousUid !== currentUser.uid) {
        // Switching accounts must never retain or render the previous account's private data.
        pendingGuestCartRef.current = [];
        pendingGuestWishlistRef.current = [];
        mergingGuestDataUidRef.current = null;
        setCart([]);
        setWishlist([]);
        clearCheckoutSessionData();
      } else if (!previousUid) {
        // Preserve a guest bag/wishlist across the login redirect, but only until it is
        // merged into this newly authenticated UID.
        mergingGuestDataUidRef.current = currentUser.uid;
        setCart(pendingGuestCartRef.current);
        setWishlist(pendingGuestWishlistRef.current);
      }
      previousUserUidRef.current = currentUser.uid;
      cartHydratedUidRef.current = null;
      const allowProbe = routeRef.current.page === 'admin' || isAdminLocation();
      const authorized = await verifyAdminAccess(currentUser, allowProbe);
      if (!active) return;
      setIsAdmin(authorized);
      setAuthChecking(false);
      setAuthReady(true);
      if (currentUser.emailVerified) {
        const pendingCheckout = sessionStorage.getItem('swes_post_login_checkout');
        if (pendingCheckout === '/checkout') {
          sessionStorage.removeItem('swes_post_login_checkout');
          setRoute({ page: 'checkout' });
          safeHistoryUpdate('replaceState', '/checkout');
          window.dispatchEvent(new CustomEvent('swes-auth-complete'));
        }
      }
      });
    };

    void initializeAuth();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [verifyAdminAccess]);

  // If a signed-in user navigates directly to /admin later, run the server-rule probe once
  useEffect(() => {
    if (!authReady || authChecking || !user || isAdmin) return;
    if (route.page !== 'admin') return;
    if (probedUidRef.current === user.uid) return;
    let active = true;
    const runProbe = async () => {
      setAuthChecking(true);
      const authorized = await verifyAdminAccess(user, true);
      if (!active) return;
      setIsAdmin(authorized);
      setAuthChecking(false);
    };
    void runProbe();
    return () => {
      active = false;
    };
  }, [authReady, authChecking, user, isAdmin, route.page, verifyAdminAccess]);

  // Sync wishlist from Firestore when signed in
  useEffect(() => {
    if (!authReady || !user) return;
    let active = true;
    const loadRemoteWishlist = async () => {
      try {
        const q = query(
          collection(db, 'users', user.uid, 'wishlist'),
          where('ownerId', '==', user.uid),
          limit(50)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const remoteIds = snap.docs.map((d) => d.id);
        const guestIds =
          mergingGuestDataUidRef.current === user.uid
            ? pendingGuestWishlistRef.current
            : [];
        const mergedIds = Array.from(new Set([...guestIds, ...remoteIds]));
        setWishlist(mergedIds);
        for (const productId of guestIds) {
          void setDoc(doc(db, 'users', user.uid, 'wishlist', productId), {
            productId,
            ownerId: user.uid,
            addedAt: serverTimestamp(),
          }).catch((err) =>
            handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/wishlist/${productId}`)
          );
        }
        if (mergingGuestDataUidRef.current === user.uid) {
          pendingGuestWishlistRef.current = [];
          clearGuestWishlist();
        }
      } catch {
        // Non-blocking fallback to local wishlist
      }
    };
    void loadRemoteWishlist();
    return () => {
      active = false;
    };
  }, [authReady, user]);

  // Load the signed-in user's cart exclusively from their UID subcollection.
  useEffect(() => {
    if (!authReady || !user) return;
    let active = true;
    const loadRemoteCart = async () => {
      try {
        const snap = await getDocs(query(
          collection(db, 'users', user.uid, 'cart'),
          where('ownerId', '==', user.uid)
        ));
        if (!active) return;
        const remoteCart = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              productId: typeof data.productId === 'string' ? data.productId : d.id,
              quantity: typeof data.quantity === 'number' ? data.quantity : 0,
            };
          })
          .filter((item) => item.quantity > 0);
        const guestCart =
          mergingGuestDataUidRef.current === user.uid
            ? pendingGuestCartRef.current
            : [];
        const mergedMap = new Map(remoteCart.map((item) => [item.productId, item.quantity]));
        for (const item of guestCart) {
          mergedMap.set(item.productId, Math.max(mergedMap.get(item.productId) || 0, item.quantity));
        }
        const mergedCart = Array.from(mergedMap.entries()).map(([productId, quantity]) => ({
          productId,
          quantity,
        }));
        setCart(mergedCart);
        previousRemoteCartRef.current = new Map(remoteCart.map((item) => [item.productId, item.quantity]));
        cartHydratedUidRef.current = user.uid;
        if (mergingGuestDataUidRef.current === user.uid) {
          pendingGuestCartRef.current = [];
          pendingGuestWishlistRef.current = [];
          clearGuestCart();
          clearGuestWishlist();
          mergingGuestDataUidRef.current = null;
        }
      } catch (error) {
        console.error('Could not load account cart:', error);
        setCart([]);
      }
    };
    void loadRemoteCart();
    return () => {
      active = false;
    };
  }, [authReady, user]);

  useEffect(() => {
    if (!user || cartHydratedUidRef.current !== user.uid) return;
    const current = new Map(cart.map((item) => [item.productId, item.quantity]));
    const previous = previousRemoteCartRef.current;

    for (const [productId, quantity] of current) {
      if (previous.get(productId) === quantity) continue;
      void setDoc(doc(db, 'users', user.uid, 'cart', productId), {
        productId,
        ownerId: user.uid,
        quantity,
        updatedAt: serverTimestamp(),
      }).catch((error) =>
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}/cart/${productId}`)
      );
    }

    for (const productId of previous.keys()) {
      if (!current.has(productId)) {
        void deleteDoc(doc(db, 'users', user.uid, 'cart', productId)).catch((error) =>
          handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/cart/${productId}`)
        );
      }
    }

    previousRemoteCartRef.current = current;
  }, [cart, user]);

  const mapProductDoc = useCallback((d: { id: string; data: () => Record<string, unknown> }): Product => {
    const data = d.data();
    const cat = typeof data.category === 'string' ? data.category : 'hair-accessories';
    const collections = new Set<string>([cat]);
    if (['hair-clips', 'scrunchies', 'hair-bands'].includes(cat)) {
      collections.add('hair-accessories');
    }
    if (cat === 'chains-and-necklaces') collections.add('necklaces');
    if (cat === 'necklaces') collections.add('chains-and-necklaces');
    if (cat === 'bangles-and-bracelets') collections.add('bracelets');
    if (cat === 'bracelets') collections.add('bangles-and-bracelets');
    if (data.isNewArrival) collections.add('new-arrivals');
    if (data.isBestSeller) collections.add('best-sellers');
    return {
      id: d.id,
      sku: String(data.sku || d.id.toUpperCase()),
      name: String(data.name || 'Untitled Item'),
      description: String(data.description || ''),
      category: cat,
      collections: Array.from(collections),
      priceInr: Number(data.priceInr || 0),
      discountPriceInr:
        typeof data.discountPriceInr === 'number' && data.discountPriceInr > 0
          ? data.discountPriceInr
          : undefined,
      stock: Number(data.stock ?? 0),
      manualOutOfStock: Boolean(data.manualOutOfStock),
      galleryCount:
        typeof data.galleryCount === 'number' ? data.galleryCount : undefined,
      imageUrl: String(data.imageUrl || ''),
      imagePosition: typeof data.imagePosition === 'string' ? data.imagePosition : 'center center',
      isDemo: Boolean(data.isDemo),
      isBestSeller: Boolean(data.isBestSeller),
      isNewArrival: Boolean(data.isNewArrival),
      isActive: Boolean(data.isActive),
      fromFirestore: true,
    };
  }, []);

  // Fetch public products from Firestore (bounded query up to 100 items)
  const refreshProducts = useCallback(async () => {
    setProductsLoading(true);
    try {
      const q = isAdmin
        ? query(collection(db, 'products'), limit(100))
        : query(collection(db, 'products'), where('isActive', '==', true), limit(100));
      const snap = await getDocs(q);
      setFirestoreProducts(snap.docs.map((d) => mapProductDoc(d)));
    } catch {
      // Keep local catalog cleanly visible when Firestore collection is empty or offline
    } finally {
      setProductsLoading(false);
    }
  }, [isAdmin, mapProductDoc]);

  // Fetch dynamic categories from Firestore (merged cleanly with built-in collections)
  const refreshCategories = useCallback(async () => {
    try {
      const q = query(collection(db, 'categories'), where('sortOrder', '>=', 0), limit(50));
      const snap = await getDocs(q);
      const rows: CollectionDef[] = snap.docs.map((d) => {
        const data = d.data();
        const slug = String(data.slug || d.id);
        const builtIn = COLLECTIONS.find((c) => c.slug === slug);
        return {
          slug,
          name: String(data.name || builtIn?.name || slug),
          description: String(data.description || builtIn?.description || ''),
          imageUrl: builtIn?.imageUrl || '/products/swes-ha-001.jpg',
          imagePosition: builtIn?.imagePosition || 'center center',
          sortOrder: Number(data.sortOrder ?? 99),
          fromFirestore: true,
        };
      });
      setFirestoreCategories(rows.sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99)));
    } catch {
      setFirestoreCategories([]);
    }
  }, []);

  // Fetch public store settings
  const refreshSettings = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'settings', 'store'));
      if (snap.exists()) {
        const data = snap.data();
        setSettings({
          ...DEFAULT_STORE_SETTINGS,
          brandName: String(data.brandName || DEFAULT_STORE_SETTINGS.brandName),
          tagline: String(data.tagline || DEFAULT_STORE_SETTINGS.tagline),
          whatsappNumber: String(data.whatsappNumber || DEFAULT_STORE_SETTINGS.whatsappNumber),
          instagramHandle: String(data.instagramHandle || DEFAULT_STORE_SETTINGS.instagramHandle),
          deliveryChargeInr: Number(data.deliveryChargeInr ?? 0),
          freeDeliveryThresholdInr: Number(data.freeDeliveryThresholdInr ?? 0),
          deliveryRatesConfigured: Boolean(data.deliveryRatesConfigured),
          serviceabilityMode:
            data.serviceabilityMode === 'allowlist_only' ||
            data.serviceabilityMode === 'all_tn' ||
            data.serviceabilityMode === 'manual_review'
              ? data.serviceabilityMode
              : DEFAULT_STORE_SETTINGS.serviceabilityMode,
          serviceablePincodes: String(data.serviceablePincodes || ''),
          upiEnabled: Boolean(data.upiEnabled),
          upiId: String(data.upiId || ''),
          upiPayeeName: String(data.upiPayeeName || DEFAULT_STORE_SETTINGS.upiPayeeName),
          upiInstructions: String(
            data.upiInstructions || DEFAULT_STORE_SETTINGS.upiInstructions
          ),
          announcementText: String(data.announcementText || DEFAULT_STORE_SETTINGS.announcementText),
          shippingPolicy: String(data.shippingPolicy || DEFAULT_STORE_SETTINGS.shippingPolicy),
          returnPolicy: String(data.returnPolicy || DEFAULT_STORE_SETTINGS.returnPolicy),
          privacyPolicy: String(data.privacyPolicy || DEFAULT_STORE_SETTINGS.privacyPolicy),
          termsPolicy: String(data.termsPolicy || DEFAULT_STORE_SETTINGS.termsPolicy),
        });
      }
    } catch {
      // Use clean default settings without inventing fake delivery rates
    }
  }, []);

  const refreshRazorpayStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/payments/razorpay/status');
      if (res.ok) {
        const json = (await res.json()) as RazorpayStatus;
        setRazorpayStatus(json);
      }
    } catch {
      setRazorpayStatus({
        configured: false,
        keyIdPresent: false,
        secretPresent: false,
        webhookSecretPresent: false,
        mode: 'disabled_setup_required',
        message: 'Razorpay payment status endpoint unavailable. Online payment remains disabled.',
      });
    }
  }, []);

  const refreshIntegrationsStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/integrations/status');
      if (res.ok) {
        const json = (await res.json()) as IntegrationsStatus;
        setIntegrationsStatus(json);
      }
    } catch {
      setIntegrationsStatus(null);
    }
  }, []);

  // Real-time stock & catalog sync so Admin In Stock / Out of Stock changes update public pages immediately
  useEffect(() => {
    if (!authReady) return;
    setProductsLoading(true);
    const q = isAdmin
      ? query(collection(db, 'products'), limit(100))
      : query(collection(db, 'products'), where('isActive', '==', true), limit(100));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        setFirestoreProducts(snap.docs.map((d) => mapProductDoc(d)));
        setProductsLoading(false);
      },
      (error) => {
        console.warn('Real-time products listener error:', error);
        setProductsLoading(false);
      }
    );
    return () => unsubscribe();
  }, [authReady, isAdmin, mapProductDoc]);

  useEffect(() => {
    if (!authReady) return;
    void refreshCategories();
    void refreshSettings();
    void refreshRazorpayStatus();
    void refreshIntegrationsStatus();
  }, [
    authReady,
    refreshCategories,
    refreshSettings,
    refreshRazorpayStatus,
    refreshIntegrationsStatus,
  ]);

  const categories = useMemo(() => {
    const map = new Map<string, CollectionDef>();
    COLLECTIONS.forEach((c) => map.set(c.slug, c));
    firestoreCategories.forEach((fc) => {
      const existing = map.get(fc.slug);
      map.set(fc.slug, {
        ...(existing || fc),
        name: fc.name,
        description: fc.description,
        sortOrder: fc.sortOrder,
        fromFirestore: true,
      });
    });
    return Array.from(map.values()).sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
  }, [firestoreCategories]);

  // Display Firestore inventory once present; otherwise display the complete 50-item catalog
  const products = useMemo(() => {
    if (firestoreProducts.length > 0) {
      return isAdmin ? firestoreProducts : firestoreProducts.filter((p) => p.isActive);
    }
    return DEMO_PRODUCTS;
  }, [firestoreProducts, isAdmin]);

  const signInEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    setAuthChecking(true);
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
      const signedInUser = credential.user;
      await signedInUser.reload();
      setUser(signedInUser);
      const allowProbe = routeRef.current.page === 'admin' || isAdminLocation();
      const authorized = await verifyAdminAccess(signedInUser, allowProbe);
      setIsAdmin(authorized);
      setAuthReady(true);
      if (allowProbe && !authorized) {
        safeHistoryUpdate('replaceState', '/admin/login');
        setAuthError('This account is not authorized for Admin Dashboard access.');
        showToast('Access denied for this account.');
      } else {
        showToast(signedInUser.emailVerified ? 'Signed in successfully.' : 'Signed in. Please verify your email.');
      }
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
      const message = code === 'auth/invalid-credential'
        ? 'The email or password is incorrect.'
        : code === 'auth/user-disabled'
          ? 'This account has been disabled.'
          : code === 'auth/too-many-requests'
            ? 'Too many attempts. Please wait and try again.'
            : 'Unable to sign in. Please check your connection and try again.';
      setAuthError(message);
      showToast(message);
    } finally {
      setAuthChecking(false);
    }
  }, [showToast, verifyAdminAccess]);

  const signUpEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    setAuthChecking(true);
    try {
      const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await sendEmailVerification(credential.user);
      await setDoc(doc(db, 'users', credential.user.uid), {
        uid: credential.user.uid,
        email: credential.user.email,
        emailVerified: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setUser(credential.user);
      setIsAdmin(false);
      setAuthReady(true);
      showToast('Account created. Check your email for a verification link.');
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
      const message = code === 'auth/email-already-in-use'
        ? 'An account already exists for this email.'
        : code === 'auth/weak-password'
          ? 'Use a password with at least 6 characters.'
          : code === 'auth/invalid-email'
            ? 'Enter a valid email address.'
            : 'Unable to create your account. Please try again.';
      setAuthError(message);
      showToast(message);
    } finally {
      setAuthChecking(false);
    }
  }, [showToast]);

  const sendPasswordReset = useCallback(async (email: string) => {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      showToast('Password reset email sent.');
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
      const message = code === 'auth/user-not-found'
        ? 'No account exists for this email.'
        : code === 'auth/invalid-email'
          ? 'Enter a valid email address.'
          : 'Unable to send the reset email.';
      setAuthError(message);
      showToast(message);
    }
  }, [showToast]);

  const signInGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthChecking(true);
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      const signedInUser = credential.user;
      await signedInUser.reload();
      setUser(signedInUser);
      const allowProbe = routeRef.current.page === 'admin' || isAdminLocation();
      const authorized = await verifyAdminAccess(signedInUser, allowProbe);
      setIsAdmin(authorized);
      setAuthReady(true);
      if (routeRef.current.page === 'admin') {
        if (authorized) {
          safeHistoryUpdate('replaceState', '/admin');
          showToast('Signed in to SWES Admin Dashboard.');
        } else {
          safeHistoryUpdate('replaceState', '/admin/login');
          setAuthError('This Google account is not authorized for Admin Dashboard access.');
          showToast('Access denied for this Google account.');
        }
      } else {
        showToast('Signed in successfully.');
      }
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code || '')
          : '';
      const message =
        code === 'auth/unauthorized-domain'
          ? 'This website domain is not authorized in Firebase Authentication.'
          : code === 'auth/popup-blocked'
          ? 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.'
          : code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request'
            ? 'Sign-in was cancelled before completing.'
            : 'Unable to complete Google sign-in. Please check your connection and try again.';
      console.error('Sign in failed:', error);
      setAuthError(message);
      showToast(message);
    } finally {
      setAuthChecking(false);
    }
  }, [showToast, verifyAdminAccess]);

  const signOutUser = useCallback(async () => {
    probedUidRef.current = null;
    setAuthError(null);
    pendingGuestCartRef.current = [];
    pendingGuestWishlistRef.current = [];
    mergingGuestDataUidRef.current = null;
    clearGuestCart();
    clearGuestWishlist();
    clearCheckoutSessionData();
    setCart([]);
    setWishlist([]);
    await signOut(auth);
    setIsAdmin(false);
    if (routeRef.current.page === 'admin') {
      safeHistoryUpdate('replaceState', '/admin/login');
    }
    showToast('Signed out.');
  }, [showToast]);

  const addToCart = useCallback(
    (productId: string, quantity = 1) => {
      const prod = products.find((p) => p.id === productId);
      if (!prod || !isProductInStock(prod)) {
        if (prod) showToast(`${prod.name} is currently out of stock.`);
        return;
      }
      const existing = cart.find((i) => i.productId === productId);
      const currentQty = existing ? existing.quantity : 0;
      if (currentQty >= prod.stock) {
        showToast(`Only ${prod.stock} unit(s) available for ${prod.name}.`);
        return;
      }
      const nextQty = Math.min(currentQty + quantity, prod.stock);
      setCart((prev) => {
        const found = prev.find((i) => i.productId === productId);
        if (found) {
          const next = prev.map((i) =>
            i.productId === productId ? { ...i, quantity: nextQty } : i
          );
          if (!user) {
            pendingGuestCartRef.current = next;
            saveGuestCart(next);
          }
          return next;
        }
        const next = [...prev, { productId, quantity: nextQty }];
        if (!user) {
          pendingGuestCartRef.current = next;
          saveGuestCart(next);
        }
        return next;
      });
      if (currentQty + quantity > prod.stock) {
        showToast(`Added maximum available stock (${prod.stock}) for ${prod.name}.`);
      } else {
        showToast(`Added ${prod.name} to bag`);
      }
    },
    [products, cart, showToast, user]
  );

  const updateCartQuantity = useCallback(
    (productId: string, quantity: number) => {
      if (quantity <= 0) {
        setCart((prev) => {
          const next = prev.filter((i) => i.productId !== productId);
          if (!user) {
            pendingGuestCartRef.current = next;
            saveGuestCart(next);
          }
          return next;
        });
        return;
      }
      const prod = products.find((p) => p.id === productId);
      if (prod && !isProductInStock(prod)) {
        showToast(`${prod.name} is currently out of stock.`);
        return;
      }
      const maxStock = prod ? prod.stock : 20;
      if (prod && quantity > maxStock) {
        showToast(`Only ${maxStock} unit(s) available for ${prod.name}.`);
      }
      setCart((prev) => {
        const next = prev.map((i) =>
          i.productId === productId ? { ...i, quantity: Math.min(quantity, maxStock) } : i
        );
        if (!user) {
          pendingGuestCartRef.current = next;
          saveGuestCart(next);
        }
        return next;
      });
    },
    [products, showToast, user]
  );

  const removeFromCart = useCallback((productId: string) => {
    setCart((prev) => {
      const next = prev.filter((i) => i.productId !== productId);
      if (!user) {
        pendingGuestCartRef.current = next;
        saveGuestCart(next);
      }
      return next;
    });
  }, [user]);

  const clearCart = useCallback(() => {
    setCart([]);
    if (!user) {
      pendingGuestCartRef.current = [];
      clearGuestCart();
    }
  }, [user]);

  const toggleWishlist = useCallback(
    (productId: string) => {
      const exists = wishlist.includes(productId);
      setWishlist((prev) => {
        const next = exists ? prev.filter((id) => id !== productId) : [...prev, productId];
        if (!user) {
          pendingGuestWishlistRef.current = next;
          saveGuestWishlist(next);
        }
        return next;
      });
      showToast(exists ? 'Removed from wishlist' : 'Saved to wishlist');

      if (user && user.emailVerified) {
        const ref = doc(db, 'users', user.uid, 'wishlist', productId);
        if (exists) {
          void deleteDoc(ref).catch((err) =>
            handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/wishlist/${productId}`)
          );
        } else {
          void setDoc(ref, {
            productId,
            ownerId: user.uid,
            addedAt: serverTimestamp(),
          }).catch((err) =>
            handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/wishlist/${productId}`)
          );
        }
      }
    },
    [wishlist, user, showToast]
  );

  const cartCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const cartOriginalSubtotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      const prod = products.find((p) => p.id === item.productId);
      if (!prod) return sum;
      return sum + prod.priceInr * item.quantity;
    }, 0);
  }, [cart, products]);

  const cartSubtotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      const prod = products.find((p) => p.id === item.productId);
      if (!prod) return sum;
      return sum + getEffectivePrice(prod) * item.quantity;
    }, 0);
  }, [cart, products]);

  const cartDiscount = Math.max(0, cartOriginalSubtotal - cartSubtotal);

  const deliveryCharge = useMemo(() => {
    if (!settings.deliveryRatesConfigured || cartSubtotal <= 0) return 0;
    if (
      settings.freeDeliveryThresholdInr > 0 &&
      cartSubtotal >= settings.freeDeliveryThresholdInr
    ) {
      return 0;
    }
    return settings.deliveryChargeInr;
  }, [cartSubtotal, settings]);

  const cartTotal = cartSubtotal + deliveryCharge;

  return (
    <StoreContext.Provider
      value={{
        route,
        navigate,
        user,
        authReady,
        authChecking,
        authError,
        clearAuthError,
        isAdmin,
        signInGoogle,
        signInEmail,
        signUpEmail,
        sendPasswordReset,
        signOutUser,
        products,
        productsLoading,
        hasFirestoreProducts: firestoreProducts.length > 0,
        refreshProducts,
        categories,
        refreshCategories,
        settings,
        refreshSettings,
        cart,
        cartCount,
        cartOriginalSubtotal,
        cartDiscount,
        cartSubtotal,
        deliveryCharge,
        cartTotal,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        clearCart,
        wishlist,
        toggleWishlist,
        cartDrawerOpen,
        setCartDrawerOpen,
        searchQuery,
        setSearchQuery,
        razorpayStatus,
        refreshRazorpayStatus,
        integrationsStatus,
        refreshIntegrationsStatus,
        toast,
        showToast,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): StoreContextValue {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore must be used inside StoreProvider');
  }
  return context;
}

