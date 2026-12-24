// GrowingIO mini-program SDK v4 (WeChat, global gdp)
gdp('init', 'YOUR_ACCOUNT_ID', 'YOUR_DATASOURCE_ID');

gdp('setUserId', user.id);

gdp('setGeneralProps', { channel: 'wechat' });

gdp('setUserAttributes', { plan: 'pro' });

gdp('track', 'addToCart', { product_id: 'p-1', quantity: 2 });
