import { useEffect, useState } from 'react';
import { CheckCircle2, Instagram, MapPin, MessageCircle } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { BRAND_IMAGES } from '../data/catalog';
import { useStore } from '../context/StoreContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildInstagramUrl,
  buildWhatsAppLink,
  formatWhatsAppDisplay,
} from '../lib/pincode';
import { SmartImage } from '../components/SmartImage';

export function AboutPage() {
  const { navigate } = useStore();
  return (
    <main className="bg-[#FDFBFA] min-h-screen py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 aspect-[4/3] overflow-hidden border border-[#E8D5DB] bg-[#F7F0EC]">
            <SmartImage
              src={BRAND_IMAGES.giftBanner}
              alt="About SWES COLLECTIONS"
              className="w-full h-full object-cover transition-transform duration-700 hover:scale-[1.03]"
            />
          </div>
          <div className="lg:col-span-6">
            <p className="text-[11px] tracking-[0.2em] uppercase text-[#B9945E] font-medium mb-3">
              Our Story
            </p>
            <h1 className="font-serif text-4xl sm:text-5xl font-medium text-[#2A1F23] mb-5 leading-tight">
              Your Style. Your Collection. Your Identity.
            </h1>
            <div className="swes-hairline-gold w-16 mb-5" aria-hidden="true" />
            <p className="text-sm text-[#68525A] leading-relaxed mb-4">
              SWES COLLECTIONS is a girls accessories and fashion collections boutique created for those who appreciate soft blush palettes, timeless pearl textures, and joyful everyday details.
            </p>
            <p className="text-sm text-[#68525A] leading-relaxed mb-8">
              Serving customers across Tamil Nadu, India, our collections span hair clips, silk scrunchies, hair bands, earrings, necklaces, bracelets, bangles, petite handbags, and ribbon-wrapped keepsake gift boxes.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate({ page: 'collection', slug: 'all' })}
                className="swes-btn-luxury px-6 py-2.5 bg-[#A64B65] text-white text-xs font-medium hover:bg-[#8A3750] cursor-pointer"
              >
                Explore Collections
              </button>
              <button
                type="button"
                onClick={() => navigate({ page: 'contact' })}
                className="swes-btn-luxury px-6 py-2.5 border border-[#2A1F23] text-[#2A1F23] text-xs font-medium hover:bg-[#FAF5F2] cursor-pointer"
              >
                Contact Support
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

export function ContactPage() {
  const { user, settings, signInGoogle } = useStore();
  const [name, setName] = useState(user?.displayName || '');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const whatsappDisplay = formatWhatsAppDisplay(settings.whatsappNumber);
  const whatsappUrl = buildWhatsAppLink(
    'Hello SWES COLLECTIONS! I have a question about your products and collections.',
    settings.whatsappNumber
  );
  const instagramHandle = settings.instagramHandle?.trim() || '@swes_softies';
  const instagramUrl = buildInstagramUrl(instagramHandle);

  const [sentNote, setSentNote] = useState<string | null>(null);

  useEffect(() => {
    if (user?.displayName && !name) setName(user.displayName);
    if (user?.email && !email) setEmail(user.email);
  }, [user, name, email]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSentNote(null);
    if (!user || !user.emailVerified) {
      setErr('Please sign in to submit a message, or contact us directly on WhatsApp.');
      return;
    }
    const cleanName = name.trim().slice(0, 100);
    const cleanPhone = phone.trim().slice(0, 24);
    const cleanEmail = email.trim().toLowerCase().slice(0, 140);
    const cleanMessage = message.trim().slice(0, 1000);
    if (cleanName.length < 2) {
      setErr('Please enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErr('Please enter a valid email address.');
      return;
    }
    if (cleanMessage.length < 5) {
      setErr('Please enter a short message (at least 5 characters).');
      return;
    }
    setSending(true);
    try {
      const id = `enq_${Date.now()}`;
      // Step 1: Send to server to record in Google Sheets ("Contact Messages") and alert Admin via WhatsApp Cloud API
      let sheetsStatus: 'saved' | 'failed' | 'not_configured' = 'failed';
      let whatsappStatus: 'sent' | 'failed' | 'not_configured' = 'not_configured';
      let whatsappNote = '';
      let sheetsNote = '';
      try {
        const relayResp = await fetch('/api/contact/message', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${await user.getIdToken()}`,
          },
          body: JSON.stringify({
            ownerId: user.uid,
            messageId: id,
            name: cleanName,
            phone: cleanPhone,
            email: cleanEmail,
            message: cleanMessage,
            adminWhatsAppNumber: settings.whatsappNumber,
          }),
        });
        const relayJson = (await relayResp.json().catch(() => null)) as {
          sheets?: { saved?: boolean; status?: 'saved' | 'failed' | 'not_configured'; message?: string };
          whatsapp?: { sent?: boolean; status?: 'sent' | 'failed' | 'not_configured'; message?: string };
        } | null;
        if (relayJson?.sheets?.status) sheetsStatus = relayJson.sheets.status;
        if (relayJson?.sheets?.message) sheetsNote = relayJson.sheets.message.slice(0, 240);
        if (relayJson?.whatsapp?.status) whatsappStatus = relayJson.whatsapp.status;
        if (relayJson?.whatsapp?.message) whatsappNote = relayJson.whatsapp.message.slice(0, 240);
      } catch {
        sheetsStatus = 'failed';
        sheetsNote = 'Could not reach server Google Sheets relay.';
        whatsappStatus = 'failed';
        whatsappNote = 'Could not reach server notification relay.';
      }

      // Step 2: Save message to Firestore so Admin Dashboard always displays it with status management
      await setDoc(doc(db, 'enquiries', id), {
        ownerId: user.uid,
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        message: cleanMessage,
        status: 'new',
        sheetsStatus,
        whatsappStatus,
        whatsappNote: (whatsappNote || sheetsNote).slice(0, 240),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setSent(true);
      setSentNote(
        sheetsStatus === 'saved'
          ? 'Your message has been saved for our team. We will respond soon.'
          : 'Your message is saved in the store inbox, but Google Sheets synchronization is currently unavailable.'
      );
      setMessage('');
    } catch (error) {
      setSent(false);
      setErr('Could not save your message right now. Please try again or reach us on WhatsApp.');
      handleFirestoreError(error, OperationType.CREATE, 'enquiries');
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="bg-[#FDFBFA] min-h-screen py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-5 space-y-6">
          <div>
            <p className="text-[11px] tracking-[0.2em] uppercase text-[#B9945E] font-medium mb-2">
              Personal Care
            </p>
            <h1 className="font-serif text-4xl font-medium text-[#2A1F23]">Contact Us</h1>
          </div>
          <p className="text-sm text-[#68525A] leading-relaxed">
            Reach out for product availability, custom gift boxes, bulk orders, or Tamil Nadu delivery questions.
          </p>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="swes-btn-luxury inline-flex items-center justify-center gap-2 w-full sm:w-auto px-6 py-3 bg-[#A64B65] text-white text-xs font-medium hover:bg-[#8A3750]"
          >
            <MessageCircle className="w-4 h-4" />
            WhatsApp Enquiry · {whatsappDisplay}
          </a>

          <div className="space-y-4 pt-5 border-t border-[#E8D5DB] text-sm">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 text-[#2A1F23] hover:text-[#A64B65] transition-colors"
            >
              <MessageCircle className="w-4 h-4 text-[#B9945E]" />
              <span>WhatsApp: {whatsappDisplay}</span>
            </a>
            <a
              href={instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 text-[#2A1F23] hover:text-[#A64B65] transition-colors"
            >
              <Instagram className="w-4 h-4 text-[#B9945E]" />
              <span>Instagram: {instagramHandle}</span>
            </a>
            <div className="flex items-center gap-3 text-[#68525A]">
              <MapPin className="w-4 h-4 text-[#B9945E]" />
              <span>Delivering across Tamil Nadu, India</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-[#E8D5DB] p-6 sm:p-8">
          {sent ? (
            <div className="py-10 text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-[#A64B65] mx-auto mb-1 stroke-[1.5]" />
              <h2 className="font-serif text-2xl text-[#2A1F23]">Message received</h2>
              <p className="text-sm text-[#68525A]">
                {sentNote || 'Thank you for writing to SWES COLLECTIONS. We will respond soon.'}
              </p>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="mt-2 px-5 py-2 border border-[#E8D5DB] text-xs font-medium text-[#5A464D] hover:bg-[#FAF5F2] cursor-pointer"
              >
                Send Another Message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <h2 className="font-serif text-2xl font-medium text-[#2A1F23] mb-2">Send a Message</h2>
              {err && <p className="text-xs text-[#8A3750] bg-[#FDF1F4] border border-[#E8D5DB] p-3">{err}</p>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2.5 border border-[#E8D5DB] bg-[#FDFBFA] text-sm focus:outline-none focus:border-[#A64B65]"
                />
                <input
                  type="tel"
                  placeholder="WhatsApp / Mobile"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2.5 border border-[#E8D5DB] bg-[#FDFBFA] text-sm focus:outline-none focus:border-[#A64B65]"
                />
              </div>
              <input
                type="email"
                required
                placeholder="Email Address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2.5 border border-[#E8D5DB] bg-[#FDFBFA] text-sm focus:outline-none focus:border-[#A64B65]"
              />
              <textarea
                rows={4}
                required
                placeholder="How can we help?"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full px-3 py-2.5 border border-[#E8D5DB] bg-[#FDFBFA] text-sm focus:outline-none focus:border-[#A64B65]"
              />
              {!user ? (
                <button
                  type="button"
                  onClick={signInGoogle}
                  className="swes-btn-luxury px-6 py-2.5 bg-[#2A1F23] text-white text-xs font-medium hover:bg-[#A64B65] cursor-pointer"
                >
                  Sign in with Google to Send
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={sending}
                  className="swes-btn-luxury px-6 py-2.5 bg-[#A64B65] text-white text-xs font-medium hover:bg-[#8A3750] disabled:opacity-50 cursor-pointer"
                >
                  {sending ? 'Sending...' : 'Send Message'}
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </main>
  );
}

export function PolicyPage({ type }: { type: 'privacy' | 'shipping' | 'returns' | 'terms' }) {
  const { settings } = useStore();
  const map = {
    privacy: { title: 'Privacy Policy', body: settings.privacyPolicy },
    shipping: { title: 'Shipping Policy', body: settings.shippingPolicy },
    returns: { title: 'Return & Refund Policy', body: settings.returnPolicy },
    terms: { title: 'Terms & Conditions', body: settings.termsPolicy },
  }[type];

  return (
    <main className="bg-[#FDFBFA] min-h-screen py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto bg-white border border-[#E8D5DB] p-8 sm:p-12">
        <p className="text-[11px] tracking-[0.2em] uppercase text-[#B9945E] font-medium mb-2">
          SWES COLLECTIONS
        </p>
        <h1 className="font-serif text-4xl font-medium text-[#2A1F23] mb-6">{map.title}</h1>
        <p className="text-sm text-[#68525A] leading-relaxed whitespace-pre-line">{map.body}</p>
      </div>
    </main>
  );
}
