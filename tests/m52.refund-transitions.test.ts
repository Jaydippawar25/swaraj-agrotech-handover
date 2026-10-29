import { describe, it, expect } from 'vitest';
import { validateCancellation, validateRefund } from '../lib/order-transitions';

/**
 * M5.2 B6 — `validateRefund` (plan §4.2, SI-12): a paid order may be refunded
 * only before delivery. `validateCancellation` is unchanged, and
 * tests/m31.transitions.test.ts still pins its message.
 */

describe('validateRefund', () => {
  it.each([
    ['paid', 'pending'],
    ['paid', 'shipped'],
    ['paid', undefined],
  ])('%s / %s → allowed', (status, delivery) => {
    expect(validateRefund(status, delivery)).toEqual({ valid: true });
  });

  it('a delivered order cannot be refunded', () => {
    expect(validateRefund('paid', 'delivered')).toEqual({
      valid: false,
      error: 'A delivered order cannot be refunded.',
    });
  });

  it('an order already refunded says so', () => {
    expect(validateRefund('refunded', 'pending')).toEqual({ valid: false, error: 'Order is already refunded.' });
  });

  it.each(['pending', 'cancelled', 'failed'])('a %s order is not paid, so cannot be refunded', (status) => {
    expect(validateRefund(status, 'pending')).toEqual({ valid: false, error: 'Only paid orders can be refunded.' });
  });

  it('an unknown delivery status is refused', () => {
    expect(validateRefund('paid', 'lost').valid).toBe(false);
  });
});

describe('validateCancellation is unchanged by M5.2', () => {
  it('still refuses a paid order with the same message', () => {
    expect(validateCancellation('paid', 'pending')).toEqual({
      valid: false,
      error: 'Paid orders cannot be cancelled until automated refund processing is implemented.',
    });
  });
});
