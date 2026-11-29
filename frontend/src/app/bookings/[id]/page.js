'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle } from '@phosphor-icons/react';
import { bookingsApi } from '@/lib/api/bookings.api';
import { newIdempotencyKey } from '@/lib/api/client';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { useToast } from '@/context/ToastContext';
import HoldTimer from '@/components/booking/HoldTimer';
import PaymentForm from '@/components/booking/PaymentForm';
import TicketCard from '@/components/booking/TicketCard';
import Button, { ButtonLink } from '@/components/ui/Button';
import StatusPill from '@/components/ui/StatusPill';
import { BookingsSkeleton, ErrorNotice } from '@/components/ui/States';
import { FadeIn } from '@/components/motion/MotionPrimitives';

const OUTCOME_COPY = {
  FAILED: { title: 'Payment didn’t go through', body: 'Your seats were released so others can book them. You can pick seats again and retry.' },
  EXPIRED: { title: 'Your hold ran out', body: 'Seats are held for 5 minutes. They’re back on sale now. Pick them again if they’re still free.' },
  CANCELLED: { title: 'You released these seats', body: 'Nothing was charged. The seats are back on sale.' },
};

function announceChange() {
  window.dispatchEvent(new CustomEvent('bookly:bookings-changed'));
}

let razorpayLoader = null;
function loadRazorpaySdk() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Window unavailable'));
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (!razorpayLoader) {
    razorpayLoader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Razorpay failed to load')));
      script.onerror = () => {
        razorpayLoader = null;
        reject(new Error('Could not load Razorpay checkout'));
      };
      document.body.appendChild(script);
    });
  }
  return razorpayLoader;
}

