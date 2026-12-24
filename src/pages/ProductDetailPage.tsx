import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Heart, MessageCircle, Minus, Plus, ShoppingBag } from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { useStore } from '../context/StoreContext';
import { getEffectivePrice } from '../lib/pricing';
import { db } from '../lib/firebase';
import { isProductInStock } from '../lib/inventory';
import { buildProductWhatsAppUrl, formatInr } from '../lib/pincode';
import { ProductCard } from '../components/ProductCard';
import { SmartImage } from '../components/SmartImage';

interface ProductDetailPageProps {
  productId: string;
}

export function ProductDetailPage({ productId }: ProductDetailPageProps) {
  const { products, settings, wishlist, toggleWishlist, addToCart, navigate, setCartDrawerOpen } =
    useStore();
  const [quantity, setQuantity] = useState(1);
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const galleryScrollRef = useRef<HTMLDivElement | null>(null);

  const product = useMemo(
    () => products.find((p) => p.id === productId),
    [products, productId]
  );

  // Reset quantity, gallery position & load permanent multi-photo gallery from Firestore when product changes
  useEffect(() => {
    setQuantity(1);
    setActivePhotoIndex(0);
    if (galleryScrollRef.current) {
      galleryScrollRef.current.scrollTo({ left: 0, behavior: 'auto' });
    }
    if (!product) {
      setGalleryUrls([]);
      return;
    }
    setGalleryUrls([product.imageUrl].filter(Boolean));
    if (!product.fromFirestore) return;

    let active = true;
    const loadGallery = async () => {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'products', product.id, 'media'),
            where('sortOrder', '>=', 0),
            limit(12)
          )
        );
        if (!active || snap.empty) return;
        const sorted = snap.docs
          .map((d) => ({
            url: String(d.data().url || ''),
            sortOrder: Number(d.data().sortOrder ?? 0),
            isPrimary: Boolean(d.data().isPrimary),
          }))
          .filter((m) => Boolean(m.url))
          .sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0) || a.sortOrder - b.sortOrder);
        if (sorted.length > 0) {
          setGalleryUrls(sorted.map((m) => m.url));
        }
      } catch {
        // Gracefully keep primary product.imageUrl
      }
    };
    void loadGallery();
    return () => {
      active = false;
    };
  }, [product?.id, product?.fromFirestore, product?.imageUrl]);

  // Up to 4 related products from the same category (excluding current product).
  // Mobile shows 4 in a symmetrical 2×2 grid; desktop/laptop keeps the exact 3-card row.
  const related = useMemo(
    () =>
      product
        ? products
            .filter((p) => p.id !== product.id && p.category === product.category)
            .slice(0, 4)
        : [],
    [products, product]
  );

  const selectPhoto = (index: number) => {
    setActivePhotoIndex(index);
    const container = galleryScrollRef.current;
    if (!container) return;
    container.scrollTo({
      left: index * container.clientWidth,
      behavior: 'smooth',
    });
  };

  const handleGalleryScroll = () => {
    const container = galleryScrollRef.current;
    if (!container || container.clientWidth === 0) return;
    const total = galleryUrls.length > 0 ? galleryUrls.length : product?.imageUrl ? 1 : 0;
    const nextIndex = Math.round(container.scrollLeft / container.clientWidth);
    if (nextIndex !== activePhotoIndex && nextIndex >= 0 && nextIndex < total) {
      setActivePhotoIndex(nextIndex);
    }
  };

  if (!product) {
    return (
      <main className="bg-[#FDFBFA] max-w-7xl mx-auto px-6 py-20 text-center min-h-[60vh]">
        <h1 className="font-serif text-3xl text-[#2A1F23] mb-4">Product not found</h1>
        <p className="text-sm text-[#68525A] mb-6">
          This piece may have been moved or is no longer available.
        </p>
        <button
          type="button"
          onClick={() => navigate({ page: 'collection', slug: 'all' })}
          className="px-6 py-2.5 bg-[#A64B65] text-white text-sm hover:bg-[#8A3750] transition-colors cursor-pointer"
        >
          Back to Collections
        </button>
      </main>
    );
  }

  const price = getEffectivePrice(product);
  const hasDiscount = price < product.priceInr;
  const isWishlisted = wishlist.includes(product.id);
  const inStock = isProductInStock(product);
  const displayPhotos = galleryUrls.length > 0 ? galleryUrls : [product.imageUrl].filter(Boolean);
  const categoryLabel = product.category.replace(/-/g, ' ');

  const whatsappUrl = buildProductWhatsAppUrl({
    productName: product.name,
    priceInr: price,
    productId: product.id,
    sku: product.sku,
    quantity,
    whatsappNumber: settings.whatsappNumber,
  });

  return (
    <main className="bg-[#FDFBFA] min-h-screen overflow-x-clip">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-12">
        <button
          type="button"
          onClick={() => navigate({ page: 'collection', slug: product.category })}
          className="inline-flex items-center gap-2 text-xs text-[#68525A] hover:text-[#2A1F23] mb-4 sm:mb-8 py-1 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span className="capitalize">Back to {categoryLabel}</span>
        </button>

        {/* Contiguous PDP layout: sticky swipeable gallery left, purchase module right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-10 lg:gap-14 items-start">
          <div className="lg:col-span-7 bg-white border border-[#E8D5DB] overflow-hidden lg:sticky lg:top-28">
            {/* Swipeable primary gallery */}
            <div className="relative bg-[#F7F0EC]">
              <div
                ref={galleryScrollRef}
                onScroll={handleGalleryScroll}
                className="flex overflow-x-auto snap-x snap-mandatory swes-no-scrollbar scroll-smooth"
              >
                {displayPhotos.map((url, idx) => (
                  <div
                    key={`${product.id}_slide_${idx}`}
                    className="w-full shrink-0 snap-center aspect-square sm:aspect-[4/3] bg-[#F7F0EC]"
                  >
                    <SmartImage
                      src={url}
                      alt={`${product.name} photo ${idx + 1}`}
                      objectPosition={product.imagePosition || 'center center'}
                      fallbackLabel={product.name}
                      loading={idx === 0 ? 'eager' : 'lazy'}
                      className={`w-full h-full object-cover ${inStock ? '' : 'opacity-75 grayscale-[15%]'}`}
                    />
                  </div>
                ))}
              </div>

              {!inStock && (
                <div className="absolute top-3 left-3 sm:top-4 sm:left-4 px-2.5 py-1 sm:px-3 sm:py-1.5 bg-[#2A1F23] text-white text-[10px] sm:text-xs font-medium tracking-[0.14em] uppercase pointer-events-none">
                  OUT OF STOCK
                </div>
              )}

              <button
                type="button"
                onClick={() => toggleWishlist(product.id)}
                aria-label={isWishlisted ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
                className="sm:hidden absolute top-3 right-3 w-10 h-10 flex items-center justify-center bg-white/92 border border-[#E8D5DB]/80 text-[#2A1F23] cursor-pointer"
              >
                <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-[#A64B65] text-[#A64B65]' : 'stroke-[1.5]'}`} />
              </button>

              {displayPhotos.length > 1 && (
                <>
                  <div className="absolute bottom-3 right-3 px-2 py-0.5 bg-[#2A1F23]/75 text-white text-[10px] font-mono tabular-nums pointer-events-none">
                    {activePhotoIndex + 1} / {displayPhotos.length}
                  </div>
                  <div className="sm:hidden absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
                    {displayPhotos.map((_, idx) => (
                      <button
                        key={`${product.id}_dot_${idx}`}
                        type="button"
                        onClick={() => selectPhoto(idx)}
                        aria-label={`Show photo ${idx + 1}`}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          idx === activePhotoIndex ? 'w-4 bg-[#A64B65]' : 'w-1.5 bg-white/80'
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>

            {displayPhotos.length > 1 && (
              <div className="p-2.5 sm:p-3 border-t border-[#F1E5E8] flex items-center gap-2 sm:gap-2.5 overflow-x-auto swes-no-scrollbar">
                {displayPhotos.map((url, idx) => (
                  <button
                    key={`${product.id}_photo_${idx}`}
                    type="button"
                    onClick={() => selectPhoto(idx)}
                    aria-label={`View photo ${idx + 1}`}
                    className={`w-14 h-14 sm:w-16 sm:h-16 shrink-0 overflow-hidden border-2 cursor-pointer transition-colors ${
                      idx === activePhotoIndex
                        ? 'border-[#A64B65]'
                        : 'border-[#E8D5DB] opacity-75 hover:opacity-100'
                    }`}
                  >
                    <SmartImage
                      src={url}
                      alt={`${product.name} thumbnail ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}

            <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-t border-[#F1E5E8] flex items-center justify-between gap-2 text-[11px] sm:text-xs text-[#68525A]">
              <span>
                Product ID: <strong className="font-mono text-[#2A1F23]">{product.sku}</strong>
              </span>
              <span className="truncate">
                {displayPhotos.length > 1 ? `${displayPhotos.length} photos · ` : ''}
                {product.isDemo ? 'Sample Listing' : 'Verified Store Listing'}
              </span>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-[#E8D5DB] p-4 sm:p-8">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#8A3750] mb-2.5 sm:mb-3">
              {product.isDemo && <span>Demo Sample</span>}
              {product.isDemo && <span aria-hidden="true">·</span>}
              <span className="capitalize">{categoryLabel}</span>
              <span aria-hidden="true">·</span>
              {inStock ? (
                <span className="text-[#2F6A4F] font-medium">
                  In Stock ({product.stock} available)
                </span>
              ) : (
                <span className="px-2 py-0.5 bg-[#2A1F23] text-white text-[10px] font-medium tracking-[0.1em] uppercase">
                  OUT OF STOCK
                </span>
              )}
            </div>

            <h1 className="font-serif text-[1.75rem] sm:text-4xl font-medium text-[#2A1F23] leading-tight mb-3 sm:mb-4">
              {product.name}
            </h1>

            <div className="flex items-baseline flex-wrap gap-2.5 sm:gap-3 font-mono tabular-nums pb-4 sm:pb-6 mb-4 sm:mb-6 border-b border-[#E8D5DB]">
              <span className="text-2xl font-medium text-[#2A1F23]">{formatInr(price)}</span>
              {hasDiscount && (
                <>
                  <span className="text-sm sm:text-base text-[#8E767E] line-through">
                    {formatInr(product.priceInr)}
                  </span>
                  <span className="text-xs font-sans text-[#A64B65]">
                    Save {formatInr(product.priceInr - price)}
                  </span>
                </>
              )}
            </div>

            <p className="text-sm text-[#5A464C] leading-relaxed mb-6 sm:mb-8">
              {product.description}
            </p>

            {/* Quantity Selector */}
            <div className="mb-5 sm:mb-6">
              <label className="block text-xs font-medium text-[#2A1F23] mb-2">Quantity</label>
              <div className="inline-flex items-center border border-[#E8D5DB] bg-[#FDFBFA]">
                <button
                  type="button"
                  disabled={!inStock || quantity <= 1}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="w-11 h-11 sm:w-auto sm:h-auto sm:p-2.5 flex items-center justify-center text-[#2A1F23] hover:text-[#A64B65] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="px-5 text-sm font-mono tabular-nums text-[#2A1F23]">
                  {inStock ? Math.min(quantity, product.stock) : 0}
                </span>
                <button
                  type="button"
                  disabled={!inStock || quantity >= product.stock}
                  onClick={() => setQuantity((q) => Math.min(product.stock, q + 1))}
                  aria-label="Increase quantity"
                  className="w-11 h-11 sm:w-auto sm:h-auto sm:p-2.5 flex items-center justify-center text-[#2A1F23] hover:text-[#A64B65] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              {!inStock && (
                <p className="text-xs text-[#8A3750] mt-2">
                  This item is currently out of stock. Check back soon or save it to your wishlist.
                </p>
              )}
            </div>

            {/* Primary Actions (touch-friendly 44px+ on mobile) */}
            <div className="space-y-2.5 sm:space-y-3">
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                <button
                  type="button"
                  disabled={!inStock}
                  onClick={() => {
                    addToCart(product.id, Math.min(quantity, product.stock));
                    setCartDrawerOpen(true);
                  }}
                  className="swes-btn-luxury min-h-[46px] sm:min-h-0 inline-flex items-center justify-center gap-2 py-3 px-3 sm:px-5 bg-[#A64B65] text-white text-xs sm:text-sm font-medium hover:bg-[#8A3750] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  <ShoppingBag className="w-4 h-4 shrink-0" />
                  {inStock ? 'Add to Cart' : 'Out of Stock'}
                </button>
                <button
                  type="button"
                  disabled={!inStock}
                  onClick={() => {
                    addToCart(product.id, Math.min(quantity, product.stock));
                    navigate({ page: 'checkout' });
                  }}
                  className="swes-btn-luxury min-h-[46px] sm:min-h-0 py-3 px-3 sm:px-5 bg-[#2A1F23] text-white text-xs sm:text-sm font-medium hover:bg-[#433339] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  {inStock ? 'Buy Now' : 'Unavailable'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="swes-btn-luxury min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 py-2.5 px-4 border border-[#2A1F23] text-[#2A1F23] text-xs font-medium hover:bg-[#FAF5F2] hover:border-[#B9945E]"
                >
                  <MessageCircle className="w-4 h-4 text-[#A64B65]" />
                  WhatsApp Enquiry
                </a>
                <button
                  type="button"
                  onClick={() => toggleWishlist(product.id)}
                  className="swes-btn-luxury min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 py-2.5 px-4 border border-[#E8D5DB] text-[#2A1F23] text-xs font-medium hover:bg-[#F9ECF0] cursor-pointer"
                >
                  <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-[#A64B65] text-[#A64B65]' : ''}`} />
                  {isWishlisted ? 'Saved to Wishlist' : 'Save to Wishlist'}
                </button>
              </div>
            </div>

            {/* Structured Product Details */}
            <dl className="mt-6 sm:mt-8 pt-5 sm:pt-6 border-t border-[#E8D5DB] grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
              <div>
                <dt className="text-[#8E767E] mb-0.5">Category</dt>
                <dd className="text-[#2A1F23] font-medium capitalize">{categoryLabel}</dd>
              </div>
              <div>
                <dt className="text-[#8E767E] mb-0.5">Availability</dt>
                <dd className={`font-medium ${inStock ? 'text-[#2F6A4F]' : 'text-[#8A3750]'}`}>
                  {inStock ? `${product.stock} in stock` : 'Out of stock'}
                </dd>
              </div>
              <div>
                <dt className="text-[#8E767E] mb-0.5">SKU</dt>
                <dd className="text-[#2A1F23] font-mono">{product.sku}</dd>
              </div>
              <div>
                <dt className="text-[#8E767E] mb-0.5">Delivery</dt>
                <dd className="text-[#2A1F23]">Across Tamil Nadu</dd>
              </div>
            </dl>

            <div className="mt-5 pt-4 border-t border-[#F1E5E8] space-y-1.5 text-xs text-[#68525A]">
              <p>Payment: Cash on Delivery &amp; Direct UPI (Google Pay, PhonePe, Paytm).</p>
              <p>Order confirmation email sent automatically after successful placement.</p>
            </div>
          </div>
        </div>

        {/* Related Products (2 columns on mobile, unchanged 3 columns on desktop/laptop) */}
        {related.length > 0 && (
          <section className="mt-12 sm:mt-20 pt-8 sm:pt-12 border-t border-[#E8D5DB]">
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-[#2A1F23] mb-5 sm:mb-8">
              Related Products
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
              {related.map((item, idx) => (
                <div key={item.id} className={idx === 3 ? 'sm:hidden min-w-0' : 'min-w-0'}>
                  <ProductCard
                    product={item}
                    isWishlisted={wishlist.includes(item.id)}
                    onToggleWishlist={toggleWishlist}
                    onAddToCart={(id) => addToCart(id, 1)}
                    onOpenProduct={(id) => navigate({ page: 'product', id })}
                  />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
