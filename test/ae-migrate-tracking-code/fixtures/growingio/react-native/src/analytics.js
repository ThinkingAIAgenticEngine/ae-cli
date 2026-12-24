import GrowingTracker from 'react-native-growing-tracker';

export function onLogin(user) {
  GrowingTracker.setLoginUserId(user.id);
}

export function onViewItem(item) {
  GrowingTracker.trackCustomEvent('viewItem', { item_id: item.id, price: item.price });
}

export function onSetPlan(plan) {
  GrowingTracker.setLoginUserAttributes({ plan });
}

export function onLogout() {
  GrowingTracker.cleanLoginUserId();
}
