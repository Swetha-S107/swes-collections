import { ArrowRight, Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { getEffectivePrice } from '../lib/pricing';
import { formatInr } from '../lib/pincode';
import { isProductInStock } from '../lib/inventory';
import { SmartImage } from '../components/SmartImage';

export function CartPage() {
  const {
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

  return (
    <main className="bg-[#FCF9F7] min-h-screen py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto">
        <h1 className="font-serif text-4xl font-medium text-[#2D2226] mb-2">Shopping Bag</h1>
        <p className="text-sm text-[#6B555B] mb-10">
          Review your selected accessories before proceeding to Tamil Nadu delivery details.
        </p>

        {cart.length === 0 ? (
          <div className="bg-white border border-[#E6D3D8] py-20 px-6 text-center">
            <ShoppingBag className="w-10 h-10 text-[#D9BFC6] stroke-[1.2] mx-auto mb-4" />
            <h2 className="font-serif text-2xl text-[#2D2226] mb-2">Your bag is currently empty</h2>
            <p className="text-sm text-[#6B555B] mb-7">
              Browse our curated collections of hair accessories, jewellery, mini bags, and gifts.
            </p>
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', slug: 'all' })}
              className="px-7 py-3 bg-[#A94B65] text-white text-sm font-medium hover:bg-[#8D3A51] cursor-pointer"
            >
              Start Shopping
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-8 bg-white border border-[#E6D3D8] divide-y divide-[#E6D3D8]">
              {cart.map((item) => {
                const product = products.find((p) => p.id === item.productId);
                if (!product) return null;
                const unitPrice = getEffectivePrice(product);
                const inStock = isProductInStock(product);
                const exceedsStock = item.quantity > product.stock;
                return (
                  <div key={item.productId} className="p-5 sm:p-6 flex gap-5 items-center">
                    <button
                      type="button"
                      onClick={() => navigate({ page: 'product', id: product.id })}
                      className="w-24 h-24 bg-[#F5EDE8] shrink-0 overflow-hidden cursor-pointer"
                    >
                      <SmartImage
                        src={product.imageUrl}
                        alt={product.name}
                        objectPosition={product.imagePosition}
                        fallbackLabel={product.name}
                      />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] text-[#6B555B] mb-1">
                        {product.isDemo ? 'Demo Sample · ' : ''}
                        <span className="font-mono">{product.sku}</span>
                      </div>
                      <h2 className="font-serif text-xl font-medium text-[#2D2226] truncate">
                        {product.name}
                      </h2>
                      <p className="font-mono tabular-nums text-sm text-[#5A464C] mt-1">
                        {formatInr(unitPrice)} each
                      </p>
                      {!inStock ? (
                        <p className="text-[11px] font-medium text-[#8D3A51] mt-1">
                          OUT OF STOCK — remove this item before checkout.
                        </p>
                      ) : exceedsStock ? (
                        <p className="text-[11px] font-medium text-[#8D3A51] mt-1">
                          Only {product.stock} available in stock — reduce quantity before checkout.
                        </p>
                      ) : null}
                    </div>
                    <div className="flex flex-col items-end gap-3 shrink-0">
                      <span className="font-mono tabular-nums text-sm font-medium text-[#2D2226]">
                        {formatInr(unitPrice * item.quantity)}
                      </span>
                      <div className="inline-flex items-center border border-[#E6D3D8]">
                        <button
                          type="button"
                          onClick={() => updateCartQuantity(product.id, item.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="p-1.5 hover:bg-[#F5EDE8] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-3 text-xs font-mono tabular-nums">{item.quantity}</span>
                        <button
                          type="button"
                          disabled={!inStock || item.quantity >= product.stock}
                          onClick={() => updateCartQuantity(product.id, item.quantity + 1)}
                          aria-label="Increase quantity"
                          className="p-1.5 hover:bg-[#F5EDE8] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFromCart(product.id)}
                        className="inline-flex items-center gap-1 text-xs text-[#8C747B] hover:text-[#A94B65] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <aside className="lg:col-span-4 bg-white border border-[#E6D3D8] p-6 space-y-4">
              <h2 className="font-serif text-2xl font-medium text-[#2D2226] pb-3 border-b border-[#E6D3D8]">
                Order Summary
              </h2>
              <div className="flex justify-between text-sm text-[#6B555B]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums text-[#2D2226]">
                  {formatInr(cartSubtotal)}
                </span>
              </div>
              <div className="flex justify-between text-sm text-[#6B555B]">
                <span>Tamil Nadu Delivery</span>
                <span className="font-mono tabular-nums text-[#2D2226]">
                  {settings.deliveryRatesConfigured
                    ? deliveryCharge === 0
                      ? 'Free'
                      : formatInr(deliveryCharge)
                    : 'Not configured yet'}
                </span>
              </div>
              {settings.deliveryRatesConfigured && settings.freeDeliveryThresholdInr > 0 && (
                <p className="text-xs text-[#8D3A51]">
                  Free delivery across Tamil Nadu on orders above {formatInr(settings.freeDeliveryThresholdInr)}.
                </p>
              )}
              <div className="pt-4 border-t border-[#E6D3D8] flex justify-between items-baseline">
                <span className="font-serif text-xl font-medium">Final Total</span>
                <span className="font-mono tabular-nums text-lg font-semibold text-[#2D2226]">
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
                        One or more items in your bag are out of stock or exceed available quantity. Update your bag to continue.
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={hasUnavailable}
                      onClick={() => navigate({ page: 'checkout' })}
                      className="w-full py-3 bg-[#A94B65] text-white text-sm font-medium hover:bg-[#8D3A51] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Proceed to Checkout
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </>
                );
              })()}
              <button
                type="button"
                onClick={() => navigate({ page: 'collection', slug: 'all' })}
                className="w-full py-2.5 border border-[#E6D3D8] text-xs font-medium text-[#2D2226] hover:bg-[#F5EDE8] cursor-pointer"
              >
                Continue Shopping
              </button>
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
