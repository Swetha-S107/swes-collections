import { Instagram, MessageCircle } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  buildInstagramUrl,
  buildWhatsAppLink,
  formatWhatsAppDisplay,
  INSTAGRAM_HANDLE,
} from '../lib/pincode';

export function Footer() {
  const { navigate, route, settings } = useStore();

  const whatsappUrl = buildWhatsAppLink(
    'Hello SWES COLLECTIONS! I have a general enquiry about your accessories.',
    settings.whatsappNumber
  );
  const whatsappDisplay = formatWhatsAppDisplay(settings.whatsappNumber);
  const igHandle = settings.instagramHandle || INSTAGRAM_HANDLE;
  const igUrl = buildInstagramUrl(igHandle);

  const handleCategoriesJump = () => {
    if (route.page === 'home') {
      document.getElementById('categories')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    navigate({ page: 'home' });
    window.setTimeout(() => {
      document.getElementById('categories')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 320);
  };

  return (
    <footer className="bg-[#2A1F23] text-[#F4EBE6] border-t border-[#D8BD8D]/25">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8">
        <div className="lg:col-span-4 lg:pr-6">
          <h3 className="font-serif text-3xl font-medium tracking-[0.07em] text-white mb-2">
            SWES COLLECTIONS
          </h3>
          <div className="w-12 h-[1px] bg-[#D8BD8D] mb-4" aria-hidden="true" />
          <p className="font-serif italic text-base text-[#F4DFE6] mb-3">
            Your Style. Your Collection. Your Identity.
          </p>
          <p className="text-xs text-[#CDB5BC] leading-relaxed max-w-xs">
            A feminine boutique curating blush-pink hair accessories, lustrous pearl jewellery, dainty handbags, and keepsake gifts across Tamil Nadu.
          </p>
        </div>

        <div className="lg:col-span-2">
          <h4 className="font-serif text-lg text-[#D8BD8D] mb-4 tracking-[0.03em]">Explore</h4>
          <ul className="space-y-2.5 text-sm text-[#DEC8CE]">
            <li>
              <button
                type="button"
                onClick={() => navigate({ page: 'home' })}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Home
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => navigate({ page: 'collection', slug: 'all' })}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Shop All
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={handleCategoriesJump}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Categories
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => navigate({ page: 'track' })}
                className="hover:text-white transition-colors cursor-pointer"
              >
                My Orders
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => navigate({ page: 'about' })}
                className="hover:text-white transition-colors cursor-pointer"
              >
                About Us
              </button>
            </li>
          </ul>
        </div>

        <div className="lg:col-span-3">
          <h4 className="font-serif text-lg text-[#D8BD8D] mb-4 tracking-[0.03em]">Collections</h4>
          <ul className="space-y-2.5 text-sm text-[#DEC8CE]">
            {[
              { label: 'Hair Accessories', slug: 'hair-accessories' },
              { label: 'Chains & Necklaces', slug: 'chains-and-necklaces' },
              { label: 'Earrings', slug: 'earrings' },
              { label: 'Bangles & Bracelets', slug: 'bangles-and-bracelets' },
              { label: 'New Arrivals', slug: 'new-arrivals' },
            ].map((item) => (
              <li key={item.slug}>
                <button
                  type="button"
                  onClick={() => navigate({ page: 'collection', slug: item.slug })}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-3">
          <h4 className="font-serif text-lg text-[#D8BD8D] mb-4 tracking-[0.03em]">Connect &amp; Care</h4>
          <div className="space-y-3 text-sm mb-5">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 text-[#DEC8CE] hover:text-white transition-colors"
            >
              <MessageCircle className="w-4 h-4 text-[#D8BD8D] shrink-0" />
              <span>WhatsApp {whatsappDisplay}</span>
            </a>
            <a
              href={igUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 text-[#DEC8CE] hover:text-white transition-colors"
            >
              <Instagram className="w-4 h-4 text-[#D8BD8D] shrink-0" />
              <span>{igHandle}</span>
            </a>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#CDB5BC] pt-4 border-t border-[#433339]">
            <button
              type="button"
              onClick={() => navigate({ page: 'contact' })}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Contact
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'policy', type: 'shipping' })}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Shipping
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'policy', type: 'returns' })}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Returns
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'policy', type: 'privacy' })}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'policy', type: 'terms' })}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Terms
            </button>
          </div>
        </div>
      </div>

      <div className="border-t border-[#433339] px-4 sm:px-6 lg:px-8 py-5">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#CDB5BC]">
          <span>© {new Date().getFullYear()} SWES COLLECTIONS. Tamil Nadu, India.</span>
          <span>INR (₹) · Tamil Nadu Delivery · COD &amp; Direct GPay / UPI</span>
        </div>
      </div>
    </footer>
  );
}
