import gdp from 'gio-webjs-sdk';

// Event: purchase — kept in dual-write for a staged roll-out
export function trackPurchase(order) {
  try {
    gdp('track', 'purchase', { order_id: order.id, amount: order.amount });
  } catch (err) {
    console.error('GrowingIO track failed', err);
  }
}
