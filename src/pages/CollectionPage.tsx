import { useMemo, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { getEffectivePrice } from '../lib/pricing';
import { ProductCard } from '../components/ProductCard';
import { isProductInStock } from '../lib/inventory';

interface CollectionPageProps {
  slug: string;
}

type SortOption = 'featured' | 'price-asc' | 'price-desc' | 'name-asc';

export function CollectionPage({ slug }: CollectionPageProps) {
  const {
    products,
    categories,
    wishlist,
    toggleWishlist,
    addToCart,
    navigate,
    searchQuery,
    setSearchQuery,
  } = useStore();
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [inStockOnly, setInStockOnly] = useState(false);

  const currentCollection = useMemo(
    () => categories.find((c) => c.slug === slug) || categories[0],
    [categories, slug]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (slug !== 'all') {
        if (slug === 'new-arrivals' && !p.isNewArrival) return false;
        else if (slug === 'best-sellers' && !p.isBestSeller) return false;
        else if (
          slug !== 'new-arrivals' &&
          slug !== 'best-sellers' &&
          p.category !== slug &&
          !p.collections.includes(slug)
        ) {
          return false;
        }
      }
      if (inStockOnly && !isProductInStock(p)) return false;
      if (q) {
        const hay = `${p.name} ${p.sku} ${p.category} ${p.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'price-asc') {
      sorted.sort((a, b) => getEffectivePrice(a) - getEffectivePrice(b));
    } else if (sortBy === 'price-desc') {
      sorted.sort((a, b) => getEffectivePrice(b) - getEffectivePrice(a));
    } else if (sortBy === 'name-asc') {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    }
    return sorted;
  }, [products, slug, searchQuery, sortBy, inStockOnly]);

  return (
    <main className="bg-[#FCF9F7] min-h-screen">
      <div className="bg-[#F8E9EC]/55 border-b border-[#E6D3D8] py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <p className="text-xs text-[#8D3A51] mb-2">
            <button
              type="button"
              onClick={() => navigate({ page: 'home' })}
              className="hover:underline cursor-pointer"
            >
              Home
            </button>
            <span className="mx-2 text-[#B98F9B]">/</span>
            <span>Collections</span>
            <span className="mx-2 text-[#B98F9B]">/</span>
            <span className="text-[#2D2226]">{currentCollection.name}</span>
          </p>
          <h1 className="font-serif text-4xl sm:text-5xl font-medium text-[#2D2226]">
            {currentCollection.name}
          </h1>
          <p className="text-sm text-[#6B555B] mt-2 max-w-2xl">
            {currentCollection.description}
          </p>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-10">
        {/* Category Switcher Rail */}
        <div className="flex items-center gap-2 overflow-x-auto swes-no-scrollbar pb-3.5 sm:pb-4 mb-5 sm:mb-6 border-b border-[#E6D3D8]">
          {categories.map((col) => {
            const active = col.slug === slug;
            return (
              <button
                key={col.slug}
                type="button"
                onClick={() => navigate({ page: 'collection', slug: col.slug })}
                className={`px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#2D2226] text-white'
                    : 'bg-white border border-[#E6D3D8] text-[#5A464C] hover:border-[#A94B65] hover:text-[#2D2226]'
                }`}
              >
                {col.name}
              </button>
            );
          })}
        </div>

        {/* Filter & Sort Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#6B555B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by name, style, or SKU..."
              className="w-full pl-9 pr-9 py-2 bg-white border border-[#E6D3D8] text-sm text-[#2D2226] placeholder:text-[#9A848A] focus:outline-none focus:border-[#A94B65]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B555B] hover:text-[#2D2226] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[#6B555B]">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => setInStockOnly(e.target.checked)}
                className="accent-[#A94B65]"
              />
              In stock only
            </label>

            <div className="inline-flex items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sort products"
                className="bg-white border border-[#E6D3D8] px-3 py-2 text-xs text-[#2D2226] focus:outline-none focus:border-[#A94B65] cursor-pointer"
              >
                <option value="featured">Sort: Featured</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
                <option value="name-asc">Name: A to Z</option>
              </select>
            </div>

            <span className="font-mono tabular-nums text-[#6B555B]">
              {filteredProducts.length} items
            </span>
          </div>
        </div>

        {/* Product Grid */}
        {filteredProducts.length === 0 ? (
          <div className="bg-white border border-[#E6D3D8] p-12 text-center">
            <h2 className="font-serif text-2xl text-[#2D2226] mb-2">No matching items</h2>
            <p className="text-sm text-[#6B555B] mb-6">
              Try clearing your search term or switching to another collection.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setInStockOnly(false);
                navigate({ page: 'collection', slug: 'all' });
              }}
              className="px-6 py-2.5 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6 lg:gap-8">
            {filteredProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                isWishlisted={wishlist.includes(product.id)}
                onToggleWishlist={toggleWishlist}
                onAddToCart={(id) => addToCart(id, 1)}
                onOpenProduct={(id) => navigate({ page: 'product', id })}
              />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
