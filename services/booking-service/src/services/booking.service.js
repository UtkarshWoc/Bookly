const crypto = require('crypto');
const { isValidObjectId } = require('mongoose');
const config = require('../config');
const redis = require('../config/redis');
const Booking = require('../models/booking.model');
const seatClient = require('../clients/seat.client');
const eventClient = require('../clients/event.client');
const paymentService = require('./payment.service');
const razorpayClient = require('./razorpay.client');
const publisher = require('./eventPublisher.service');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');

const SEAT_PATTERN = /^([A-Z])([1-9][0-9]?)$/;

function assertSeatsExist(seats, layout) {
  const invalid = seats.filter((seat) => {
    const match = SEAT_PATTERN.exec(seat);
    if (!match) return true;
    const row = match[1].charCodeAt(0) - 65;
    const number = Number(match[2]);
    return row >= layout.rows || number > layout.seatsPerRow;
  });
  if (invalid.length) throw ApiError.badRequest(`Seats do not exist for this event: ${invalid.join(', ')}`);
}

// Best-effort compensation: a failed release is harmless because the lock TTL expires anyway.
async function releaseQuietly(booking) {
  try {
    await seatClient.releaseSeats({ eventId: booking.eventId, seatNos: booking.seats, userId: booking.userId });
  } catch (err) {
    logger.warn(`Release for booking ${booking.id} failed, lock will expire on its own: ${err.message}`);
  }
}

async function expireIfStale(booking) {
  const captured = booking.payment?.status === 'CAPTURED';
  if (booking.status === 'PENDING' && !captured && booking.holdExpiresAt <= new Date()) {
    booking.status = 'EXPIRED';
    booking.failureReason = 'Seat hold expired before payment';
    await booking.save();
  }
  return booking;
}

async function findOwned(userId, bookingId) {
  if (!isValidObjectId(bookingId)) throw ApiError.notFound('Booking not found');
  const booking = await Booking.findOne({ _id: bookingId, userId });
  if (!booking) throw ApiError.notFound('Booking not found');
  return expireIfStale(booking);
}

// Stops one account from locking up a venue by stacking holds.
async function assertWithinHoldLimits(userId, eventId, seats) {
  const active = await Booking.find({
    userId, status: 'PENDING', holdExpiresAt: { $gt: new Date() },
  }).select('eventId seats');

  if (active.length >= config.maxActiveHolds) {
    throw ApiError.tooManyRequests(
      `You already have ${active.length} unpaid holds. Pay for or release one before holding more seats.`,
    );
  }
  const heldForEvent = active.filter((b) => b.eventId === eventId).reduce((n, b) => n + b.seats.length, 0);
  if (heldForEvent + seats.length > config.maxSeatsPerBooking) {
    throw ApiError.tooManyRequests(
      `You can hold at most ${config.maxSeatsPerBooking} seats per event at a time (you are holding ${heldForEvent}).`,
    );
  }
}

// One hold request per user at a time, so parallel requests cannot all slip past the limits.
async function withUserMutex(userId, fn) {
  const key = `hold-mutex:${userId}`;
  const token = crypto.randomUUID();
  if (!(await redis.set(key, token, 'EX', 15, 'NX'))) {
    throw ApiError.conflict('Another seat hold for your account is in progress, please retry in a moment');
  }
  try {
    return await fn();
  } finally {
    await redis.releaseIfOwner(key, token).catch(() => {});
  }
}

// Step 1: validate against the catalog and hold the seats (gRPC LockSeats).
function createHold(userId, body) {
  return withUserMutex(userId, () => holdSeats(userId, body));
}

