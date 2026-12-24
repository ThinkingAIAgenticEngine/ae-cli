import 'package:thinking_analytics/thinking_analytics.dart';

class AnalyticsManager {
  Future<void> init() async {
    await TDAnalytics.init('APP_ID', 'https://YOUR_SERVER_URL');
  }

  void onLogin(String userId) {
    TDAnalytics.login(userId);
  }

  void onViewItem(String itemId, double price) {
    // @tracking view_item
    TDAnalytics.track('view_item', properties: <String, dynamic>{'item_id': itemId, 'price': price});
  }

  void onSetGeneralProps(String channel) {
    TDAnalytics.setSuperProperties(<String, dynamic>{'channel': channel});
  }

  void onSetPlan(String plan) {
    TDAnalytics.userSet(<String, dynamic>{'plan': plan});
  }
}
