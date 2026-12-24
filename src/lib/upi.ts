export type UpiAppKey = 'gpay' | 'phonepe' | 'paytm' | 'other';

export interface UpiAppOption {
  key: UpiAppKey;
  label: string;
  shortLabel: string;
  hint: string;
}

export const UPI_APP_OPTIONS: readonly UpiAppOption[] = [
  { key: 'gpay', label: 'Google Pay', shortLabel: 'GPay', hint: 'Opens Google Pay UPI' },
  { key: 'phonepe', label: 'PhonePe', shortLabel: 'PhonePe', hint: 'Opens PhonePe UPI' },
  { key: 'paytm', label: 'Paytm', shortLabel: 'Paytm', hint: 'Opens Paytm UPI' },
  { key: 'other', label: 'Other UPI Apps', shortLabel: 'Other UPI', hint: 'BHIM, Amazon Pay, CRED & more' },
] as const;

export const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
export const UPI_UTR_REGEX = /^[A-Z0-9]{8,22}$/;

export function isValidUpiId(raw: string): boolean {
  return UPI_ID_REGEX.test(raw.trim());
}

export function normalizeUtr(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 22);
}

export function isValidUtr(raw: string): boolean {
  return UPI_UTR_REGEX.test(normalizeUtr(raw));
}

export function buildUpiQuery(params: {
  upiId: string;
  payeeName: string;
  amountInr: number;
  orderCode: string;
}): string {
  const pa = params.upiId.trim();
  const pn = (params.payeeName.trim() || 'SWES COLLECTIONS').slice(0, 60);
  const am = Number(params.amountInr || 0).toFixed(2);
  const tn = `Order ${params.orderCode}`.slice(0, 50);
  const tr = params.orderCode.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 35);
  return `pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(pn)}&am=${encodeURIComponent(am)}&cu=INR&tn=${encodeURIComponent(tn)}&tr=${encodeURIComponent(tr)}`;
}

/**
 * Generates standard NPCI `upi://pay` URI for dynamic QR codes and generic UPI apps.
 */
export function buildUpiQrUri(params: {
  upiId: string;
  payeeName: string;
  amountInr: number;
  orderCode: string;
}): string {
  return `upi://pay?${buildUpiQuery(params)}`;
}

/**
 * Generates app-compatible UPI intent URL for the selected app.
 */
export function buildUpiIntentUrl(
  app: UpiAppKey,
  params: {
    upiId: string;
    payeeName: string;
    amountInr: number;
    orderCode: string;
  }
): string {
  const query = buildUpiQuery(params);
  if (app === 'gpay') return `tez://upi/pay?${query}`;
  if (app === 'phonepe') return `phonepe://pay?${query}`;
  if (app === 'paytm') return `paytmmp://pay?${query}`;
  return `upi://pay?${query}`;
}

/**
 * Compresses an uploaded UPI payment screenshot to a Firestore-safe JPEG data URL (<= 195 KB).
 */
export function compressPaymentScreenshot(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please upload an image file (JPG, PNG, or WebP).'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('Image must be smaller than 10 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const tryEncode = (maxDim: number, quality: number): string => {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Image processing is unavailable in this browser.');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', quality);
        };

        try {
          const attempts: [number, number][] = [
            [820, 0.72],
            [680, 0.58],
            [520, 0.48],
            [400, 0.4],
          ];
          for (const [dim, q] of attempts) {
            const url = tryEncode(dim, q);
            if (url.length <= 190000) {
              resolve(url);
              return;
            }
          }
          reject(new Error('Screenshot is still too large after compression. Please upload a smaller image.'));
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Failed to compress screenshot.'));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
