export type RouteView =
  | { page: 'home' }
  | { page: 'collection'; slug: string }
  | { page: 'product'; id: string }
  | { page: 'cart' }
  | { page: 'checkout' }
  | { page: 'wishlist' }
  | { page: 'track'; orderCode?: string }
  | { page: 'about' }
  | { page: 'contact' }
  | { page: 'policy'; type: 'privacy' | 'shipping' | 'returns' | 'terms' }
  | { page: 'admin' };

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  category: string;
  collections: string[];
  priceInr: number;
  discountPriceInr?: number;
  stock: number;
  manualOutOfStock?: boolean;
  galleryCount?: number;
  imageUrl: string;
  imagePosition?: string;
  isDemo: boolean;
  isBestSeller: boolean;
  isNewArrival: boolean;
  isActive: boolean;
  fromFirestore?: boolean;
}

export interface ProductMedia {
  id: string;
  productId: string;
  url: string;
  sortOrder: number;
  isPrimary: boolean;
}

export interface CollectionDef {
  slug: string;
  name: string;
  description: string;
  imageUrl: string;
  imagePosition?: string;
  isVirtual?: boolean;
  sortOrder?: number;
  fromFirestore?: boolean;
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export type PincodeServiceabilityMode = 'manual_review' | 'allowlist_only' | 'all_tn';

export interface StoreSettings {
  brandName: string;
  tagline: string;
  whatsappNumber: string;
  instagramHandle: string;
  deliveryChargeInr: number;
  freeDeliveryThresholdInr: number;
  deliveryRatesConfigured: boolean;
  serviceabilityMode: PincodeServiceabilityMode;
  serviceablePincodes: string;
  upiEnabled: boolean;
  upiId: string;
  upiPayeeName: string;
  upiInstructions: string;
  announcementText: string;
  shippingPolicy: string;
  returnPolicy: string;
  privacyPolicy: string;
  termsPolicy: string;
}

export interface OrderItemRecord {
  orderId: string;
  ownerId: string;
  productId: string;
  sku: string;
  name: string;
  imageUrl?: string;
  unitPriceInr: number;
  originalPriceInr?: number;
  quantity: number;
  lineTotalInr: number;
}

export type OrderStatus =
  | 'pending_payment'
  | 'awaiting_payment'
  | 'verification_pending'
  | 'paid'
  | 'confirmed'
  | 'processing'
  | 'packed'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type PaymentStatus =
  | 'unpaid'
  | 'verification_pending'
  | 'payment_disabled_setup_pending'
  | 'failed'
  | 'paid_verified';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: 'Order Placed',
  awaiting_payment: 'Order Placed',
  verification_pending: 'Order Placed (Verification Pending)',
  paid: 'Order Confirmed',
  confirmed: 'Order Confirmed',
  processing: 'Processing',
  packed: 'Packed',
  shipped: 'Shipped',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export type EnquiryStatus = 'new' | 'read' | 'replied';

export const ENQUIRY_STATUS_LABELS: Record<EnquiryStatus, string> = {
  new: 'New',
  read: 'Read',
  replied: 'Replied',
};

export interface EnquiryRecord {
  id: string;
  ownerId: string;
  name: string;
  phone: string;
  email: string;
  message: string;
  status: EnquiryStatus;
  sheetsStatus?: 'saved' | 'failed' | 'not_configured';
  sheetsNote?: string;
  whatsappStatus?: 'sent' | 'failed' | 'not_configured';
  whatsappNote?: string;
  source?: 'inbox' | 'sheets' | 'both';
  createdAtText?: string;
  updatedAtText?: string;
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Pending',
  payment_disabled_setup_pending: 'Pending',
  verification_pending: 'Verification Pending',
  paid_verified: 'Paid',
  failed: 'Rejected',
};

export type PaymentMethod = 'cod' | 'gpay' | 'upi';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cod: 'Cash on Delivery',
  gpay: 'GPay',
  upi: 'UPI',
};

export interface PaymentRecord {
  id: string;
  orderId: string;
  ownerId: string;
  gateway: 'cod' | 'gpay' | 'upi' | 'razorpay';
  status: 'not_configured' | 'pending' | 'verification_pending' | 'failed' | 'verified';
  amountInr: number;
  currency: 'INR';
  upiApp?: string;
  utrNumber?: string;
  screenshotUrl?: string;
  customerNote?: string;
  adminNote?: string;
  verifiedBy?: string;
  submittedAtText?: string;
  verifiedAtText?: string;
}

export type NotificationStatus = 'sent' | 'failed' | 'not_configured' | 'skipped_no_opt_in';

export interface OrderRecord {
  id: string;
  orderCode: string;
  idempotencyKey?: string;
  trackingKey?: string;
  ownerId: string;
  customerName: string;
  mobile: string;
  email: string;
  houseAddress: string;
  street: string;
  addressLine?: string;
  landmark?: string;
  city: string;
  district: string;
  state: 'Tamil Nadu';
  pincode: string;
  serviceabilityNote?: string;
  subtotalInr: number;
  discountInr?: number;
  deliveryChargeInr: number;
  totalInr: number;
  itemCount: number;
  status: OrderStatus;
  paymentMethod?: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentTransactionId?: string;
  upiUtr?: string;
  upiApp?: string;
  expectedDeliveryDate?: string;
  courierName?: string;
  courierTrackingId?: string;
  courierTrackingUrl?: string;
  emailNotificationStatus?: NotificationStatus;
  emailNotificationNote?: string;
  notes?: string;
  stockAdjusted?: boolean;
  createdAtText?: string;
  items?: OrderItemRecord[];
}

export interface SavedAddress {
  id: string;
  ownerId: string;
  label?: string;
  customerName: string;
  email: string;
  mobile: string;
  houseAddress: string;
  street: string;
  addressLine?: string;
  landmark?: string;
  city: string;
  district: string;
  state: 'Tamil Nadu';
  pincode: string;
  fullAddress: string;
  source?: 'saved' | 'order' | 'device';
}

// Privacy-minimized tracking snapshot keyed by SHA-256(lower(orderCode) + ':' + phone)
// Does NOT store street address, email, or phone number
export interface OrderTrackingRecord {
  orderCode: string;
  orderId: string;
  ownerId: string;
  orderDateText: string;
  status: OrderStatus;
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
  upiUtr?: string;
}

export interface NotificationDispatchResult {
  email: {
    configured: boolean;
    sent: boolean;
    status: NotificationStatus;
    message: string;
  };
}

export interface IntegrationsStatus {
  googleSheets: {
    configured: boolean;
    requiredEnvVars: string[];
  };
  email: {
    provider: string;
    configured: boolean;
    apiKeyPresent: boolean;
    fromEmailPresent: boolean;
    customFromDomain?: string;
    activeSender?: string;
    usingTestSender?: boolean;
    readyForAllCustomers?: boolean;
    requiredEnvVars: string[];
  };
  whatsappAdmin?: {
    configured: boolean;
    accessTokenPresent: boolean;
    phoneNumberIdPresent: boolean;
    adminNumberPresent: boolean;
    requiredEnvVars: string[];
  };
  razorpay: {
    configured: boolean;
  };
}

export interface RazorpayStatus {
  configured: boolean;
  keyIdPresent: boolean;
  secretPresent: boolean;
  webhookSecretPresent: boolean;
  mode: 'disabled_setup_required' | 'configured';
  message: string;
}
