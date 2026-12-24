import TDAnalytics from "react-native-thinking-data";

// Initialize AE (React Native SDK)
TDAnalytics.init({ appId: "APP_ID", serverUrl: "https://YOUR_SERVER_URL" });

TDAnalytics.login(user.id);

// @tracking view_item
TDAnalytics.track({ eventName: "view_item", properties: { item_id: item.id, price: item.price } });

TDAnalytics.userSet({ plan });

TDAnalytics.logout();