async function holdSeats(userId, { eventId: requestedId, seats }) {
  const event = await eventClient.getEvent(requestedId);
  if (!event) throw ApiError.notFound('Event not found');
  // Always key locks by the catalog's canonical id, never by the raw request value.
  const eventId = event.id;
  await assertWithinHoldLimits(userId, eventId, seats);
  if (new Date(event.startsAt) <= new Date()) throw ApiError.badRequest('This event has already started');
  assertSeatsExist(seats, event.layout);

  const lock = await seatClient.lockSeats({ eventId, seatNos: seats, userId });
  if (!lock.success) {
    throw ApiError.conflict('Some seats were just taken by someone else', { failedSeats: lock.failedSeats });
  }

  try {
    const booking = await Booking.create({
      userId,
      eventId,
      event: {
        title: event.title,
        venue: event.venue,
        city: event.city,
        category: event.category,
        startsAt: event.startsAt,
      },
      seats,
      unitPrice: event.price,
      amount: event.price * seats.length,
      currency: event.currency,
      status: 'PENDING',
      holdExpiresAt: new Date(Date.now() + lock.ttlSeconds * 1000),
    });
    return booking.toJSON();
  } catch (err) {
    await releaseQuietly({ id: 'unsaved', eventId, seats, userId });
    throw err;
  }
}

async function withPaymentMutex(bookingId, fn) {
  const key = `pay-mutex:${bookingId}`;
  const token = crypto.randomUUID();
  if (!(await redis.set(key, token, 'EX', 30, 'NX'))) {
    throw ApiError.conflict('Payment for this booking is already in progress, please wait a moment');
  }
  try {
    return await fn();
  } finally {
    await redis.releaseIfOwner(key, token).catch(() => {});
  }
}

async function refundAndFailBooking(booking, reason, failedSeats) {
  let refunded = false;
  if (booking.payment?.provider === 'razorpay' && booking.payment?.reference) {
    try {
      const refund = await razorpayClient.refundPayment(booking.payment.reference, {
        amountSubunits: razorpayClient.toSubunits(booking.amount),
        notes: { bookingId: booking.id, reason },
        idempotencyKey: `refund-${booking.id}`,
      });
      booking.payment.refundId = refund?.id;
      booking.payment.status = 'REFUNDED';
      refunded = true;
    } catch (err) {
      logger.error(`Auto-refund failed for booking ${booking.id} (${booking.payment.reference}): ${err.message}`);
      booking.failureReason = `${reason} (automatic refund needs manual follow-up)`;
    }
  } else {
    if (booking.payment) booking.payment.status = 'REFUNDED';
    refunded = true;
  }

  booking.status = 'FAILED';
  if (!booking.failureReason || refunded) {
    booking.failureReason = refunded ? `${reason} — payment refunded` : booking.failureReason;
  }
  await booking.save();
  await releaseQuietly(booking);
  await publisher.publish('booking.failed', booking.toJSON());
  throw ApiError.conflict(booking.failureReason, { booking: booking.toJSON(), failedSeats });
}

async function confirmAndPublish(booking) {
  const confirm = await seatClient.confirmSeats({
    eventId: booking.eventId,
    seatNos: booking.seats,
    userId: booking.userId,
    bookingId: booking.id,
  });

  if (!confirm.success) {
    return refundAndFailBooking(booking, 'Seat hold expired before payment completed', confirm.failedSeats);
  }

  booking.status = 'CONFIRMED';
  booking.confirmedAt = new Date();
  await booking.save();
  await publisher.publish('booking.confirmed', booking.toJSON());
  return booking.toJSON();
}

function getPaymentConfig() {
  const provider = config.payment.provider;
  return {
    provider,
    keyId: provider === 'razorpay' ? config.payment.razorpay.keyId : null,
  };
}

