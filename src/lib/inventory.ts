import type { Product } from '../types';

export const MAX_PRODUCT_PHOTOS = 6;
export const MAX_PHOTO_DATA_URL_LENGTH = 190000;

export function isProductInStock(
  product: Pick<Product, 'stock' | 'manualOutOfStock'>
): boolean {
  return product.stock > 0 && !product.manualOutOfStock;
}

export function getProductStockLabel(
  product: Pick<Product, 'stock' | 'manualOutOfStock'>
): 'In Stock' | 'Out of Stock' {
  return isProductInStock(product) ? 'In Stock' : 'Out of Stock';
}

export function sanitizeProductImageUrl(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (s.startsWith('/')) {
    return s.startsWith('//') ? '' : s;
  }
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    return s.length <= MAX_PHOTO_DATA_URL_LENGTH ? s : '';
  }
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

export function validateImageUploadFile(file: File): string | null {
  const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type.toLowerCase())) {
    return 'Please choose a JPG, PNG, or WebP image file.';
  }
  if (file.size > 15 * 1024 * 1024) {
    return 'Image file is too large (maximum 15 MB).';
  }
  return null;
}

export function compressProductPhoto(file: File): Promise<string> {
  const validationError = validateImageUploadFile(file);
  if (validationError) {
    return Promise.reject(new Error(validationError));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('The selected file is not a valid image.'));
      img.onload = () => {
        const tryEncode = (maxWidth: number, quality: number): string => {
          const scale = Math.min(1, maxWidth / Math.max(1, img.width));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Image processing is unavailable in this browser.');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', quality);
        };

        try {
          const attempts: [number, number][] = [
            [820, 0.78],
            [720, 0.68],
            [620, 0.58],
            [520, 0.48],
          ];
          for (const [w, q] of attempts) {
            const url = tryEncode(w, q);
            if (url.length <= MAX_PHOTO_DATA_URL_LENGTH) {
              resolve(url);
              return;
            }
          }
          reject(new Error('Image is too complex to optimize under storage limits. Try a smaller photo.'));
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Failed to process image.'));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
