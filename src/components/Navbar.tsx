import { useEffect, useState } from 'react';
import { Heart, LogOut, Menu, Search, ShoppingBag, UserRound, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { buildWhatsAppLink, formatWhatsAppDisplay } from '../lib/pincode';

export function Navbar() {
  const {
    route,
    navigate,
    cartCount,
    wishlist,
    setCartDrawerOpen,
    settings,
    searchQuery,
    setSearchQuery,
    user,
    authChecking,
    authError,
    clearAuthError,
    signInEmail,
    signUpEmail,
    sendPasswordReset,
    signInGoogle,
    signOutUser,
  } = useStore();
  const [bannerVisible, setBannerVisible] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountMode, setAccountMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountPassword, setAccountPassword] = useState('');

  useEffect(() => {
    const openAccount = (event: Event) => {
      const customEvent = event as CustomEvent<{ mode?: 'signin' | 'signup' | 'reset' }>;
      clearAuthError();
      setAccountMode(customEvent.detail?.mode || 'signin');
      setAccountOpen(true);
    };
    const closeAccount = () => setAccountOpen(false);
    window.addEventListener('swes-open-account', openAccount);
    window.addEventListener('swes-auth-complete', closeAccount);
    return () => {
      window.removeEventListener('swes-open-account', openAccount);
      window.removeEventListener('swes-auth-complete', closeAccount);
    };
  }, [clearAuthError]);
  const generalWhatsAppUrl = buildWhatsAppLink(
    'Hello SWES COLLECTIONS! I would like to enquire about your accessories collection.'
  );
  const whatsappDisplay = formatWhatsAppDisplay();
  const publicAnnouncementText = settings.announcementText
    .replace(/\+?\d(?:[\s().-]*\d){9,14}/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchOpen(false);
    setMobileMenuOpen(false);
    navigate({ page: 'collection', slug: 'all' });
  };

  const handleCategoriesClick = () => {
    if (route.page === 'home') {
      const target = document.getElementById('categories');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
    navigate({ page: 'home' });
    window.setTimeout(() => {
      document.getElementById('categories')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 320);
  };

  const navItems: Array<{ label: string; active: boolean; onClick: () => void }> = [
    {
      label: 'Home',
      active: route.page === 'home',
      onClick: () => navigate({ page: 'home' }),
    },
    {
      label: 'Shop',
      active: route.page === 'collection',
      onClick: () => navigate({ page: 'collection', slug: 'all' }),
    },
    {
      label: 'Categories',
      active: false,
      onClick: handleCategoriesClick,
    },
    {
      label: 'My Orders',
      active: route.page === 'track',
      onClick: () => navigate({ page: 'track' }),
    },
    {
      label: 'Contact',
      active: route.page === 'contact',
      onClick: () => navigate({ page: 'contact' }),
    },
  ];

  return (
    <div className="sticky top-0 z-40">
      {bannerVisible && (
        <div className="bg-[#2A1F23] text-[#F9ECF0] text-[11px] sm:text-xs h-8 px-4 flex items-center justify-center relative border-b border-[#D8BD8D]/20">
          <a
            href={generalWhatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="truncate max-w-[85vw] tracking-[0.02em] hover:text-[#D8BD8D] transition-colors"
          >
            {publicAnnouncementText}
          </a>
          <button
            type="button"
            onClick={() => setBannerVisible(false)}
            aria-label="Dismiss announcement"
            className="absolute right-3 p-1 text-[#D8BFC7] hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <header className="bg-[#FDFBFA]/95 border-b border-[#E8D5DB] backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 -ml-2 text-[#2A1F23] hover:text-[#A64B65] cursor-pointer transition-colors"
            >
              <Menu className="w-5 h-5 stroke-[1.6]" />
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'home' })}
              className="font-serif text-xl sm:text-2xl font-semibold tracking-[0.08em] text-[#2A1F23] whitespace-nowrap shrink-0 cursor-pointer hover:text-[#A64B65] transition-colors"
            >
              SWES COLLECTIONS
            </button>
          </div>

          {/* Zone 2: Clean single-line typography nav links */}
          <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
            {navItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className={`relative text-[13px] font-medium tracking-[0.02em] whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer after:content-[''] after:absolute after:left-0 after:right-0 after:bottom-0 after:h-[1px] after:transition-transform after:duration-200 after:origin-left ${
                  item.active
                    ? 'text-[#8A3750] after:bg-[#A64B65] after:scale-x-100'
                    : 'text-[#5A464D] hover:text-[#2A1F23] after:bg-[#D8BD8D] after:scale-x-0 hover:after:scale-x-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Compact shopping utilities */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                clearAuthError();
                setAccountOpen(true);
              }}
              aria-label={user ? 'Open account' : 'Sign in'}
              title={user?.email || 'Customer account'}
              className="p-2 text-[#2A1F23] hover:text-[#A64B65] transition-colors cursor-pointer"
            >
              <UserRound className="w-4 h-4 stroke-[1.6]" />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              aria-label="Search accessories"
              className="p-2 text-[#2A1F23] hover:text-[#A64B65] transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4 stroke-[1.6]" />
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'wishlist' })}
              aria-label="Open wishlist"
              className="relative p-2 text-[#2A1F23] hover:text-[#A64B65] transition-colors cursor-pointer"
            >
              <Heart className="w-4 h-4 stroke-[1.6]" />
              {wishlist.length > 0 && (
                <span className="font-mono tabular-nums text-[10px] font-medium text-[#A64B65] absolute top-1 right-0.5">
                  {wishlist.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              aria-label="Open shopping bag"
              className="swes-btn-luxury inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#A64B65] text-white text-xs font-medium hover:bg-[#8A3750] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5 stroke-[1.75]" />
              <span className="font-mono tabular-nums">Bag ({cartCount})</span>
            </button>
          </div>
        </div>

        {/* Inline expandable search bar */}
        {searchOpen && (
          <div className="border-t border-[#E8D5DB] bg-white px-4 sm:px-6 lg:px-8 py-3 swes-backdrop">
            <form onSubmit={handleSearchSubmit} className="max-w-3xl mx-auto flex items-center gap-3">
              <Search className="w-4 h-4 text-[#68525A] shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search pearl clips, silk scrunchies, mini handbags, earrings..."
                autoFocus
                className="flex-1 bg-transparent text-sm text-[#2A1F23] placeholder:text-[#9A848B] focus:outline-none py-1"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-xs text-[#68525A] hover:text-[#2A1F23] cursor-pointer whitespace-nowrap"
                >
                  Clear
                </button>
              )}
              <button
                type="submit"
                className="swes-btn-luxury px-4 py-1.5 bg-[#2A1F23] text-white text-xs font-medium hover:bg-[#A64B65] whitespace-nowrap cursor-pointer"
              >
                Search
              </button>
            </form>
          </div>
        )}
      </header>

      {/* Mobile slide-over navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="swes-backdrop fixed inset-0 bg-[#2A1F23]/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] bg-[#FDFBFA] h-full shadow-2xl flex flex-col p-6 border-r border-[#E8D5DB]">
            <div className="flex items-center justify-between pb-5 border-b border-[#E8D5DB]">
              <span className="font-serif text-xl font-semibold tracking-[0.07em] text-[#2A1F23]">
                SWES COLLECTIONS
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="p-1.5 text-[#2A1F23] hover:text-[#A64B65] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="py-5 flex flex-col gap-0.5 overflow-y-auto">
              {[
                ...navItems.map((i) => ({ label: i.label, action: i.onClick })),
                { label: 'About Us', action: () => navigate({ page: 'about' }) },
                { label: 'Wishlist', action: () => navigate({ page: 'wishlist' }) },
                { label: 'Shopping Bag', action: () => navigate({ page: 'cart' }) },
              ].map((entry) => (
                <button
                  key={entry.label}
                  type="button"
                  onClick={() => {
                    entry.action();
                    setMobileMenuOpen(false);
                  }}
                  className="text-left py-2.5 text-[15px] font-medium text-[#2A1F23] hover:text-[#A64B65] border-b border-[#F2E4E9] cursor-pointer transition-colors"
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <div className="mt-auto pt-4 border-t border-[#E8D5DB] text-xs text-[#68525A] space-y-1">
              <p className="font-serif text-sm text-[#2A1F23]">Your Style. Your Collection. Your Identity.</p>
              <a
                href={generalWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#8A3750] hover:underline pt-1 inline-block font-medium"
              >
                WhatsApp {whatsappDisplay}
              </a>
            </div>
          </div>
        </div>
      )}

      {accountOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center px-4 bg-[#2A1F23]/35" role="dialog" aria-modal="true" aria-label="Customer account">
          <div className="w-full max-w-sm bg-[#FDFBFA] border border-[#E8D5DB] shadow-2xl p-5">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-serif text-xl text-[#2A1F23]">
                {user ? 'My Account' : accountMode === 'signup' ? 'Create Account' : accountMode === 'reset' ? 'Reset Password' : 'Customer Sign In'}
              </h2>
              <button type="button" onClick={() => setAccountOpen(false)} aria-label="Close account dialog" className="p-1 text-[#68525A] hover:text-[#A64B65] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {user ? (
              <div className="space-y-4">
                <div className="border border-[#E8D5DB] px-4 py-3">
                  <p className="text-xs text-[#68525A]">Signed in as</p>
                  <p className="mt-1 text-sm font-medium text-[#2A1F23] break-all">{user.email}</p>
                  {!user.emailVerified && <p className="mt-2 text-xs text-[#A64B65]">Email verification pending.</p>}
                </div>
                <button
                  type="button"
                  disabled={authChecking}
                  onClick={async () => {
                    await signOutUser();
                    setAccountOpen(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#2A1F23] text-white text-sm cursor-pointer disabled:opacity-60"
                >
                  <LogOut className="w-4 h-4" /> Sign Out
                </button>
              </div>
            ) : (
              <form
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (accountMode === 'reset') {
                    await sendPasswordReset(accountEmail);
                  } else if (accountMode === 'signup') {
                    await signUpEmail(accountEmail, accountPassword);
                  } else {
                    await signInEmail(accountEmail, accountPassword);
                  }
                }}
                className="space-y-3"
              >
                <input
                  type="email"
                  required
                  value={accountEmail}
                  onChange={(event) => setAccountEmail(event.target.value)}
                  placeholder="Email address"
                  autoComplete="email"
                  className="w-full border border-[#DDBDCF] px-3 py-2.5 text-sm outline-none focus:border-[#A64B65]"
                />
                {accountMode !== 'reset' && (
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={accountPassword}
                    onChange={(event) => setAccountPassword(event.target.value)}
                    placeholder="Password"
                    autoComplete={accountMode === 'signup' ? 'new-password' : 'current-password'}
                    className="w-full border border-[#DDBDCF] px-3 py-2.5 text-sm outline-none focus:border-[#A64B65]"
                  />
                )}
                {authError && <p className="text-xs text-[#A64B65]" role="alert">{authError}</p>}
                <button type="submit" disabled={authChecking} className="w-full px-4 py-2.5 bg-[#A64B65] text-white text-sm cursor-pointer disabled:opacity-60">
                  {authChecking ? 'Please wait...' : accountMode === 'signup' ? 'Create Account' : accountMode === 'reset' ? 'Send Reset Email' : 'Sign In'}
                </button>
                <button
                  type="button"
                  disabled={authChecking}
                  onClick={() => void signInGoogle()}
                  className="w-full px-4 py-2.5 border border-[#DDBDCF] text-sm text-[#2A1F23] cursor-pointer disabled:opacity-60"
                >
                  Continue with Google
                </button>
                <div className="flex justify-between gap-2 text-xs text-[#68525A]">
                  <button type="button" onClick={() => setAccountMode(accountMode === 'signup' ? 'signin' : 'signup')} className="hover:text-[#A64B65] cursor-pointer">
                    {accountMode === 'signup' ? 'Already have an account?' : 'Create account'}
                  </button>
                  {accountMode !== 'reset' && (
                    <button type="button" onClick={() => setAccountMode('reset')} className="hover:text-[#A64B65] cursor-pointer">
                      Forgot password?
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
