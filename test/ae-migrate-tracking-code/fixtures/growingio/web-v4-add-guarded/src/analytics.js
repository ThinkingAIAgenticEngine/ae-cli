import gdp from 'gio-webjs-sdk';

function getGio() {
  return window.gio || null;
}

export function trackSetUserId(userId) {
  const gio = getGio();
  if (!gio) return;
  gio('setUserId', userId);
}

export function trackSignUp(user) {
  const gio = getGio();
  if (!gio) return;
  gio('track', 'signUp', { method: user.method });
}

export function trackSetGeneralProps(channel) {
  const gio = getGio();
  if (!gio) return;
  gio('setGeneralProps', { channel });
}

export function trackSetPlan(plan) {
  const gio = getGio();
  if (!gio) return;
  gio('setUserAttributes', { plan });
}
