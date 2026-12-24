import type { PincodeServiceabilityMode } from '../types';

// Exact official list of all 38 districts of Tamil Nadu
export const TAMIL_NADU_DISTRICTS: readonly string[] = [
  'Ariyalur',
  'Chengalpattu',
  'Chennai',
  'Coimbatore',
  'Cuddalore',
  'Dharmapuri',
  'Dindigul',
  'Erode',
  'Kallakurichi',
  'Kancheepuram',
  'Kanniyakumari',
  'Karur',
  'Krishnagiri',
  'Madurai',
  'Mayiladuthurai',
  'Nagapattinam',
  'Namakkal',
  'Nilgiris',
  'Perambalur',
  'Pudukkottai',
  'Ramanathapuram',
  'Ranipet',
  'Salem',
  'Sivaganga',
  'Tenkasi',
  'Thanjavur',
  'Theni',
  'Thoothukudi',
  'Tiruchirappalli',
  'Tirunelveli',
  'Tirupathur',
  'Tiruppur',
  'Tiruvallur',
  'Tiruvannamalai',
  'Tiruvarur',
  'Vellore',
  'Viluppuram',
  'Virudhunagar',
] as const;

const TAMIL_NADU_PREFIX_DISTRICTS: Record<string, string> = {
  '600': 'Chennai',
  '601': 'Tiruvallur',
  '602': 'Tiruvallur',
  '603': 'Chengalpattu',
  '604': 'Viluppuram',
  '605': 'Viluppuram',
  '606': 'Tiruvannamalai',
  '607': 'Cuddalore',
  '608': 'Cuddalore',
  '609': 'Mayiladuthurai',
  '610': 'Tiruvarur',
  '611': 'Nagapattinam',
  '612': 'Thanjavur',
  '613': 'Thanjavur',
  '614': 'Thanjavur',
  '620': 'Tiruchirappalli',
  '621': 'Perambalur',
  '622': 'Pudukkottai',
  '623': 'Ramanathapuram',
  '624': 'Dindigul',
  '625': 'Madurai',
  '626': 'Virudhunagar',
  '627': 'Tirunelveli',
  '628': 'Thoothukudi',
  '629': 'Kanniyakumari',
  '630': 'Sivaganga',
  '631': 'Kancheepuram',
  '632': 'Vellore',
  '635': 'Krishnagiri',
  '636': 'Salem',
  '637': 'Namakkal',
  '638': 'Erode',
  '639': 'Karur',
  '641': 'Coimbatore',
  '642': 'Tiruppur',
  '643': 'Nilgiris',
};

export interface PincodeValidation {
  valid: boolean;
  serviceable: 'yes' | 'check_required' | 'no';
  suggestedDistrict?: string;
  state: 'Tamil Nadu';
  message: string;
}

export function parsePincodeList(raw: string): string[] {
  return Array.from(
    new Set(
      String(raw || '')
        .split(/[\s,;]+/)
        .map((p) => p.trim())
        .filter((p) => /^[1-9][0-9]{5}$/.test(p))
    )
  );
}

export function validateIndianPincode(
  raw: string,
  mode: PincodeServiceabilityMode = 'manual_review',
  configuredPincodesRaw = ''
): PincodeValidation {
  const cleaned = raw.trim();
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
  const suggestedDistrict = inTamilNaduRange
    ? TAMIL_NADU_PREFIX_DISTRICTS[cleaned.slice(0, 3)]
    : undefined;

  const allowlist = parsePincodeList(configuredPincodesRaw);

  if (mode === 'allowlist_only') {
    if (allowlist.length === 0) {
      return {
        valid: false,
        serviceable: 'no',
        suggestedDistrict,
        state: 'Tamil Nadu',
        message:
          'Serviceable pincodes have not been configured in Admin Store Settings yet.',
      };
    }
    if (!allowlist.includes(cleaned)) {
      return {
        valid: false,
        serviceable: 'no',
        suggestedDistrict,
        state: 'Tamil Nadu',
        message: `Delivery is not yet enabled for pincode ${cleaned}. Contact us on WhatsApp to check availability.`,
      };
    }
    return {
      valid: true,
      serviceable: 'yes',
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
      message:
        'This postal code appears outside Tamil Nadu (600001–643253). We currently deliver within Tamil Nadu.',
    };
  }

  if (allowlist.includes(cleaned)) {
    return {
      valid: true,
      serviceable: 'yes',
      suggestedDistrict,
      state: 'Tamil Nadu',
      message: `Delivery confirmed for pincode ${cleaned}${suggestedDistrict ? ` (${suggestedDistrict})` : ''}.`,
    };
  }

  if (mode === 'all_tn') {
    return {
      valid: true,
      serviceable: 'yes',
      suggestedDistrict,
      state: 'Tamil Nadu',
      message: `Tamil Nadu pincode verified${suggestedDistrict ? ` (${suggestedDistrict} region)` : ''}.`,
    };
  }

  // manual_review mode: never blindly assume every TN pincode is serviceable
  return {
    valid: true,
    serviceable: 'check_required',
    suggestedDistrict,
    state: 'Tamil Nadu',
    message: `Valid 6-digit pincode${suggestedDistrict ? ` (${suggestedDistrict} region)` : ''}. Delivery availability will be verified by our team before dispatch.`,
  };
}

// Backwards-compatible helper used by existing modules
export function validateTamilNaduPincodeClient(raw: string): PincodeValidation {
  return validateIndianPincode(raw, 'manual_review', '');
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export const WHATSAPP_NUMBER = '+91 8870315002';
export const WHATSAPP_URL = 'https://wa.me/918870315002';
export const INSTAGRAM_HANDLE = '@swes_softies';
export const INSTAGRAM_URL = 'https://www.instagram.com/swes_softies/';

export function sanitizeWhatsAppDigits(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '918870315002';
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return '918870315002';
}

export function formatWhatsAppDisplay(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return WHATSAPP_NUMBER;
  const digits = sanitizeWhatsAppDigits(trimmed);
  if (digits.startsWith('91') && digits.length === 12) {
    return `+91 ${digits.slice(2)}`;
  }
  return trimmed;
}

export function buildWhatsAppBaseUrl(rawNumber?: string): string {
  return `https://wa.me/${sanitizeWhatsAppDigits(rawNumber)}`;
}

export function buildWhatsAppLink(message: string, rawNumber?: string): string {
  return `${buildWhatsAppBaseUrl(rawNumber)}?text=${encodeURIComponent(message)}`;
}

export function buildProductShareUrl(productId: string): string {
  if (typeof window === 'undefined') {
    return `/?product=${encodeURIComponent(productId)}`;
  }
  return `${window.location.origin}/?product=${encodeURIComponent(productId)}`;
}

export function buildProductWhatsAppUrl(params: {
  productName: string;
  priceInr: number;
  productId: string;
  sku?: string;
  quantity?: number;
  whatsappNumber?: string;
}): string {
  const lines = [
    'Hello SWES COLLECTIONS! I would like to enquire about this product:',
    `Product: ${params.productName}`,
    ...(params.sku ? [`SKU: ${params.sku}`] : []),
    `Price: ${formatInr(params.priceInr)}`,
    ...(params.quantity && params.quantity > 1 ? [`Quantity: ${params.quantity}`] : []),
    `Link: ${buildProductShareUrl(params.productId)}`,
  ];
  return buildWhatsAppLink(lines.join('\n'), params.whatsappNumber);
}

export function buildInstagramUrl(handle?: string): string {
  const clean = String(handle || '').trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '');
  return clean ? `https://www.instagram.com/${clean}/` : INSTAGRAM_URL;
}

