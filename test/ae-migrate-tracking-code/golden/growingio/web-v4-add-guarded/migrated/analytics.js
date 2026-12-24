import gdp from 'gio-webjs-sdk';
import ta from "thinkingdata-browser";

function getGio() {
  return window.gio || null;
}

// Initialize AE (client SDK) — dual-write (add mode)
try {
  ta.init({
    appId: "APP_ID",
    serverUrl: "https://YOUR_SERVER_URL/sync_js",
    autoTrack: {
      pageShow: true,
      pageHide: true
    }
  });
} catch (e) {
  // AE unavailable — its writes below no-op; GrowingIO still runs
}

export function trackSetUserId(userId) {
  try {
    const gio = getGio();
    if (gio) {
      gio('setUserId', userId);
    }
  } catch (e) {
    // GrowingIO unavailable — swallow; AE write still runs
  }
  try {
    ta.login(userId);
  } catch (e) {
    // AE unavailable — swallow
  }
}

export function trackSignUp(user) {
  try {
    const gio = getGio();
    if (gio) {
      gio('track', 'signUp', { method: user.method });
    }
  } catch (e) {
    // GrowingIO unavailable — swallow; AE write still runs
  }
  try {
    // @tracking sign_up
    ta.track("sign_up", { method: user.method });
  } catch (e) {
    // AE unavailable — swallow
  }
}

export function trackSetGeneralProps(channel) {
  try {
    const gio = getGio();
    if (gio) {
      gio('setGeneralProps', { channel });
    }
  } catch (e) {
    // GrowingIO unavailable — swallow; AE write still runs
  }
  try {
    ta.setSuperProperties({ channel });
  } catch (e) {
    // AE unavailable — swallow
  }
}

export function trackSetPlan(plan) {
  try {
    const gio = getGio();
    if (gio) {
      gio('setUserAttributes', { plan });
    }
  } catch (e) {
    // GrowingIO unavailable — swallow; AE write still runs
  }
  try {
    ta.userSet({ plan });
  } catch (e) {
    // AE unavailable — swallow
  }
}
