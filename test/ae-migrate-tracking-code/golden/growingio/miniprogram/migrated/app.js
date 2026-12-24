var TDAnalytics = require("./tdanalytics.wx.min.js");

TDAnalytics.init({
  appId: "APP_ID",
  serverUrl: "https://YOUR_SERVER_URL"
});

TDAnalytics.login(user.id);

TDAnalytics.setSuperProperties({ channel: "wechat" });

TDAnalytics.userSet({
  properties: { plan: "pro" }
});

// @tracking add_to_cart
TDAnalytics.track({
  eventName: "add_to_cart",
  properties: { product_id: "p-1", quantity: 2 }
});
