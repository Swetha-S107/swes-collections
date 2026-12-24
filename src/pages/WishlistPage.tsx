import { Heart } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ProductCard } from '../components/ProductCard';

export function WishlistPage() {
  const { products, wishlist, toggleWishlist, addToCart, navigate } = useStore();
  const saved = products.filter((p) => wishlist.includes(p.id));

  return (
    <main className="bg-[#FCF9F7] min-h-screen py-8 sm:py-12 px-3 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <h1 className="font-serif text-3xl sm:text-4xl font-medium text-[#2D2226] mb-2">Wishlist</h1>
        <p className="text-sm text-[#6B555B] mb-7 sm:mb-10">
          Your saved favorites across SWES COLLECTIONS.
        </p>

        {saved.length === 0 ? (
          <div className="bg-white border border-[#E6D3D8] py-20 px-6 text-center">
            <Heart className="w-10 h-10 text-[#D9BFC6] stroke-[1.2] mx-auto mb-4" />
            <h2 className="font-serif text-2xl text-[#2D2226] mb-2">No saved pieces yet</h2>
            <p className="text-sm text-[#6B555B] mb-7">
              Tap the heart icon on any accessory to bookmark it here.
            </p>
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', slug: 'all' })}
              className="px-7 py-3 bg-[#A94B65] text-white text-sm font-medium hover:bg-[#8D3A51] cursor-pointer"
            >
              Explore Collections
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6 lg:gap-8">
            {saved.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                isWishlisted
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
