import { request } from './client';

export const bookingsApi = {
  availability: (eventId) => request(`/availability/${eventId}`, { auth: false }),
  list: () => request('/bookings'),
  get: (id) => request(`/bookings/${id}`),
  hold: (body, idempotencyKey) => request('/bookings', { method: 'POST', body, idempotencyKey }),
  paymentConfig: () => request('/bookings/payment-config'),
  pay: (id, body, idempotencyKey) => request(`/bookings/${id}/pay`, { method: 'POST', body, idempotencyKey }),
  createRazorpayOrder: (id, idempotencyKey) =>
    request(`/bookings/${id}/razorpay/order`, { method: 'POST', idempotencyKey }),
  verifyRazorpayPayment: (id, body, idempotencyKey) =>
    request(`/bookings/${id}/razorpay/verify`, { method: 'POST', body, idempotencyKey }),
  cancel: (id, idempotencyKey) => request(`/bookings/${id}/cancel`, { method: 'POST', idempotencyKey }),
};
