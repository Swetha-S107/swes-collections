import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { getEffectivePrice } from '../lib/pricing';
import { formatInr } from '../lib/pincode';
import { isProductInStock } from '../lib/inventory';
import { SmartImage } from './SmartImage';

export function CartDrawer() {
  const {
    cartDrawerOpen,
    setCartDrawerOpen,
    cart,
    products,
    cartSubtotal,
    deliveryCharge,
    cartTotal,
    settings,
    updateCartQuantity,
    removeFromCart,
    navigate,
  } = useStore();

  if (!cartDrawerOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="swes-backdrop fixed inset-0 bg-[#2A1F23]/35"
        onClick={() => setCartDrawerOpen(false)}
        aria-hidden="true"
      />
      <aside
        className="swes-drawer-panel relative w-full max-w-md bg-[#FDFBFA] h-full shadow-2xl flex flex-col border-l border-[#E8D5DB]"
        aria-label="Shopping bag drawer"
      >
        <div className="px-6 py-5 border-b border-[#E6D3D8] flex items-center justify-between bg-white">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#A94B65]" />
            <h2 className="font-serif text-2xl font-medium text-[#2D2226]">Shopping Bag</h2>
          </div>
          <button
            type="button"
            onClick={() => setCartDrawerOpen(false)}
            aria-label="Close bag"
            className="p-1.5 text-[#6B555B] hover:text-[#2D2226] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <ShoppingBag className="w-10 h-10 text-[#D9BFC6] stroke-[1.2] mb-4" />
              <p className="font-serif text-xl text-[#2D2226] mb-1">Your bag is empty</p>
              <p className="text-sm text-[#6B555B] mb-6 max-w-xs">
                Explore pearl hair clips, silk scrunchies, dainty jewellery, and mini handbags.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCartDrawerOpen(false);
                  navigate({ page: 'collection', slug: 'all' });
                }}
                className="px-6 py-2.5 bg-[#A94B65] text-white text-sm font-medium hover:bg-[#8D3A51] transition-colors cursor-pointer"
              >
                Explore Collections
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-[#E6D3D8]">
              {cart.map((item) => {
                const product = products.find((p) => p.id === item.productId);
                if (!product) return null;
                const price = getEffectivePrice(product);
                const inStock = isProductInStock(product);
                return (
                  <li key={item.productId} className="py-4 flex gap-4">
                    <button
                      type="button"
                      onClick={() => {
                        setCartDrawerOpen(false);
                        navigate({ page: 'product', id: product.id });
                      }}
                      className="w-20 h-20 bg-[#F5EDE8] shrink-0 overflow-hidden cursor-pointer"
                    >
                      <SmartImage
                        src={product.imageUrl}
                        alt={product.name}
                        objectPosition={product.imagePosition}
                        fallbackLabel={product.name}
                      />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-serif text-base font-medium text-[#2D2226] leading-snug truncate">
                          {product.name}
                        </h3>
                        <button
                          type="button"
                          onClick={() => removeFromCart(product.id)}
                          aria-label={`Remove ${product.name}`}
                          className="text-[#9A848A] hover:text-[#A94B65] p-0.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-xs text-[#6B555B] mt-0.5">
                        {product.isDemo ? 'Demo Sample · ' : ''}
                        {formatInr(price)} each
                      </p>
                      {!inStock && (
                        <p className="text-[11px] font-medium text-[#8D3A51] mt-0.5">OUT OF STOCK</p>
                      )}
                      {inStock && item.quantity > product.stock && (
                        <p className="text-[11px] font-medium text-[#8D3A51] mt-0.5">
                          Only {product.stock} left
                        </p>
                      )}
                      <div className="mt-3 flex items-center justify-between">
                        <div className="inline-flex items-center border border-[#E6D3D8] bg-white">
                          <button
                            type="button"
                            onClick={() => updateCartQuantity(product.id, item.quantity - 1)}
                            aria-label="Decrease quantity"
                            className="p-1.5 text-[#5A464C] hover:text-[#2D2226] cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-2.5 text-xs font-mono tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={!inStock || item.quantity >= product.stock}
                            onClick={() => updateCartQuantity(product.id, item.quantity + 1)}
                            aria-label="Increase quantity"
                            className="p-1.5 text-[#5A464C] hover:text-[#2D2226] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="font-mono tabular-nums text-sm font-medium text-[#2D2226]">
                          {formatInr(price * item.quantity)}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {cart.length > 0 && (
          <div className="px-6 py-5 bg-white border-t border-[#E6D3D8] space-y-3">
            <div className="flex items-center justify-between text-sm text-[#6B555B]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums text-[#2D2226]">
                {formatInr(cartSubtotal)}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm text-[#6B555B]">
              <span>Tamil Nadu Delivery</span>
              <span className="font-mono tabular-nums text-[#2D2226]">
                {settings.deliveryRatesConfigured
                  ? deliveryCharge === 0
                    ? 'Free'
                    : formatInr(deliveryCharge)
                  : 'Confirmed at checkout'}
              </span>
            </div>
            <div className="pt-3 border-t border-[#F0E3E7] flex items-center justify-between">
              <span className="font-serif text-lg font-medium">Estimated Total</span>
              <span className="font-mono tabular-nums text-base font-semibold text-[#2D2226]">
                {formatInr(cartTotal)}
              </span>
            </div>
            {(() => {
              const hasUnavailable = cart.some((item) => {
                const p = products.find((prod) => prod.id === item.productId);
                return !p || !isProductInStock(p) || item.quantity > p.stock;
              });
              return (
                <>
                  {hasUnavailable && (
                    <p className="text-[11px] font-medium text-[#8D3A51] bg-[#FFF1F2] border border-[#F5C6CE] px-3 py-2">
                      Remove out-of-stock items or adjust quantities before checking out.
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCartDrawerOpen(false);
                        navigate({ page: 'cart' });
                      }}
                      className="py-2.5 px-4 border border-[#2D2226] text-[#2D2226] text-xs font-medium hover:bg-[#F5EDE8] transition-colors cursor-pointer"
                    >
                      View Bag
                    </button>
                    <button
                      type="button"
                      disabled={hasUnavailable}
                      onClick={() => {
                        setCartDrawerOpen(false);
                        navigate({ page: 'checkout' });
                      }}
                      className="py-2.5 px-4 bg-[#A94B65] text-white text-xs font-medium hover:bg-[#8D3A51] transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Checkout
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </aside>
    </div>
  );
}
