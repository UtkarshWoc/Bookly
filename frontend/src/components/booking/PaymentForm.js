'use client';

import { useState } from 'react';
import { CreditCard, LockSimple, ShieldCheck } from '@phosphor-icons/react';
import Button from '@/components/ui/Button';
import Field, { fieldErrors } from '@/components/ui/Field';
import { formatMoney } from '@/lib/format';

const TEST_CARDS = [
  { number: '4242 4242 4242 4242', label: 'Succeeds' },
  { number: '4000 0000 0000 0002', label: 'Is declined' },
];

const RAZORPAY_METHODS = ['UPI', 'Cards', 'NetBanking', 'Wallets'];

function formatCardNumber(value) {
  return value.replace(/\D/g, '').slice(0, 19).replace(/(.{4})/g, '$1 ').trim();
}

function formatExpiry(value) {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

export default function PaymentForm({ provider = 'mock', amount, currency, onPay, paying, disabled = false, error }) {
  const [form, setForm] = useState({ cardHolder: '', cardNumber: '', expiry: '', cvc: '' });
  const errors = fieldErrors(error);
  const set = (key, format = (v) => v) => (e) => setForm((f) => ({ ...f, [key]: format(e.target.value) }));

  const submit = (e) => {
    e.preventDefault();
    onPay(provider === 'razorpay' ? undefined : form);
  };

  if (provider === 'razorpay') {
    return (
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="rounded-2xl border border-line bg-paper/55 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink">Razorpay Checkout</p>
              <p className="mt-0.5 text-xs text-ink-soft">
                Pay securely in INR or supported currencies via Razorpay. Your held seats stay reserved during checkout.
              </p>
            </div>
            <ShieldCheck size={20} weight="duotone" className="shrink-0 text-teal" aria-hidden="true" />
          </div>
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Supported payment methods">
            {RAZORPAY_METHODS.map((method) => (
              <li
                key={method}
                className="rounded-full border border-line bg-card px-2.5 py-0.5 text-[11px] font-semibold text-ink-soft"
              >
                {method}
              </li>
            ))}
          </ul>
        </div>

        <Button type="submit" variant="accent" size="lg" loading={paying} disabled={disabled} className="w-full tabular-nums">
          <LockSimple size={16} weight="bold" aria-hidden="true" />
          <span>{disabled ? 'Hold expired' : `Pay ${formatMoney(amount, currency)} with Razorpay`}</span>
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field
        label="Name on card"
        name="cardHolder"
        placeholder="Alex Rivera…"
        autoComplete="cc-name"
        value={form.cardHolder}
        onChange={set('cardHolder')}
        error={errors.cardHolder}
        required
      />
      <Field
        label="Card number"
        name="cardNumber"
        inputMode="numeric"
        autoComplete="cc-number"
        spellCheck={false}
        placeholder="1234 5678 9012 3456…"
        value={form.cardNumber}
        onChange={set('cardNumber', formatCardNumber)}
        error={errors.cardNumber}
        required
      />
      <div className="grid grid-cols-2 gap-4">
        <Field
          label="Expiry"
          name="expiry"
          placeholder="MM/YY"
          inputMode="numeric"
          autoComplete="cc-exp"
          spellCheck={false}
          value={form.expiry}
          onChange={set('expiry', formatExpiry)}
          error={errors.expiry}
          required
        />
        <Field
          label="CVC"
          name="cvc"
          placeholder="123"
          inputMode="numeric"
          autoComplete="cc-csc"
          spellCheck={false}
          maxLength={4}
          value={form.cvc}
          onChange={set('cvc', (v) => v.replace(/\D/g, ''))}
          error={errors.cvc}
          required
        />
      </div>

      <div className="rounded-xl border border-dashed border-line bg-paper/50 px-4 py-3 text-sm">
        <p className="inline-flex items-center gap-1.5 font-semibold text-ink">
          <CreditCard size={15} weight="duotone" className="text-marigold-deep" aria-hidden="true" />
          <span>Demo mode: pick a test card</span>
        </p>
        <ul className="mt-2 flex flex-col gap-1.5">
          {TEST_CARDS.map((card) => (
            <li key={card.number} className="flex items-center justify-between gap-3">
              <button
                type="button"
                className="font-semibold text-teal tabular-nums hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marigold"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    cardNumber: card.number,
                    expiry: f.expiry || '12/30',
                    cvc: f.cvc || '123',
                    cardHolder: f.cardHolder || 'Demo Customer',
                  }))
                }
              >
                {card.number}
              </button>
              <span className="text-ink-soft">{card.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <Button type="submit" variant="accent" size="lg" loading={paying} disabled={disabled} className="w-full tabular-nums">
        <LockSimple size={16} weight="bold" aria-hidden="true" />
        <span>{disabled ? 'Hold expired' : `Pay ${formatMoney(amount, currency)}`}</span>
      </Button>
    </form>
  );
}
