import { useState } from 'react';
import { Check, Heart, MessageCircle, ShoppingBag } from 'lucide-react';
import type { Product } from '../types';
import { useStore } from '../context/StoreContext';
import { buildProductWhatsAppUrl, formatInr } from '../lib/pincode';
import { isProductInStock } from '../lib/inventory';
import { SmartImage } from './SmartImage';

interface ProductCardProps {
  product: Product;
  isWishlisted: boolean;
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (productId: string) => void;
  onOpenProduct: (productId: string) => void;
}

export function ProductCard({
  product,
  isWishlisted,
  onToggleWishlist,
  onAddToCart,
  onOpenProduct,
}: ProductCardProps) {
  const { settings } = useStore();
  const [justAdded, setJustAdded] = useState(false);

  const effectivePrice =
    typeof product.discountPriceInr === 'number' &&
    product.discountPriceInr > 0 &&
    product.discountPriceInr < product.priceInr
      ? product.discountPriceInr
      : product.priceInr;

  const inStock = isProductInStock(product);
  const hasDiscount = effectivePrice < product.priceInr;
  const whatsappEnquiryUrl = buildProductWhatsAppUrl({
    productName: product.name,
    priceInr: effectivePrice,
    productId: product.id,
    sku: product.sku,
    whatsappNumber: settings.whatsappNumber,
  });

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!inStock) return;
    onAddToCart(product.id);
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1200);
  };

  return (
    <article
      onClick={() => onOpenProduct(product.id)}
      className="group cursor-pointer h-full min-w-0 flex flex-col bg-white border border-[#E8D5DB]/85 transition-[transform,box-shadow,border-color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-1 hover:border-[#D6B6C0] hover:shadow-[0_18px_40px_-22px_rgba(42,31,35,0.22)] active:scale-[0.99]"
    >
      <div className="relative aspect-square sm:aspect-[4/3] w-full overflow-hidden bg-[#F7F0EC]">
        <SmartImage
          src={product.imageUrl}
          alt={product.name}
          objectPosition={product.imagePosition || 'center center'}
          fallbackLabel={product.name}
          className={`w-full h-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            inStock ? 'group-hover:scale-[1.05]' : 'opacity-70 grayscale-[20%]'
          }`}
        />
        {!inStock && (
          <div className="absolute top-2 left-2 sm:top-3 sm:left-3 px-1.5 py-0.5 sm:px-2.5 sm:py-1 bg-[#2A1F23] text-[#FAF5F2] text-[9px] sm:text-[10px] font-medium tracking-[0.1em] sm:tracking-[0.14em] uppercase">
            OUT OF STOCK
          </div>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWishlist(product.id);
          }}
          aria-label={isWishlisted ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
          className="absolute top-2 right-2 sm:top-3 sm:right-3 w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center bg-white/92 text-[#2A1F23] border border-[#E8D5DB]/70 hover:text-[#A64B65] hover:border-[#A64B65]/40 transition-colors cursor-pointer"
        >
          <Heart className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isWishlisted ? 'fill-[#A64B65] text-[#A64B65]' : 'stroke-[1.5]'}`} />
        </button>
      </div>

      <div className="p-2.5 sm:p-5 flex flex-col flex-1 min-w-0">
        <div className="flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-[11px] tracking-wide text-[#68525A] mb-1 sm:mb-1.5 min-w-0">
          <span className="hidden sm:inline capitalize truncate">
            {product.isDemo ? 'Demo Sample · ' : ''}
            {product.category.replace(/-/g, ' ')}
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-[#C8AD7E]">·</span>
          <span className={`shrink-0 ${inStock ? 'text-[#2F6A4F]' : 'text-[#8A3750] font-medium'}`}>
            {inStock ? 'In Stock' : 'Out of Stock'}
          </span>
        </div>

        <h3 className="font-serif text-[13.5px] sm:text-[1.15rem] font-medium text-[#2A1F23] leading-snug mb-2 sm:mb-3 line-clamp-2 sm:line-clamp-none min-h-[2.45em] sm:min-h-0 group-hover:text-[#A64B65] transition-colors">
          {product.name}
        </h3>

        <div className="mt-auto pt-2.5 sm:pt-3.5 border-t border-[#F1E5E8] space-y-2 sm:space-y-3">
          <div className="flex items-baseline justify-between gap-1.5 sm:gap-2 flex-wrap">
            <div className="flex items-baseline gap-1.5 sm:gap-2 font-mono tabular-nums">
              <span className="text-[13px] sm:text-sm font-medium text-[#2A1F23]">
                {formatInr(effectivePrice)}
              </span>
              {hasDiscount && (
                <span className="text-[11px] sm:text-xs text-[#8E767E] line-through">
                  {formatInr(product.priceInr)}
                </span>
              )}
            </div>
            {hasDiscount && (
              <span className="hidden sm:inline text-[11px] text-[#8A3750] tracking-wide">
                Save {formatInr(product.priceInr - effectivePrice)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              disabled={!inStock}
              onClick={handleQuickAdd}
              className={`flex-1 min-h-[36px] sm:min-h-0 inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors duration-200 cursor-pointer ${
                !inStock
                  ? 'bg-[#F5EDE8] text-[#9A848A] cursor-not-allowed'
                  : justAdded
                    ? 'bg-[#2A1F23] text-white'
                    : 'bg-[#F9ECF0] text-[#2A1F23] border border-[#E8D5DB] hover:bg-[#A64B65] hover:border-[#A64B65] hover:text-white'
              }`}
            >
              {justAdded ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>Added</span>
                </>
              ) : (
                <>
                  <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{inStock ? 'Add' : 'Sold Out'}</span>
                  <span className="hidden sm:inline">{inStock ? 'Add to Bag' : 'Out of Stock'}</span>
                </>
              )}
            </button>

            <a
              href={whatsappEnquiryUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              aria-label={`Enquire about ${product.name} on WhatsApp`}
              title="Enquire on WhatsApp"
              className="min-h-[36px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 border border-[#E8D5DB] text-[#2A1F23] text-xs font-medium whitespace-nowrap shrink-0 hover:border-[#B9945E] hover:bg-[#FAF5F2] hover:text-[#8A3750] transition-colors duration-200"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#A64B65] shrink-0" />
              <span className="hidden sm:inline">WhatsApp</span>
            </a>
          </div>
        </div>
      </div>
    </article>
  );
}