// Step 2 (mock): charge, then confirm (gRPC ConfirmSeats). Any failure releases the seats.
async function pay(userId, bookingId, { cardNumber }) {
  if (config.payment.provider === 'razorpay') {
    throw ApiError.badRequest('Card form payments are disabled when Razorpay is active');
  }
  return withPaymentMutex(bookingId, async () => {
    const booking = await findOwned(userId, bookingId);
    if (booking.status === 'CONFIRMED') return booking.toJSON();
    if (booking.status !== 'PENDING') {
      throw ApiError.conflict(`Booking is ${booking.status.toLowerCase()} and can no longer be paid`, {
        booking: booking.toJSON(),
      });
    }

    // A retry after a crash between capture and confirm must not charge twice.
    if (booking.payment?.status !== 'CAPTURED') {
      const payment = await paymentService.charge({ amount: booking.amount, currency: booking.currency, cardNumber });

      if (!payment.approved) {
        booking.status = 'FAILED';
        booking.failureReason = payment.reason;
        booking.payment = {
          provider: 'mock',
          status: 'DECLINED',
          reference: payment.reference,
          cardLast4: payment.cardLast4,
          failureReason: payment.reason,
          processedAt: new Date(),
        };
        await booking.save();
        await releaseQuietly(booking);
        await publisher.publish('booking.failed', booking.toJSON());
        throw new ApiError(402, 'Payment declined — your seats have been released', { booking: booking.toJSON() });
      }

      booking.payment = {
        provider: 'mock',
        status: 'CAPTURED',
        reference: payment.reference,
        cardLast4: payment.cardLast4,
        processedAt: new Date(),
      };
      await booking.save();
    }

    return confirmAndPublish(booking);
  });
}

// Step 2a (Razorpay): create or reuse an order for an active seat hold.
async function createRazorpayOrder(userId, bookingId) {
  if (config.payment.provider !== 'razorpay') {
    throw ApiError.badRequest('Razorpay is not enabled on this server');
  }
  return withPaymentMutex(bookingId, async () => {
    const booking = await findOwned(userId, bookingId);
    if (booking.status !== 'PENDING') {
      throw ApiError.conflict(`Booking is ${booking.status.toLowerCase()} and can no longer be paid`, {
        booking: booking.toJSON(),
      });
    }

    const amountSubunits = razorpayClient.toSubunits(booking.amount);
    if (booking.payment?.provider === 'razorpay' && booking.payment?.orderId && booking.payment?.status !== 'DECLINED') {
      return {
        orderId: booking.payment.orderId,
        amount: amountSubunits,
        currency: booking.currency,
        keyId: config.payment.razorpay.keyId,
        bookingId: booking.id,
      };
    }

    const order = await razorpayClient.createOrder({
      amountSubunits,
      currency: booking.currency,
      receipt: booking.id,
      notes: {
        bookingId: booking.id,
        eventId: booking.eventId,
        userId: booking.userId,
      },
    });

    booking.payment = {
      ...(booking.payment?.toObject ? booking.payment.toObject() : booking.payment),
      provider: 'razorpay',
      status: 'CREATED',
      orderId: order.id,
    };
    await booking.save();

    return {
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: config.payment.razorpay.keyId,
      bookingId: booking.id,
    };
  });
}

async function verifyAndCaptureRazorpayPayment(booking, { orderId, paymentId }) {
  const payment = await razorpayClient.fetchPayment(paymentId);
  if (payment.order_id && payment.order_id !== orderId) {
    throw ApiError.badRequest('Razorpay payment does not match this order');
  }
  const expectedAmount = razorpayClient.toSubunits(booking.amount);
  if (Number(payment.amount) !== expectedAmount) {
    throw ApiError.badRequest('Razorpay payment amount mismatch');
  }

  let captured = payment;
  if (payment.status === 'authorized') {
    captured = await razorpayClient.capturePayment(paymentId, {
      amountSubunits: expectedAmount,
      currency: booking.currency,
    });
  }
  if (captured.status !== 'captured') {
    throw new ApiError(402, `Payment was not captured (status: ${captured.status})`);
  }

  booking.payment = {
    provider: 'razorpay',
    status: 'CAPTURED',
    orderId,
    reference: paymentId,
    cardLast4: captured.card?.last4 || undefined,
    processedAt: new Date(),
  };
  await booking.save();
  return captured;
}

