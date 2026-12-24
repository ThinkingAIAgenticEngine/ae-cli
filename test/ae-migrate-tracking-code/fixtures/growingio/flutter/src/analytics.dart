import 'package:growingio_flutter_plugin/growingio_flutter_plugin.dart';

class AnalyticsManager {
  void onLogin(String userId) {
    GrowingAutotracker.getContext().setLoginUserId(userId: userId);
  }

  void onViewItem(String itemId, double price) {
    GrowingAutotracker.getContext().trackCustomEvent(eventName: 'viewItem', attributes: {'item_id': itemId, 'price': price});
  }

  void onSetGeneralProps(String channel) {
    GrowingAutotracker.getContext().setGeneralProps(props: {'channel': channel});
  }

  void onSetPlan(String plan) {
    GrowingAutotracker.getContext().setLoginUserAttributes(attributes: {'plan': plan});
  }
}
