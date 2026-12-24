import { useMemo } from 'react';
import { ArrowRight, Gem, Instagram, MessageCircle, Sparkles, Truck } from 'lucide-react';
import { motion } from 'framer-motion';
import { BRAND_IMAGES } from '../data/catalog';
import { useStore } from '../context/StoreContext';
import {
  buildInstagramUrl,
  buildWhatsAppLink,
  formatWhatsAppDisplay,
} from '../lib/pincode';
import { FloatingAccessories3D } from '../components/FloatingAccessories3D';
import { ProductCard } from '../components/ProductCard';
import { SmartImage } from '../components/SmartImage';

const REVEAL_EASE = [0.16, 1, 0.3, 1] as const;

export function HomePage() {
  const { products, categories, settings, wishlist, toggleWishlist, addToCart, navigate } =
    useStore();

  const whatsappDisplay = formatWhatsAppDisplay(settings.whatsappNumber);
  const generalWhatsAppUrl = buildWhatsAppLink(
    'Hello SWES COLLECTIONS! I would like to enquire about your latest collections.',
    settings.whatsappNumber
  );
  const instagramHandle = settings.instagramHandle?.trim() || '@swes_softies';
  const instagramUrl = buildInstagramUrl(instagramHandle);

  const featuredCollections = useMemo(
    () =>
      categories.filter((c) =>
        ['hair-accessories', 'chains-and-necklaces', 'earrings', 'bangles-and-bracelets'].includes(
          c.slug
        )
      ),
    [categories]
  );

  const newArrivals = useMemo(() => {
    const tagged = products.filter((p) => p.isNewArrival);
    return (tagged.length >= 4 ? tagged : products).slice(0, 4);
  }, [products]);

  const bestSellers = useMemo(() => {
    const tagged = products.filter((p) => p.isBestSeller);
    return (tagged.length >= 4 ? tagged : products).slice(0, 4);
  }, [products]);

  const trendingProducts = useMemo(() => {
    const usedIds = new Set([...newArrivals, ...bestSellers].map((p) => p.id));
    const unique = products.filter((p) => !usedIds.has(p.id));
    // Mix across categories so the Trending row showcases broad variety
    const picked: typeof products = [];
    const seenCats = new Set<string>();
    for (const p of unique) {
      if (!seenCats.has(p.category)) {
        picked.push(p);
        seenCats.add(p.category);
      }
      if (picked.length === 4) break;
    }
    if (picked.length < 4) {
      for (const p of unique) {
        if (!picked.some((item) => item.id === p.id)) {
          picked.push(p);
        }
        if (picked.length === 4) break;
      }
    }
    return picked.length > 0 ? picked : products.slice(0, 4);
  }, [products, newArrivals, bestSellers]);

  const scrollToCategories = () => {
    const el = document.getElementById('categories');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      navigate({ page: 'collection', slug: 'all' });
    }
  };

  return (
    <main className="bg-[#FDFBFA] overflow-x-clip">
      {/* 1. Luxury Split Hero Banner */}
      <section className="relative overflow-hidden border-b border-[#E8D5DB] bg-gradient-to-br from-[#FDFBFA] via-[#F9ECF0]/65 to-[#F4EBE5]">
        {/* Subtle animated decorative champagne-gold aura */}
        <div
          aria-hidden="true"
          className="swes-hero-float pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[radial-gradient(circle,rgba(216,189,141,0.18)_0%,rgba(249,236,240,0)_70%)]"
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-0 lg:min-h-[620px] grid grid-cols-1 lg:grid-cols-12 items-stretch gap-10 lg:gap-0">
          <div className="lg:col-span-5 flex flex-col justify-center lg:pr-12 relative z-10 py-6 lg:py-16">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, ease: REVEAL_EASE }}
            >
              <p className="text-[11px] tracking-[0.22em] uppercase text-[#B9945E] font-medium mb-3">
                Blush &amp; Pearl Boutique · Tamil Nadu
              </p>
              <div className="font-serif text-lg sm:text-xl tracking-[0.18em] text-[#8A3750] uppercase mb-2">
                {settings.brandName || 'SWES COLLECTIONS'}
              </div>
              <h1 className="font-serif text-[clamp(2.45rem,4.6vw,4.15rem)] leading-[1.06] font-medium text-[#2A1F23] mb-5">
                {settings.tagline || 'Your Style. Your Collection. Your Identity.'}
              </h1>
              <div className="swes-hairline-gold w-20 mb-5" aria-hidden="true" />
              <p className="text-sm sm:text-[15px] text-[#68525A] leading-relaxed max-w-md mb-8">
                Thoughtfully curated blush pink hair accessories, lustrous pearl jewellery, petite handbags, and keepsake gift boxes crafted for effortless everyday elegance.
              </p>

              <div className="flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => navigate({ page: 'collection', slug: 'all' })}
                  className="swes-btn-luxury inline-flex items-center gap-2 px-7 py-3 bg-[#A64B65] text-white text-sm font-medium hover:bg-[#8A3750] cursor-pointer whitespace-nowrap"
                >
                  Shop Now
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={scrollToCategories}
                  className="swes-btn-luxury inline-flex items-center gap-2 px-6 py-3 border border-[#2A1F23] text-[#2A1F23] bg-white/50 text-sm font-medium hover:bg-white hover:border-[#A64B65] hover:text-[#8A3750] cursor-pointer whitespace-nowrap"
                >
                  Explore Collections
                </button>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#7A6169]">
                <span>38 Tamil Nadu Districts</span>
                <span aria-hidden="true" className="text-[#D8BD8D]">·</span>
                <span>COD &amp; Direct GPay / UPI</span>
                <span aria-hidden="true" className="text-[#D8BD8D]">·</span>
                <a
                  href={generalWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[#8A3750] hover:text-[#2A1F23] transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp Enquiry
                </a>
              </div>
            </motion.div>
          </div>

          <div className="lg:col-span-7 relative min-h-[340px] sm:min-h-[430px] lg:min-h-[620px]">
            <div className="swes-hero-media w-full h-full overflow-hidden border border-[#E8D5DB]/70 lg:border-y-0 lg:border-r-0">
              <SmartImage
                src={BRAND_IMAGES.heroFlatlay}
                alt="SWES COLLECTIONS luxury blush pink hair clips, silk scrunchies, pearl jewellery, and mini handbag flat-lay"
                objectPosition="72% 50%"
                loading="eager"
                className="w-full h-full object-cover"
              />
            </div>
            {/* Subtle 3D WebGL jewellery charms floating along the left seam of the hero media */}
            <div className="hidden lg:block absolute inset-y-0 -left-24 w-64 pointer-events-none">
              <FloatingAccessories3D className="w-full h-full" />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Featured Product Collections */}
      <motion.section
        id="categories"
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.55, ease: REVEAL_EASE }}
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-22 scroll-mt-24"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-[11px] tracking-[0.2em] uppercase text-[#B9945E] mb-2">
              Curated Categories
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-medium text-[#2A1F23]">
              Featured Collections
            </h2>
            <p className="text-sm text-[#68525A] mt-2">
              Discover delicate hair pieces, pearl chains, statement earrings, and everyday bangles.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate({ page: 'collection', slug: 'all' })}
            className="text-sm font-medium text-[#A64B65] hover:text-[#2A1F23] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            View All {products.length} Pieces
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
          {featuredCollections.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              onClick={() => navigate({ page: 'collection', slug: cat.slug })}
              className="group text-left bg-white border border-[#E8D5DB]/90 overflow-hidden transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:border-[#D6B6C0] hover:shadow-[0_18px_38px_-22px_rgba(42,31,35,0.2)] cursor-pointer"
            >
              <div className="aspect-square sm:aspect-[4/3] w-full overflow-hidden bg-[#F7F0EC]">
                <SmartImage
                  src={cat.imageUrl}
                  alt={cat.name}
                  objectPosition={cat.imagePosition}
                  fallbackLabel={cat.name}
                  className="w-full h-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.06]"
                />
              </div>
              <div className="p-3 sm:p-5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-serif text-base sm:text-xl font-medium text-[#2A1F23] leading-snug group-hover:text-[#A64B65] transition-colors">
                    {cat.name}
                  </h3>
                  <p className="hidden sm:block text-xs text-[#68525A] mt-0.5 line-clamp-1">
                    {cat.description}
                  </p>
                </div>
                <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#B9945E] shrink-0 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#A64B65]" />
              </div>
            </button>
          ))}
        </div>

        {/* Two editorial spotlight cards linking to real virtual collections */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
          <button
            type="button"
            onClick={() => navigate({ page: 'collection', slug: 'new-arrivals' })}
            className="group relative flex flex-col sm:flex-row items-stretch bg-[#FAF5F2] border border-[#E8D5DB] overflow-hidden text-left transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-[0_18px_38px_-22px_rgba(42,31,35,0.18)] cursor-pointer"
          >
            <div className="sm:w-1/2 aspect-[4/3] sm:aspect-auto sm:min-h-[210px] overflow-hidden bg-[#F4EBE5]">
              <SmartImage
                src={BRAND_IMAGES.beautyCute}
                alt="New seasonal blush pink accessories and cute beauty finds"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.05]"
              />
            </div>
            <div className="sm:w-1/2 p-6 sm:p-8 flex flex-col justify-center">
              <p className="text-[11px] tracking-[0.18em] uppercase text-[#B9945E] mb-2">
                Just Landed
              </p>
              <h3 className="font-serif text-2xl font-medium text-[#2A1F23] mb-2 group-hover:text-[#A64B65] transition-colors">
                New Arrivals Edit
              </h3>
              <p className="text-xs text-[#68525A] leading-relaxed mb-4">
                Fresh pastel clips, pearl drops, and delicate silhouettes added to our boutique.
              </p>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8A3750]">
                Explore New Arrivals
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate({ page: 'collection', slug: 'best-sellers' })}
            className="group relative flex flex-col sm:flex-row items-stretch bg-[#F9ECF0]/65 border border-[#E8D5DB] overflow-hidden text-left transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-[0_18px_38px_-22px_rgba(42,31,35,0.18)] cursor-pointer"
          >
            <div className="sm:w-1/2 aspect-[4/3] sm:aspect-auto sm:min-h-[210px] overflow-hidden bg-[#F4EBE5]">
              <SmartImage
                src={BRAND_IMAGES.bagsPurses}
                alt="Most-loved luxury blush handbags and bestselling accessories"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.05]"
              />
            </div>
            <div className="sm:w-1/2 p-6 sm:p-8 flex flex-col justify-center">
              <p className="text-[11px] tracking-[0.18em] uppercase text-[#B9945E] mb-2">
                Signature Favorites
              </p>
              <h3 className="font-serif text-2xl font-medium text-[#2A1F23] mb-2 group-hover:text-[#A64B65] transition-colors">
                Best Sellers
              </h3>
              <p className="text-xs text-[#68525A] leading-relaxed mb-4">
                The timeless pieces our Tamil Nadu customers reach for again and again.
              </p>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8A3750]">
                Explore Best Sellers
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
              </span>
            </div>
          </button>
        </div>

        {/* Clean text index for all other collections */}
        <div className="mt-8 pt-6 border-t border-[#E8D5DB] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#68525A]">
          {categories
            .filter((c) => c.slug !== 'all')
            .map((col, idx, arr) => (
              <span key={col.slug} className="inline-flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => navigate({ page: 'collection', slug: col.slug })}
                  className="hover:text-[#A64B65] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {col.name}
                </button>
                {idx < arr.length - 1 && (
                  <span aria-hidden="true" className="text-[#D8BD8D]">
                    ·
                  </span>
                )}
              </span>
            ))}
        </div>
      </motion.section>

      {/* 3. New Arrivals */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.55, ease: REVEAL_EASE }}
        className="bg-white border-y border-[#E8D5DB] py-16 lg:py-20"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 mb-6 sm:mb-10">
            <div>
              <p className="text-[11px] tracking-[0.2em] uppercase text-[#B9945E] mb-1.5 sm:mb-2">
                Fresh Additions
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-medium text-[#2A1F23]">
                New Arrivals
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', slug: 'new-arrivals' })}
              className="text-xs sm:text-sm font-medium text-[#A64B65] hover:text-[#2A1F23] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              View All New Arrivals
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6 lg:gap-8">
            {newArrivals.map((product, idx) => (
              <div key={product.id} className={idx === 3 ? 'sm:hidden min-w-0' : 'min-w-0'}>
                <ProductCard
                  product={product}
                  isWishlisted={wishlist.includes(product.id)}
                  onToggleWishlist={toggleWishlist}
                  onAddToCart={(id) => addToCart(id, 1)}
                  onOpenProduct={(id) => navigate({ page: 'product', id })}
                />
              </div>
            ))}
          </div>
        </div>
      </motion.section>

      {/* 4. Best Sellers */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.55, ease: REVEAL_EASE }}
        className="bg-[#FAF5F2]/75 py-16 lg:py-20"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 mb-6 sm:mb-10">
            <div>
              <p className="text-[11px] tracking-[0.2em] uppercase text-[#B9945E] mb-1.5 sm:mb-2">
                Most Loved
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-medium text-[#2A1F23]">
                Best Sellers
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', slug: 'best-sellers' })}
              className="text-xs sm:text-sm font-medium text-[#A64B65] hover:text-[#2A1F23] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              View All Best Sellers
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6 lg:gap-8">
            {bestSellers.map((product, idx) => (
              <div key={product.id} className={idx === 3 ? 'sm:hidden min-w-0' : 'min-w-0'}>
                <ProductCard
                  product={product}
                  isWishlisted={wishlist.includes(product.id)}
                  onToggleWishlist={toggleWishlist}
                  onAddToCart={(id) => addToCart(id, 1)}
                  onOpenProduct={(id) => navigate({ page: 'product', id })}
                />
              </div>
            ))}
          </div>
        </div>
      </motion.section>

      {/* 5. Trending Products */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.55, ease: REVEAL_EASE }}
        className="bg-white border-y border-[#E8D5DB] py-16 lg:py-20"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 mb-6 sm:mb-10">
            <div>
              <p className="text-[11px] tracking-[0.2em] uppercase text-[#B9945E] mb-1.5 sm:mb-2">
                Curated Spotlight
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-medium text-[#2A1F23]">
                Trending Products
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', slug: 'all' })}
              className="text-xs sm:text-sm font-medium text-[#A64B65] hover:text-[#2A1F23] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              Shop Full Collection
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6 lg:gap-8">
            {trendingProducts.map((product, idx) => (
              <div key={product.id} className={idx === 3 ? 'sm:hidden min-w-0' : 'min-w-0'}>
                <ProductCard
                  product={product}
                  isWishlisted={wishlist.includes(product.id)}
                  onToggleWishlist={toggleWishlist}
                  onAddToCart={(id) => addToCart(id, 1)}
                  onOpenProduct={(id) => navigate({ page: 'product', id })}
                />
              </div>
            ))}
          </div>
        </div>
      </motion.section>

      {/* 6. Promotional Keepsake Banner & General WhatsApp Enquiry */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.55, ease: REVEAL_EASE }}
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 bg-gradient-to-br from-[#F9ECF0] via-[#FAF5F2] to-[#F4EBE5] border border-[#E8D5DB] items-stretch overflow-hidden">
          <div className="lg:col-span-7 aspect-[16/10] lg:aspect-auto min-h-[300px] overflow-hidden">
            <SmartImage
              src={BRAND_IMAGES.giftBanner}
              alt="SWES COLLECTIONS ribbon-tied blush pink keepsake gift box"
              className="w-full h-full object-cover transition-transform duration-700 hover:scale-[1.03]"
            />
          </div>
          <div className="lg:col-span-5 p-8 sm:p-12 flex flex-col justify-center">
            <p className="text-[11px] tracking-[0.2em] uppercase text-[#B9945E] font-medium mb-3">
              Gift Collections &amp; Personal Styling
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-medium text-[#2A1F23] leading-tight mb-4">
              Curated Keepsakes for Every Celebration
            </h2>
            <div className="swes-hairline-gold w-16 mb-5" aria-hidden="true" />
            <p className="text-sm text-[#68525A] leading-relaxed mb-8">
              Looking for matching gift hampers, bridal favours, or quick stock confirmation? Reach out directly on WhatsApp for warm, personal assistance from our boutique.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => navigate({ page: 'collection', slug: 'all' })}
                className="swes-btn-luxury px-6 py-2.5 bg-[#2A1F23] text-white text-xs font-medium hover:bg-[#A64B65] cursor-pointer whitespace-nowrap"
              >
                Shop Gift Edit
              </button>
              <a
                href={generalWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="swes-btn-luxury inline-flex items-center gap-2 px-5 py-2.5 border border-[#2A1F23] text-[#2A1F23] bg-white/60 text-xs font-medium hover:bg-white hover:border-[#A64B65] hover:text-[#8A3750] whitespace-nowrap"
              >
                <MessageCircle className="w-3.5 h-3.5 text-[#A64B65]" />
                WhatsApp Enquiry · {whatsappDisplay}
              </a>
            </div>
            <a
              href={instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-xs text-[#68525A] hover:text-[#A64B65] mt-6 transition-colors"
            >
              <Instagram className="w-3.5 h-3.5 text-[#B9945E]" />
              Follow us on Instagram at {instagramHandle}
            </a>
          </div>
        </div>
      </motion.section>

      {/* 7. Subtle Boutique Promise Strip */}
      <section className="border-t border-[#E8D5DB] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 md:grid-cols-3 gap-8 divide-y md:divide-y-0 md:divide-x divide-[#E8D5DB]">
          <div className="flex items-start gap-4 pt-2 md:pt-0 md:pr-6">
            <Sparkles className="w-5 h-5 text-[#B9945E] shrink-0 mt-0.5 stroke-[1.5]" />
            <div>
              <h3 className="font-serif text-lg font-medium text-[#2A1F23]">Handpicked Quality</h3>
              <p className="text-xs text-[#68525A] mt-1 leading-relaxed">
                Every blush ribbon, pearl clip, and gold-tone chain is carefully inspected before packing.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-4 pt-6 md:pt-0 md:px-6">
            <Truck className="w-5 h-5 text-[#B9945E] shrink-0 mt-0.5 stroke-[1.5]" />
            <div>
              <h3 className="font-serif text-lg font-medium text-[#2A1F23]">Across Tamil Nadu</h3>
              <p className="text-xs text-[#68525A] mt-1 leading-relaxed">
                Thoughtful doorstep delivery across all 38 districts with COD and direct UPI options.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-4 pt-6 md:pt-0 md:pl-6">
            <Gem className="w-5 h-5 text-[#B9945E] shrink-0 mt-0.5 stroke-[1.5]" />
            <div>
              <h3 className="font-serif text-lg font-medium text-[#2A1F23]">Personal WhatsApp Care</h3>
              <p className="text-xs text-[#68525A] mt-1 leading-relaxed">
                Direct product enquiries and gift box assistance whenever you need styling advice.
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
