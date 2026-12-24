import gdp from 'gio-webjs-sdk';

// Initialize GrowingIO WebJS SDK (v4)
gdp('init', 'YOUR_ACCOUNT_ID', 'YOUR_DATASOURCE_ID');

// General props (common event properties)
gdp('setGeneralProps', { channel: 'web', app_version: '1.2.3' });

// Logged-in user identity
gdp('setUserId', user.id);

// User attributes
gdp('setUserAttributes', { plan: 'pro' });

// Event: sign up
gdp('track', 'signUp', { method: 'phone' });

// Event: purchase
gdp('track', 'purchase', { order_id: 'ord-1', amount: 99.0, currency: 'USD' });

// Logout
gdp('clearUserId');
