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

ta.login(user.id);

ta.userSet({ plan: "pro" });

// Visitor variable → AE user property (confirm scope change)
ta.userSet({ channel: "ads" });

// @tracking register_success
ta.track("register_success", { method: "phone" });

ta.logout();
