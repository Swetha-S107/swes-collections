import type { OrderStatus } from '../types';

export interface TimelineStepDef {
  key: OrderStatus;
  label: string;
  description: string;
}

export const TRACKING_TIMELINE_STEPS: TimelineStepDef[] = [
  {
    key: 'pending_payment',
    label: 'Order Placed',
    description: 'Order received and saved.',
  },
  {
    key: 'confirmed',
    label: 'Order Confirmed',
    description: 'Confirmed by SWES COLLECTIONS.',
  },
  {
    key: 'processing',
    label: 'Processing',
    description: 'Preparing your pieces.',
  },
  {
    key: 'packed',
    label: 'Packed',
    description: 'Carefully packed with love.',
  },
  {
    key: 'shipped',
    label: 'Shipped',
    description: 'Handed over to courier.',
  },
  {
    key: 'out_for_delivery',
    label: 'Out for Delivery',
    description: 'On the way to your address.',
  },
  {
    key: 'delivered',
    label: 'Delivered',
    description: 'Successfully delivered.',
  },
];

export function getTimelineStepIndex(status: OrderStatus): number {
  switch (status) {
    case 'pending_payment':
    case 'awaiting_payment':
    case 'verification_pending':
      return 0;
    case 'paid':
    case 'confirmed':
      return 1;
    case 'processing':
      return 2;
    case 'packed':
      return 3;
    case 'shipped':
      return 4;
    case 'out_for_delivery':
      return 5;
    case 'delivered':
      return 6;
    case 'cancelled':
      return -1;
    default:
      return 0;
  }
}

export async function computeOrderIdTrackingKey(orderCode: string): Promise<string> {
  const cleanCode = orderCode.trim().toLowerCase();
  const data = new TextEncoder().encode(cleanCode);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeTrackingKey(orderCode: string, mobile: string): Promise<string> {
  const cleanCode = orderCode.trim().toLowerCase();
  const cleanPhone = mobile.replace(/\D/g, '').trim();
  const input = `${cleanCode}:${cleanPhone}`;
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function sanitizeExternalUrl(raw?: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}
