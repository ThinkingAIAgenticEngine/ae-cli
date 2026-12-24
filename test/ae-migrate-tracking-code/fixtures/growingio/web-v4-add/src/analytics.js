import gdp from 'gio-webjs-sdk';

gdp('init', 'YOUR_ACCOUNT_ID', 'YOUR_DATASOURCE_ID');

export function trackPurchase(order) {
  try {
    gdp('track', 'purchase', { order_id: order.id, amount: order.amount });
  } catch (err) {
    console.error('GrowingIO track failed', err);
  }
}