// Step 2b (Razorpay): verify HMAC signature from Checkout modal, capture if needed, and confirm seats.
async function verifyRazorpayPayment(userId, bookingId, { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature }) {
  if (config.payment.provider !== 'razorpay') {
    throw ApiError.badRequest('Razorpay is not enabled on this server');
  }
  if (!razorpayClient.verifyCheckoutSignature({ orderId, paymentId, signature })) {
    throw ApiError.badRequest('Invalid Razorpay payment signature');
  }

  return withPaymentMutex(bookingId, async () => {
    const booking = await findOwned(userId, bookingId);
    if (booking.status === 'CONFIRMED' && booking.payment?.reference === paymentId) {
      return booking.toJSON();
    }
    if (booking.payment?.orderId && booking.payment.orderId !== orderId) {
      throw ApiError.badRequest('Razorpay order ID does not match this booking');
    }

    if (booking.status !== 'PENDING') {
      if (booking.status === 'EXPIRED' && booking.payment?.status !== 'CAPTURED') {
        await verifyAndCaptureRazorpayPayment(booking, { orderId, paymentId });
        return refundAndFailBooking(booking, 'Seat hold expired before payment completed', booking.seats);
      }
      throw ApiError.conflict(`Booking is ${booking.status.toLowerCase()} and can no longer be paid`, {
        booking: booking.toJSON(),
      });
    }

    if (booking.payment?.status !== 'CAPTURED') {
      await verifyAndCaptureRazorpayPayment(booking, { orderId, paymentId });
    }

    return confirmAndPublish(booking);
  });
}

async function handleRazorpayWebhook({ rawBody, signature, eventId }) {
  if (!config.payment.razorpay.webhookSecret) {
    throw new ApiError(503, 'Razorpay webhook secret is not configured');
  }
  if (!razorpayClient.verifyWebhookSignature({ rawBody, signature })) {
    throw ApiError.unauthorized('Invalid Razorpay webhook signature');
  }

  if (eventId) {
    const dedupKey = `webhook:rzp:${eventId}`;
    const first = await redis.set(dedupKey, '1', 'EX', config.idempotencyTtlSeconds, 'NX');
    if (!first) return { received: true, duplicate: true };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody));
  } catch {
    throw ApiError.badRequest('Webhook body is not valid JSON');
  }

  const eventName = payload?.event;
  const paymentEntity = payload?.payload?.payment?.entity;
  const orderEntity = payload?.payload?.order?.entity;
  const orderId = orderEntity?.id || paymentEntity?.order_id;
  const notedBookingId = paymentEntity?.notes?.bookingId || orderEntity?.notes?.bookingId;

  let booking = null;
  if (notedBookingId && isValidObjectId(notedBookingId)) {
    booking = await Booking.findById(notedBookingId);
  } else if (orderId) {
    booking = await Booking.findOne({ 'payment.orderId': orderId });
  }
  if (!booking) return { received: true, ignored: true };

  if (eventName === 'payment.captured' || eventName === 'order.paid') {
    return withPaymentMutex(booking.id, async () => {
      const fresh = await Booking.findById(booking.id);
      if (!fresh) return { received: true, ignored: true };
      if (fresh.status === 'CONFIRMED') return { received: true, status: 'confirmed' };

      if (fresh.status !== 'PENDING' && fresh.status !== 'EXPIRED') {
        return { received: true, status: fresh.status.toLowerCase() };
      }

      if (fresh.payment?.status !== 'CAPTURED') {
        fresh.payment = {
          provider: 'razorpay',
          status: 'CAPTURED',
          orderId: orderId || fresh.payment?.orderId,
          reference: paymentEntity?.id || fresh.payment?.reference,
          cardLast4: paymentEntity?.card?.last4 || undefined,
          processedAt: new Date(),
        };
        await fresh.save();
      }

      if (fresh.status === 'EXPIRED' || fresh.holdExpiresAt <= new Date()) {
        try {
          await refundAndFailBooking(fresh, 'Seat hold expired before payment completed', fresh.seats);
        } catch {
          return { received: true, status: 'refunded' };
        }
      }

      try {
        await confirmAndPublish(fresh);
        return { received: true, status: 'confirmed' };
      } catch (err) {
        if (err.status === 409) return { received: true, status: 'refunded' };
        throw err;
      }
    });
  }

  if (eventName === 'payment.failed') {
    return withPaymentMutex(booking.id, async () => {
      const fresh = await Booking.findById(booking.id);
      if (!fresh || fresh.status !== 'PENDING' || fresh.payment?.status === 'CAPTURED') {
        return { received: true, ignored: true };
      }
      const reason = paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed';
      fresh.status = 'FAILED';
      fresh.failureReason = reason;
      fresh.payment = {
        provider: 'razorpay',
        status: 'DECLINED',
        orderId: orderId || fresh.payment?.orderId,
        reference: paymentEntity?.id,
        failureReason: reason,
        processedAt: new Date(),
      };
      await fresh.save();
      await releaseQuietly(fresh);
      await publisher.publish('booking.failed', fresh.toJSON());
      return { received: true, status: 'failed' };
    });
  }

  return { received: true, event: eventName };
}

