// GrowingIO 2.x legacy Web JS SDK (CDN snippet, global gio)
gio('init', 'YOUR_PROJECT_ID', { imp: false });
gio('send');

gio('setUserId', user.id);
gio('people.set', { plan: 'pro' });
gio('visitor.set', { channel: 'ads' });
gio('track', 'registerSuccess', { method: 'phone' });
gio('clearUserId');
