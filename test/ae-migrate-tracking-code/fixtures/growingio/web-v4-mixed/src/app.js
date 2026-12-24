import gdp from 'gio-webjs-sdk';

gdp('init', 'YOUR_ACCOUNT_ID', 'YOUR_DATASOURCE_ID');

// Logged-in user identity
gdp('setUserId', user.id);

// Event: sign up (cut over to AE)
gdp('track', 'signUp', { method: 'phone' });
