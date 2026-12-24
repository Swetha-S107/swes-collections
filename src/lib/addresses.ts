import type { SavedAddress } from '../types';

const GUEST_ADDRESSES_KEY = 'swes_guest_saved_addresses_v1';
const MAX_GUEST_ADDRESSES = 10;

export interface AddressInput {
  customerName: string;
  email: string;
  mobile: string;
  houseAddress: string;
  street: string;
  addressLine?: string;
  landmark?: string;
  city: string;
  district: string;
  pincode: string;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeMobile(mobile: string): string {
  return mobile.replace(/^\+?91/, '').replace(/\D/g, '').trim();
}

export function buildStreetSummary(parts: {
  houseAddress: string;
  street: string;
  addressLine?: string;
  landmark?: string;
}): string {
  return [
    parts.houseAddress.trim(),
    parts.street.trim(),
    (parts.addressLine || '').trim(),
    (parts.landmark || '').trim() ? `Landmark: ${(parts.landmark || '').trim()}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

export function buildFullAddress(parts: {
  houseAddress: string;
  street: string;
  addressLine?: string;
  landmark?: string;
  city: string;
  district: string;
  pincode: string;
}): string {
  const streetPart = buildStreetSummary(parts);
  const locality = [
    parts.city.trim(),
    parts.district.trim(),
    `Tamil Nadu - ${parts.pincode.trim()}`,
  ]
    .filter(Boolean)
    .join(', ');
  return [streetPart, locality].filter(Boolean).join(', ').slice(0, 600);
}

export async function computeAddressId(addr: AddressInput): Promise<string> {
  const canonical = [
    normalizeEmail(addr.email),
    normalizeMobile(addr.mobile),
    addr.houseAddress.trim().toLowerCase(),
    addr.street.trim().toLowerCase(),
    (addr.addressLine || '').trim().toLowerCase(),
    (addr.landmark || '').trim().toLowerCase(),
    addr.city.trim().toLowerCase(),
    addr.district.trim().toLowerCase(),
    addr.pincode.trim(),
  ].join('|');

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(canonical)
    );
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `addr_${hex.slice(0, 24)}`;
  }

  let hash = 5381;
  for (let i = 0; i < canonical.length; i += 1) {
    hash = (hash * 33) ^ canonical.charCodeAt(i);
  }
  return `addr_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function isSameAddressContent(
  a: AddressInput,
  b: AddressInput
): boolean {
  return (
    normalizeEmail(a.email) === normalizeEmail(b.email) &&
    normalizeMobile(a.mobile) === normalizeMobile(b.mobile) &&
    a.houseAddress.trim().toLowerCase() === b.houseAddress.trim().toLowerCase() &&
    a.street.trim().toLowerCase() === b.street.trim().toLowerCase() &&
    (a.addressLine || '').trim().toLowerCase() ===
      (b.addressLine || '').trim().toLowerCase() &&
    (a.landmark || '').trim().toLowerCase() ===
      (b.landmark || '').trim().toLowerCase() &&
    a.city.trim().toLowerCase() === b.city.trim().toLowerCase() &&
    a.district.trim().toLowerCase() === b.district.trim().toLowerCase() &&
    a.pincode.trim() === b.pincode.trim()
  );
}

export function loadGuestSavedAddresses(): SavedAddress[] {
  try {
    const raw = localStorage.getItem(GUEST_ADDRESSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is SavedAddress =>
          Boolean(x) &&
          typeof x.id === 'string' &&
          typeof x.customerName === 'string' &&
          typeof x.email === 'string' &&
          typeof x.mobile === 'string' &&
          /^[6-9][0-9]{9}$/.test(x.mobile) &&
          typeof x.houseAddress === 'string' &&
          typeof x.street === 'string' &&
          typeof x.city === 'string' &&
          typeof x.district === 'string' &&
          typeof x.pincode === 'string' &&
          /^[1-9][0-9]{5}$/.test(x.pincode)
      )
      .slice(0, MAX_GUEST_ADDRESSES);
  } catch {
    return [];
  }
}

export function saveGuestSavedAddress(address: SavedAddress): void {
  try {
    const existing = loadGuestSavedAddresses();
    if (existing.some((item) => item.id === address.id)) {
      return; // Never overwrite existing saved address
    }
    const next = [address, ...existing].slice(0, MAX_GUEST_ADDRESSES);
    localStorage.setItem(GUEST_ADDRESSES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
}

export function deleteGuestSavedAddress(addressId: string): void {
  try {
    const existing = loadGuestSavedAddresses();
    const next = existing.filter((item) => item.id !== addressId);
    localStorage.setItem(GUEST_ADDRESSES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage restrictions
  }
}

export function clearLegacyGuestAddresses(): void {
  try {
    localStorage.removeItem(GUEST_ADDRESSES_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Strictly matches only when BOTH email and 10-digit mobile match the saved record
 * on this device so no other customer's delivery address is ever revealed.
 */
export function matchGuestAddresses(
  list: SavedAddress[],
  email: string,
  mobile: string
): SavedAddress[] {
  const cleanEmail = normalizeEmail(email);
  const cleanMobile = normalizeMobile(mobile);
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return [];
  if (!/^[6-9][0-9]{9}$/.test(cleanMobile)) return [];
  return list.filter(
    (addr) =>
      normalizeEmail(addr.email) === cleanEmail &&
      normalizeMobile(addr.mobile) === cleanMobile
  );
}
