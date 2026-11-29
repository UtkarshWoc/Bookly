const crypto = require('crypto');
const config = require('../config');
const ApiError = require('../utils/ApiError');

function toSubunits(amount) {
  return Math.round(Number(amount) * 100);
}

function timingSafeEqualHex(aHex, bHex) {
  if (typeof aHex !== 'string' || typeof bHex !== 'string') return false;
  if (!/^[a-f0-9]+$/i.test(aHex) || !/^[a-f0-9]+$/i.test(bHex) || aHex.length !== bHex.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(aHex.toLowerCase(), 'hex'), Buffer.from(bHex.toLowerCase(), 'hex'));
}

function verifyCheckoutSignature({ orderId, paymentId, signature, secret = config.payment.razorpay.keySecret }) {
  if (!secret || !orderId || !paymentId || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  return timingSafeEqualHex(expected, signature);
}

function verifyWebhookSignature({ rawBody, signature, webhookSecret = config.payment.razorpay.webhookSecret }) {
  if (!webhookSecret || !rawBody || !signature) return false;
  const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  return timingSafeEqualHex(expected, signature);
}

async function requestJson(path, { method = 'GET', body, headers = {} } = {}) {
  const { keyId, keySecret, apiBaseUrl, timeoutMs } = config.payment.razorpay;
  if (!keyId || !keySecret) {
    throw new ApiError(503, 'Razorpay credentials are not configured');
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64');
  let res;
  try {
    res = await fetch(`${apiBaseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new ApiError(502, `Razorpay request failed: ${err.message}`);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const desc = data?.error?.description || data?.message || `Razorpay error (${res.status})`;
    const status = res.status >= 500 ? 502 : 400;
    throw new ApiError(status, desc, { gatewayStatus: res.status, code: data?.error?.code });
  }
  return data;
}

function createOrder({ amountSubunits, currency = 'INR', receipt, notes = {} }) {
  return requestJson('/orders', {
    method: 'POST',
    body: {
      amount: amountSubunits,
      currency: String(currency || 'INR').toUpperCase(),
      receipt,
      notes,
    },
  });
}

function fetchPayment(paymentId) {
  return requestJson(`/payments/${encodeURIComponent(paymentId)}`);
}

function capturePayment(paymentId, { amountSubunits, currency = 'INR' }) {
  return requestJson(`/payments/${encodeURIComponent(paymentId)}/capture`, {
    method: 'POST',
    body: {
      amount: amountSubunits,
      currency: String(currency || 'INR').toUpperCase(),
    },
  });
}

function refundPayment(paymentId, { amountSubunits, notes = {}, idempotencyKey } = {}) {
  const body = { speed: 'normal', notes };
  if (amountSubunits !== undefined) body.amount = amountSubunits;
  return requestJson(`/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: 'POST',
    headers: idempotencyKey ? { 'X-Refund-Idempotency': idempotencyKey } : {},
    body,
  });
}

module.exports = {
  toSubunits,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  createOrder,
  fetchPayment,
  capturePayment,
  refundPayment,
};
