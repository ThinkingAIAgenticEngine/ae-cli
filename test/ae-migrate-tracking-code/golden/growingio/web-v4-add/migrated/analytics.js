import gdp from 'gio-webjs-sdk';
import ta from "thinkingdata-browser";

try {
  ta.init({
    appId: "APP_ID",
    serverUrl: "https://YOUR_SERVER_URL/sync_js",
    autoTrack: {
      pageShow: true,
      pageHide: true
    }
  });
} catch (err) {
  // AE unavailable — its writes below no-op; GrowingIO still runs
}

gdp('init', 'YOUR_ACCOUNT_ID', 'YOUR_DATASOURCE_ID');

export function trackPurchase(order) {
  try {
    gdp('track', 'purchase', { order_id: order.id, amount: order.amount });
  } catch (err) {
    console.error('GrowingIO track failed', err);
  }
  try {
    // @tracking purchase
    ta.track('purchase', { order_id: order.id, amount: order.amount });
  } catch (err) {
    console.error('AE track failed', err);
  }
}