export default function BookingPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { allowed } = useRequireAuth();
  const { notify } = useToast();

  const [booking, setBooking] = useState(null);
  const [paymentConfig, setPaymentConfig] = useState({ provider: 'mock', keyId: null });
  const [loadError, setLoadError] = useState(null);
  const [payError, setPayError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [holdEnded, setHoldEnded] = useState(false);
  // A fresh key per payment attempt; reused if the same attempt is retried.
  const [payKey, setPayKey] = useState(() => newIdempotencyKey('pay'));

  const load = useCallback(() => {
    bookingsApi.get(id).then(({ booking: b }) => setBooking(b)).catch(setLoadError);
  }, [id]);

  const handleExpire = useCallback(() => {
    setHoldEnded(true);
    load();
  }, [load]);

  useEffect(() => {
    if (!holdEnded || booking?.status !== 'PENDING') return undefined;
    const timer = setTimeout(load, 1500);
    return () => clearTimeout(timer);
  }, [holdEnded, booking, load]);

  useEffect(() => {
    if (!allowed) return;
    load();
    bookingsApi.paymentConfig().then(setPaymentConfig).catch(() => {});
  }, [allowed, load]);

  const payWithMock = async (card) => {
    setBusy('pay');
    setPayError(null);
    try {
      const { booking: b } = await bookingsApi.pay(id, card, payKey);
      setBooking(b);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      notify('Payment received. Enjoy the show!', 'success');
    } catch (err) {
      if (err.status === 400) {
        setPayError(err);
      } else {
        if (err.details?.booking) setBooking(err.details.booking);
        else load();
        notify(err.message, 'error');
      }
      setPayKey(newIdempotencyKey('pay'));
    } finally {
      setBusy(null);
      announceChange();
    }
  };

  const payWithRazorpay = async () => {
    setBusy('pay');
    setPayError(null);
    try {
      const [{ order }, RazorpayCheckout] = await Promise.all([
        bookingsApi.createRazorpayOrder(id, payKey),
        loadRazorpaySdk(),
      ]);

      const rzp = new RazorpayCheckout({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'Bookly',
        description: `${booking.event.title} (${booking.seats.join(', ')})`,
        order_id: order.orderId,
        prefill: user ? { name: user.name, email: user.email } : undefined,
        notes: { bookingId: booking.id, eventId: booking.eventId },
        theme: { color: '#16213E' },
        modal: {
          ondismiss: () => setBusy(null),
        },
        handler: async (response) => {
          setBusy('pay');
          try {
            const { booking: b } = await bookingsApi.verifyRazorpayPayment(id, response, newIdempotencyKey('rzp'));
            setBooking(b);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            notify('Payment verified. Enjoy the show!', 'success');
          } catch (err) {
            if (err.details?.booking) setBooking(err.details.booking);
            else load();
            notify(err.message, 'error');
          } finally {
            setBusy(null);
            setPayKey(newIdempotencyKey('pay'));
            announceChange();
          }
        },
      });

      rzp.on('payment.failed', (res) => {
        notify(res?.error?.description || 'Payment failed', 'error');
        setBusy(null);
        setPayKey(newIdempotencyKey('pay'));
        load();
      });

      rzp.open();
    } catch (err) {
      if (err.details?.booking) setBooking(err.details.booking);
      notify(err.message, 'error');
      setBusy(null);
      setPayKey(newIdempotencyKey('pay'));
    }
  };

  const pay = (card) => (paymentConfig.provider === 'razorpay' ? payWithRazorpay() : payWithMock(card));

  const release = async () => {
    setBusy('release');
    try {
      const { booking: b } = await bookingsApi.cancel(id, newIdempotencyKey('cancel'));
      setBooking(b);
      announceChange();
    } catch (err) {
      notify(err.message, 'error');
      load();
    } finally {
      setBusy(null);
    }
  };

  if (!allowed) return <BookingsSkeleton />;
  if (loadError) return <ErrorNotice error={loadError} />;
  if (!booking) return <BookingsSkeleton />;

  if (booking.status === 'CONFIRMED') {
    return (
      <FadeIn>
        <div className="py-6">
          <div className="mb-10 text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-3.5 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-teal">
              <CheckCircle size={15} weight="duotone" aria-hidden="true" />
              Booking confirmed
            </span>
            <h1 className="mt-4 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">You’re in.</h1>
            <p className="mt-3 text-ink-soft">Show this ticket at the door. We’ve also added it to My tickets.</p>
          </div>
          <TicketCard booking={booking} />
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/bookings" variant="outline">
              My tickets
            </ButtonLink>
            <ButtonLink href="/" variant="ghost">
              Find another event
            </ButtonLink>
          </div>
        </div>
      </FadeIn>
    );
  }

  const summary = (
    <div className="rounded-[18px] border border-line bg-card p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold">{booking.event.title}</h2>
          <p className="mt-1 text-sm text-ink-soft tabular-nums">
            {formatDateTime(booking.event.startsAt)}, {booking.event.venue}
          </p>
        </div>
        <StatusPill status={booking.status} />
      </div>
      <dl className="mt-6 flex flex-col gap-2 border-t border-line pt-4">
        <div className="flex justify-between">
          <dt className="text-ink-soft">Seats</dt>
          <dd className="font-semibold tabular-nums">{booking.seats.join(', ')}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-ink-soft tabular-nums">
            {booking.seats.length} × {formatMoney(booking.unitPrice, booking.currency)}
          </dt>
          <dd className="font-display text-xl font-bold tabular-nums">{formatMoney(booking.amount, booking.currency)}</dd>
        </div>
      </dl>
    </div>
  );

  if (booking.status !== 'PENDING') {
    const copy = OUTCOME_COPY[booking.status];
    return (
      <FadeIn>
        <div className="mx-auto max-w-xl py-6">
          <h1 className="font-display text-4xl font-extrabold tracking-tight">{copy.title}</h1>
          <p className="mt-3 text-ink-soft">
            {booking.failureReason && booking.status === 'FAILED' ? `${booking.failureReason}. ` : ''}
            {copy.body}
          </p>
          <div className="mt-8">{summary}</div>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href={`/events/${booking.eventId}`}>Choose seats again</ButtonLink>
            <ButtonLink href="/bookings" variant="ghost">
              My tickets
            </ButtonLink>
          </div>
        </div>
      </FadeIn>
    );
  }

  const holdSeconds = booking.createdAt
    ? Math.max(1, Math.round((new Date(booking.holdExpiresAt).getTime() - new Date(booking.createdAt).getTime()) / 1000))
    : 300;

  return (
    <FadeIn>
      <div className="py-2">
        <Link
          href={`/events/${booking.eventId}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold"
        >
          <ArrowLeft size={16} weight="bold" aria-hidden="true" />
          <span>Back to the seat map</span>
        </Link>
        <h1 className="mt-6 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Checkout</h1>

        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_420px]">
          <div className="flex flex-col gap-6">
            <HoldTimer expiresAt={booking.holdExpiresAt} totalSeconds={holdSeconds} onExpire={handleExpire} />
            {summary}
            <Button
              variant="danger"
              className="self-start"
              loading={busy === 'release'}
              disabled={busy === 'pay' || holdEnded}
              onClick={release}
            >
              Release these seats
            </Button>
          </div>
          <section aria-labelledby="pay-heading" className="rounded-[18px] border border-line bg-card p-6 shadow-[0_12px_36px_-28px_rgba(22,33,62,0.28)]">
            <h2 id="pay-heading" className="mb-5 font-display text-xl font-bold">
              Payment details
            </h2>
            <PaymentForm
              provider={paymentConfig.provider}
              amount={booking.amount}
              currency={booking.currency}
              onPay={pay}
              paying={busy === 'pay'}
              disabled={holdEnded}
              error={payError}
            />
          </section>
        </div>
      </div>
    </FadeIn>
  );
}
