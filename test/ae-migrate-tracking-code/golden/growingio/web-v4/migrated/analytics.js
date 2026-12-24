import ta from "thinkingdata-browser";

// Initialize AE (client SDK)
ta.init({
  appId: "APP_ID",
  serverUrl: "https://YOUR_SERVER_URL/sync_js",
  autoTrack: {
    pageShow: true,
    pageHide: true
  }
});

// General props → AE common event properties (static)
ta.setSuperProperties({ channel: "web", app_version: "1.2.3" });

// Logged-in user identity
ta.login(user.id);

// User attributes → AE user property APIs
ta.userSet({ plan: "pro" });

// @tracking sign_up
ta.track("sign_up", { method: "phone" });

// @tracking purchase
ta.track("purchase", { order_id: "ord-1", amount: 99.0, currency: "USD" });

// Logout
ta.logout();