async function cancel(userId, bookingId) {
  const booking = await findOwned(userId, bookingId);
  if (booking.status !== 'PENDING') {
    throw ApiError.conflict(`Only pending bookings can be cancelled (this one is ${booking.status.toLowerCase()})`);
  }
  booking.status = 'CANCELLED';
  booking.failureReason = 'Cancelled by user';
  await booking.save();
  await releaseQuietly(booking);
  await publisher.publish('booking.cancelled', booking.toJSON());
  return booking.toJSON();
}

async function getById(userId, bookingId) {
  return (await findOwned(userId, bookingId)).toJSON();
}

async function listForUser(userId) {
  await Booking.updateMany(
    { userId, status: 'PENDING', holdExpiresAt: { $lte: new Date() }, 'payment.status': { $ne: 'CAPTURED' } },
    { $set: { status: 'EXPIRED', failureReason: 'Seat hold expired before payment' } },
  );
  const bookings = await Booking.find({ userId }).sort({ createdAt: -1 }).limit(100);
  return bookings.map((b) => b.toJSON());
}

async function getAvailability(eventId) {
  if (!isValidObjectId(eventId)) throw ApiError.badRequest('eventId must be a valid id');
  eventId = String(eventId).toLowerCase();
  const map = await seatClient.getSeatMap({ eventId });
  return {
    eventId,
    lockedSeats: map.lockedSeats,
    bookedSeats: map.bookedSeats,
    lockTtlSeconds: map.lockTtlSeconds,
    maxSeatsPerBooking: config.maxSeatsPerBooking,
  };
}

async function expireStaleHolds() {
  const { modifiedCount } = await Booking.updateMany(
    { status: 'PENDING', holdExpiresAt: { $lte: new Date() }, 'payment.status': { $ne: 'CAPTURED' } },
    { $set: { status: 'EXPIRED', failureReason: 'Seat hold expired before payment' } },
  );
  if (modifiedCount > 0) logger.info(`Expired ${modifiedCount} stale booking hold(s)`);
  return modifiedCount;
}

function startExpirySweeper(intervalMs = 60_000) {
  const timer = setInterval(() => {
    expireStaleHolds().catch((err) => logger.warn(`Hold expiry sweep failed: ${err.message}`));
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

module.exports = {
  createHold,
  pay,
  getPaymentConfig,
  createRazorpayOrder,
  verifyRazorpayPayment,
  handleRazorpayWebhook,
  cancel,
  getById,
  listForUser,
  getAvailability,
  expireStaleHolds,
  startExpirySweeper,
};
