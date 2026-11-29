const crypto = require('crypto');
const { describe, it, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGO_URI = 'mongodb://localhost:27017';
process.env.BOOKING_REDIS_URL = 'redis://localhost:6379/3';
process.env.SEAT_SERVICE_ADDR = 'localhost:50051';
process.env.EVENT_SERVICE_URL = 'http://localhost:8002';
process.env.PAYMENT_LATENCY_MS = '1';

const redisStore = new Map();
const published = [];
const fakeRedis = {
  async set(key, value, ...args) {
    if (args.includes('NX') && redisStore.has(key)) return null;
    redisStore.set(key, value);
    return 'OK';
  },
  async get(key) {
    return redisStore.get(key) ?? null;
  },
  async del(key) {
    redisStore.delete(key);
    return 1;
  },
  async releaseIfOwner(key, owner) {
    if (redisStore.get(key) === owner) {
      redisStore.delete(key);
      return 1;
    }
    return 0;
  },
  async publish(channel, msg) {
    published.push({ channel, msg: JSON.parse(msg) });
    return 1;
  },
  async xadd(stream, ...args) {
    const payloadIdx = args.indexOf('payload');
    const msg = payloadIdx >= 0 ? JSON.parse(args[payloadIdx + 1]) : {};
    published.push({ stream, msg });
    return '1-0';
  },
};

require.cache[require.resolve('../src/config/redis')] = {
  id: require.resolve('../src/config/redis'),
  filename: require.resolve('../src/config/redis'),
  loaded: true,
  exports: fakeRedis,
};
require.cache[require.resolve('../src/config/eventRedis')] = {
  id: require.resolve('../src/config/eventRedis'),
  filename: require.resolve('../src/config/eventRedis'),
  loaded: true,
  exports: fakeRedis,
};

const idempotency = require('../src/middlewares/idempotency');
const requireUser = require('../src/middlewares/requireUser');
const bookingService = require('../src/services/booking.service');
const razorpayClient = require('../src/services/razorpay.client');
const Booking = require('../src/models/booking.model');
const seatClient = require('../src/clients/seat.client');
const eventClient = require('../src/clients/event.client');
const { createBookingSchema, payBookingSchema, verifyRazorpaySchema } = require('../src/validators/booking.validators');

const EVENT_ID = '507f1f77bcf86cd799439011';
const BOOKING_ID = '507f1f77bcf86cd799439022';

function makeReqRes({ key, body = { seats: ['A1'] }, userId = 'u1', method = 'POST' } = {}) {
  const headers = {};
  const req = {
    method,
    baseUrl: '/bookings',
    path: '/',
    user: { id: userId },
    body,
    get: (name) => (name.toLowerCase() === 'idempotency-key' ? key : undefined),
  };
  let resolved;
  const done = new Promise((r) => {
    resolved = r;
  });
  const res = {
    statusCode: 200,
    headers,
    set(k, v) {
      headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      resolved({ status: this.statusCode, headers, body: payload });
      return this;
    },
  };
  return { req, res, done };
}

describe('booking.validators', () => {
  it('normalizes eventId to lowercase and sorts/dedupes seats', () => {
    const parsed = createBookingSchema.parse({
      eventId: EVENT_ID.toUpperCase(),
      seats: ['b2', 'A1', 'b2'],
    });
    assert.equal(parsed.eventId, EVENT_ID);
    assert.deepEqual(parsed.seats, ['A1', 'B2']);
  });

  it('validates card with Luhn check and future expiry', () => {
    const badLuhn = payBookingSchema.safeParse({
      cardHolder: 'Ada',
      cardNumber: '4242 4242 4242 4241',
      expiry: '12/30',
      cvc: '123',
    });
    assert.equal(badLuhn.success, false);

    const good = payBookingSchema.safeParse({
      cardHolder: 'Ada Lovelace',
      cardNumber: '4242 4242 4242 4242',
      expiry: '12/30',
      cvc: '123',
    });
    assert.equal(good.success, true);
    assert.equal(good.data.cardNumber, '4242424242424242');
  });
});

describe('idempotency middleware', () => {
  beforeEach(() => redisStore.clear());

  it('persists response before resolving and replays identical retries without leaking card numbers', async () => {
    const key = 'idem-key-123456';
    const first = makeReqRes({ key, body: { cardNumber: '4242424242424242', cvc: '123' } });

    await new Promise((resolve, reject) => {
      idempotency(first.req, first.res, (err) => (err ? reject(err) : resolve()));
    });
    first.res.status(201).json({ ok: true });
    const out1 = await first.done;
    assert.equal(out1.status, 201);

    const storedRaw = [...redisStore.values()].find((v) => v.includes('"done"'));
    assert.ok(storedRaw);
    assert.equal(storedRaw.includes('4242424242424242'), false);

    const second = makeReqRes({ key, body: { cardNumber: '4242424242424242', cvc: '123' } });
    idempotency(second.req, second.res, (err) => {
      if (err) throw err;
    });
    const out2 = await second.done;
    assert.equal(out2.status, 201);
    assert.equal(out2.headers['idempotent-replayed'], 'true');

    // Reusing same key with a different body yields 422.
    const diff = makeReqRes({ key, body: { cardNumber: '4000000000000002', cvc: '123' } });
    const err = await new Promise((resolve) => {
      idempotency(diff.req, diff.res, resolve);
    });
    assert.equal(err.status, 422);
  });

  after(() => seatClient.close());
});

describe('booking.service', () => {
  beforeEach(() => {
    redisStore.clear();
    published.length = 0;
  });

  it('releases seats and publishes booking.failed when card is declined', async (t) => {
    const doc = {
      id: BOOKING_ID,
      userId: 'u1',
      eventId: EVENT_ID,
      event: { title: 'Concert', venue: 'Arena', city: 'Delhi', category: 'Concert', startsAt: new Date() },
      seats: ['A1'],
      unitPrice: 1000,
      amount: 1000,
      currency: 'INR',
      status: 'PENDING',
      holdExpiresAt: new Date(Date.now() + 60_000),
      async save() {},
      toJSON() {
        return {
          id: this.id,
          userId: this.userId,
          eventId: this.eventId,
          event: this.event,
          seats: this.seats,
          amount: this.amount,
          currency: this.currency,
          status: this.status,
          failureReason: this.failureReason,
          payment: this.payment,
        };
      },
    };

    t.mock.method(Booking, 'findOne', async () => doc);
    let released = false;
    t.mock.method(seatClient, 'releaseSeats', async () => {
      released = true;
      return { releasedCount: 1 };
    });

    await assert.rejects(
      () => bookingService.pay('u1', BOOKING_ID, { cardNumber: '4000000000000002' }),
      { status: 402 },
    );
    assert.equal(doc.status, 'FAILED');
    assert.equal(released, true);
    assert.equal(published[0].msg.type, 'booking.failed');
  });

  it('returns maxSeatsPerBooking in getAvailability and rejects glob/invalid eventId', async (t) => {
    await assert.rejects(() => bookingService.getAvailability('*'), { status: 400 });
    t.mock.method(seatClient, 'getSeatMap', async () => ({
      lockedSeats: ['A1'],
      bookedSeats: ['B1'],
      lockTtlSeconds: 300,
    }));
    const res = await bookingService.getAvailability(EVENT_ID.toUpperCase());
    assert.equal(res.eventId, EVENT_ID);
    assert.equal(res.maxSeatsPerBooking, 8);
  });

  it('rejects hold when event has already started', async (t) => {
    t.mock.method(eventClient, 'getEvent', async () => ({
      id: EVENT_ID,
      title: 'Old Show',
      startsAt: new Date(Date.now() - 10_000).toISOString(),
      layout: { rows: 5, seatsPerRow: 5 },
      price: 500,
    }));
    t.mock.method(Booking, 'find', () => ({ select: async () => [] }));

    await assert.rejects(
      () => bookingService.createHold('u1', { eventId: EVENT_ID, seats: ['A1'] }),
      { status: 400, message: 'This event has already started' },
    );
  });

  it('requires X-Internal-Secret in requireUser when configured', () => {
    const config = require('../src/config');
    const fakeReq = (headers) => ({ get: (h) => headers[h.toLowerCase()] });
    let err = null;
    requireUser(fakeReq({ 'x-user-id': 'u1' }), {}, (e) => {
      err = e;
    });
    if (config.internalGatewaySecret) {
      assert.equal(err.status, 401);
    } else {
      assert.equal(err, undefined);
    }
  });
});

describe('razorpay integration', () => {
  const config = require('../src/config');
  let origProvider;
  let origRazorpay;

  function makePendingDoc(overrides = {}) {
    return {
      id: BOOKING_ID,
      userId: 'u1',
      eventId: EVENT_ID,
      event: { title: 'Test Show', venue: 'Hall', city: 'Mumbai', category: 'Concert', startsAt: new Date() },
      seats: ['A1', 'A2'],
      unitPrice: 500,
      amount: 1000,
      currency: 'INR',
      status: 'PENDING',
      holdExpiresAt: new Date(Date.now() + 60_000),
      async save() {},
      toJSON() {
        return {
          id: this.id,
          userId: this.userId,
          eventId: this.eventId,
          event: this.event,
          seats: this.seats,
          amount: this.amount,
          currency: this.currency,
          status: this.status,
          failureReason: this.failureReason,
          payment: this.payment,
        };
      },
      ...overrides,
    };
  }

  beforeEach(() => {
    redisStore.clear();
    published.length = 0;
    origProvider = config.payment.provider;
    origRazorpay = { ...config.payment.razorpay };
    config.payment.provider = 'razorpay';
    config.payment.razorpay.keyId = 'rzp_test_123456';
    config.payment.razorpay.keySecret = 'secret_test_key_123';
    config.payment.razorpay.webhookSecret = 'whsec_test_123';
  });

  after(() => {
    config.payment.provider = origProvider;
    Object.assign(config.payment.razorpay, origRazorpay);
  });

  it('validates verifyRazorpaySchema strictly', () => {
    const validSig = 'a'.repeat(64);
    assert.ok(verifyRazorpaySchema.safeParse({
      razorpay_order_id: 'order_12345',
      razorpay_payment_id: 'pay_12345',
      razorpay_signature: validSig,
    }).success);
    assert.ok(!verifyRazorpaySchema.safeParse({
      razorpay_order_id: 'order_12345',
      razorpay_payment_id: 'pay_12345',
      razorpay_signature: 'not-hex',
    }).success);
  });

  it('verifies checkout and webhook HMAC signatures using timingSafeEqual', () => {
    const orderId = 'order_abc';
    const paymentId = 'pay_xyz';
    const sig = crypto.createHmac('sha256', 'secret_test_key_123').update(`${orderId}|${paymentId}`).digest('hex');
    assert.equal(razorpayClient.verifyCheckoutSignature({ orderId, paymentId, signature: sig }), true);
    assert.equal(razorpayClient.verifyCheckoutSignature({ orderId, paymentId, signature: '0'.repeat(64) }), false);

    const rawBody = Buffer.from(JSON.stringify({ event: 'order.paid' }), 'utf8');
    const whSig = crypto.createHmac('sha256', 'whsec_test_123').update(rawBody).digest('hex');
    assert.equal(razorpayClient.verifyWebhookSignature({ rawBody, signature: whSig }), true);
    assert.equal(razorpayClient.verifyWebhookSignature({ rawBody: Buffer.from('{}'), signature: whSig }), false);
  });

  it('creates an order in subunits and reuses an existing open order', async (t) => {
    const doc = makePendingDoc();
    t.mock.method(Booking, 'findOne', async () => doc);
    let createCalls = 0;
    t.mock.method(razorpayClient, 'createOrder', async ({ amountSubunits, currency }) => {
      createCalls += 1;
      assert.equal(amountSubunits, 100000);
      assert.equal(currency, 'INR');
      return { id: 'order_rzp_001', amount: amountSubunits, currency };
    });

    const first = await bookingService.createRazorpayOrder('u1', BOOKING_ID);
    assert.equal(first.orderId, 'order_rzp_001');
    assert.equal(first.keyId, 'rzp_test_123456');

    const second = await bookingService.createRazorpayOrder('u1', BOOKING_ID);
    assert.equal(second.orderId, 'order_rzp_001');
    assert.equal(createCalls, 1);
  });

  it('auto-refunds Razorpay payment when confirmSeats fails after hold expiry', async (t) => {
    const doc = makePendingDoc({
      payment: { provider: 'razorpay', status: 'CREATED', orderId: 'order_rzp_002' },
    });
    t.mock.method(Booking, 'findOne', async () => doc);
    t.mock.method(razorpayClient, 'fetchPayment', async () => ({
      id: 'pay_rzp_002',
      order_id: 'order_rzp_002',
      amount: 100000,
      status: 'captured',
    }));
    t.mock.method(seatClient, 'confirmSeats', async () => ({ success: false, failedSeats: ['A1'] }));
    let released = false;
    t.mock.method(seatClient, 'releaseSeats', async () => {
      released = true;
      return { releasedCount: 2 };
    });
    let refundedId = null;
    t.mock.method(razorpayClient, 'refundPayment', async (paymentId, opts) => {
      refundedId = paymentId;
      assert.equal(opts.amountSubunits, 100000);
      return { id: 'rfnd_001' };
    });

    const signature = crypto
      .createHmac('sha256', 'secret_test_key_123')
      .update('order_rzp_002|pay_rzp_002')
      .digest('hex');

    await assert.rejects(
      () =>
        bookingService.verifyRazorpayPayment('u1', BOOKING_ID, {
          razorpay_order_id: 'order_rzp_002',
          razorpay_payment_id: 'pay_rzp_002',
          razorpay_signature: signature,
        }),
      { status: 409 },
    );

    assert.equal(refundedId, 'pay_rzp_002');
    assert.equal(doc.status, 'FAILED');
    assert.equal(doc.payment.status, 'REFUNDED');
    assert.equal(doc.payment.refundId, 'rfnd_001');
    assert.equal(released, true);
    assert.equal(published[0].msg.type, 'booking.failed');
  });

  it('confirms booking idempotently from signed Razorpay webhook order.paid', async (t) => {
    const doc = makePendingDoc({
      payment: { provider: 'razorpay', status: 'CREATED', orderId: 'order_rzp_003' },
    });
    t.mock.method(Booking, 'findById', async () => doc);
    t.mock.method(seatClient, 'confirmSeats', async () => ({ success: true }));

    const body = Buffer.from(
      JSON.stringify({
        event: 'order.paid',
        payload: {
          order: { entity: { id: 'order_rzp_003', notes: { bookingId: BOOKING_ID } } },
          payment: { entity: { id: 'pay_rzp_003', order_id: 'order_rzp_003', notes: { bookingId: BOOKING_ID } } },
        },
      }),
      'utf8',
    );
    const sig = crypto.createHmac('sha256', 'whsec_test_123').update(body).digest('hex');

    const res1 = await bookingService.handleRazorpayWebhook({
      rawBody: body,
      signature: sig,
      eventId: 'evt_rzp_1',
    });
    assert.deepEqual(res1, { received: true, status: 'confirmed' });
    assert.equal(doc.status, 'CONFIRMED');
    assert.equal(doc.payment.reference, 'pay_rzp_003');

    const dup = await bookingService.handleRazorpayWebhook({
      rawBody: body,
      signature: sig,
      eventId: 'evt_rzp_1',
    });
    assert.deepEqual(dup, { received: true, duplicate: true });

    await assert.rejects(
      () => bookingService.handleRazorpayWebhook({ rawBody: body, signature: '0'.repeat(64), eventId: 'evt_rzp_2' }),
      { status: 401 },
    );
  });
});
