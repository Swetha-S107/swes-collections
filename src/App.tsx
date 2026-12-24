import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { CartDrawer } from './components/CartDrawer';
import { Footer } from './components/Footer';
import { StoreProvider, useStore } from './context/StoreContext';
import { HomePage } from './pages/HomePage';
import { CollectionPage } from './pages/CollectionPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { WishlistPage } from './pages/WishlistPage';
import { TrackOrderPage } from './pages/TrackOrderPage';
import { AboutPage, ContactPage, PolicyPage } from './pages/InfoPages';
import { AdminDashboard } from './pages/AdminDashboard';

function StoreShell() {
  const { route, toast } = useStore();

  const routeKey =
    route.page === 'collection'
      ? `collection-${route.slug}`
      : route.page === 'product'
        ? `product-${route.id}`
        : route.page === 'policy'
          ? `policy-${route.type}`
          : route.page;

  const renderPage = () => {
    switch (route.page) {
      case 'home':
        return <HomePage />;
      case 'collection':
        return <CollectionPage slug={route.slug} />;
      case 'product':
        return <ProductDetailPage productId={route.id} />;
      case 'cart':
        return <CartPage />;
      case 'checkout':
        return <CheckoutPage />;
      case 'wishlist':
        return <WishlistPage />;
      case 'track':
        return <TrackOrderPage initialOrderCode={route.orderCode} />;
      case 'about':
        return <AboutPage />;
      case 'contact':
        return <ContactPage />;
      case 'policy':
        return <PolicyPage type={route.type} />;
      case 'admin':
        return <AdminDashboard />;
      default:
        return <HomePage />;
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-[#FDFBFA] text-[#2A1F23]">
        <Navbar />
        <div className="flex-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={routeKey}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            >
              {renderPage()}
            </motion.div>
          </AnimatePresence>
        </div>
        <Footer />
        <CartDrawer />

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="swes-toast fixed bottom-5 left-1/2 z-50 bg-[#2A1F23] text-[#FDFBFA] border border-[#D8BD8D]/35 px-5 py-2.5 text-xs font-medium shadow-xl whitespace-nowrap max-w-[92vw] truncate"
          >
            {toast}
          </div>
        )}
      </div>
    </MotionConfig>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <StoreShell />
      </StoreProvider>
    </ErrorBoundary>
  );
}
