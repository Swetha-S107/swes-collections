import type { Product } from '../types';

export function getEffectivePrice(product: Product): number {
  if (
    typeof product.discountPriceInr === 'number' &&
    product.discountPriceInr > 0 &&
    product.discountPriceInr < product.priceInr
  ) {
    return product.discountPriceInr;
  }
  return product.priceInr;
}
