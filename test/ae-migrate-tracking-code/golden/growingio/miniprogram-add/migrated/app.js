var TDAnalytics = require("./tdanalytics.wx.min.js");
var gdp = require("gio-miniprogram-sdk");

try {
  TDAnalytics.init({
    appId: "APP_ID",
    serverUrl: "https://YOUR_SERVER_URL"
  });
} catch (e) {
  // AE unavailable — its writes below no-op; GrowingIO still runs
}

gdp('init', 'YOUR_ACCOUNT_ID', 'YOUR_DATASOURCE_ID');

try {
  gdp('setUserId', user.id);
} catch (e) {
  // GrowingIO unavailable — swallow; AE write still runs
}
try {
  TDAnalytics.login(user.id);
} catch (e) {
  // AE unavailable — swallow
}

try {
  gdp('track', 'addToCart', { product_id: 'p-1', quantity: 2 });
} catch (e) {
  // GrowingIO unavailable — swallow; AE write still runs
}
try {
  // @tracking add_to_cart
  TDAnalytics.track({
    eventName: "add_to_cart",
    properties: { product_id: "p-1", quantity: 2 }
  });
} catch (e) {
  // AE unavailable — swallow
}
