import gdp from 'gio-webjs-sdk';
import ta from "thinkingdata-browser";

// Event: purchase — kept in dual-write for a staged roll-out
export function trackPurchase(order) {
  try {
    gdp('track', 'purchase', { order_id: order.id, amount: order.amount });
  } catch (err) {
    console.error('GrowingIO track failed', err);
  }
  try {
    // @tracking purchase
    ta.track("purchase", { order_id: order.id, amount: order.amount });
  } catch (err) {
    console.error('AE track failed', err);
  }
}
