# GrowingIO Adapter

> **Terminology**: 事件 = event | 属性 = property | 通用属性 = general property (common event property) | 访问用户变量 = visitor variable | 登录用户变量 = login user property | 转化变量 = conversion variable (evar) | 页面级变量 = page variable | 自动采集 = auto-track | 访问用户 ID = device id

GrowingIO ships two SDK generations that coexist in customer projects. Detect the generation before mapping:

| Generation | Detection signal | Variant tokens |
|---|---|---|
| **v3/v4 (CDP / new SaaS)** | Web/mini-program/uni-app global **`gdp`** (`gdp('init', accountId, dataSourceId, ...)`), Android `GrowingAutotracker` / `GrowingTracker`, Apple `Autotracker` / `Tracker`, HarmonyOS `GrowingAnalytics`, RN `GrowingTracker`, Flutter `GrowingAutotracker.getContext()`, server `GioCdpEventMessage` / `track_custom_event` / `NewCustomEvent` / `trackCustomEvent` | `gdp-web`, `gdp-miniprogram`, `gdp-uniapp`, `gdp-uniappx`, `android-autotracker`, `android-tracker`, `ios`, `flutter`, `react-native`, `harmonyos`, `server-java`, `server-python`, `server-go`, `server-php` |
| **2.x legacy SaaS** | Web/mini-program/H5 global **`gio`** (`gio('init', projectId, ...)`, `assets.giocdn.com/2.1/gio.js`), Android `GrowingIO.getInstance()`, Apple `[Growing ...]` / `Growing.track`, RN `NativeModules.GrowingIO`, Flutter `GrowingIO.track`, server `GIOEventMessage` / `$gio->track(...)` | `legacy-web`, `legacy-miniprogram`, `legacy-h5`, `legacy-android`, `legacy-ios`, `legacy-flutter`, `legacy-rn`, `legacy-other-framework`, `legacy-server-java`, `legacy-server-php` |

> The v4 Web / mini-program SDK allows renaming the global from `gdp` to another name (for example `gio`). Detect v3/v4 by the **init signature** `(accountId, dataSourceId, ...)` rather than by the global name alone; legacy 2.x `init` takes a single project ID.

## 1. Recognition

### Web (v3/v4 — `gdp-web`)

- Integration: CDN snippet loading `https://assets.giocdn.com/sdk/webjs/gdp.js` (or `gdp-full.js`), or npm `gio-webjs-sdk` (`import gdp from 'gio-webjs-sdk'` / `gio-webjs-sdk/gdp-full`).
- `gdp('init', accountId, dataSourceId, options?)` (WeChat official-account H5: `gdp('init', accountId, dataSourceId, appId, options?)`).

| Call kind | Signature |
|---|---|
| event | `gdp('track', eventName, attributes?, callback?)` |
| identity | `gdp('setUserId', userId, userKey?, callback?)`, `gdp('clearUserId', callback?)` |
| visitor id | `gdp('identify', openIdOrUnionIdOrCustomId, callback?)` (requires `forceLogin: true`; valid once), `gdp('getDeviceId', callback?)` |
| user property | `gdp('setUserAttributes', attributes, callback?)` |
| general property | `gdp('setGeneralProps', properties, callback?)`, `gdp('clearGeneralProps', propertyNames?, callback?)` |
| page property | `gdp('setPageAttributes', properties)`, `gdp('clearPageAttributes', propertyNames?)`, `gdp('sendPage', { title? }?)` |
| timer | `gdp('trackTimerStart', eventName, callback?)`, `gdp('trackTimerPause', timerId)`, `gdp('trackTimerResume', timerId)`, `gdp('trackTimerEnd', timerId, attributes?)`, `gdp('removeTimer', timerId)`, `gdp('clearTrackTimer')` |
| config | `gdp('setOption', 'dataCollect' \| 'debug' \| 'serverUrl', value)`, `gdp('destroy')` |

> A v3 `<4.0` call may carry a fourth `item` argument: `gdp('track', eventId, variables, item)`. v4 removed the item argument — drop it and flag the item-model loss for user confirmation.

### Mini-program (v3/v4 — `gdp-miniprogram`)

Same `gdp(...)` queue as Web. Platforms: WeChat, Alipay, Baidu, Douyin/ByteDance, QQ, Taobao, Kuaishou, JD, QuickApp. Dependency: `gio-miniprogram-sdk` (plugins under `gio-miniprogram-sdk/plugins/`).

`gdp('init', accountId, dataSourceId, options?)`; `gdp('track', eventName, attributes?)`; `gdp('setUserId', userId, userKey?)`; `gdp('clearUserId')`; `gdp('identify', openIdOrUnionIdOrCustomId)`; `const id = gdp('getDeviceId')` (synchronous); `gdp('setUserAttributes', attributes)`; `gdp('setGeneralProps', properties)`; `gdp('clearGeneralProps', propertyNames)`; `gdp('setPageAttributes', properties)`; `gdp('clearPageAttributes', propertyNames?)`; `gdp('setLocation', latitude, longitude)`; `gdp('clearLocation')`; `gdp('getGioInfo')`; `gdp('trackTimerStart' | 'trackTimerPause' | 'trackTimerResume' | 'trackTimerEnd')`; `gdp('setOption', key, value)`.

### uni-app / uni-app x (v3/v4 — `gdp-uniapp`, `gdp-uniappx`)

- uni-app: `import gdp from 'gio-uniapp-sdk'` (or the plugin copy under `uni_modules`).
- uni-app x: `import { gdp } from '@/uni_modules/gio-uniappx-autotracker/gdp.uts'`.
- API: `gdp('init', accountId, dataSourceId, options?)`; `gdp('track', eventName, attributes?)`; `gdp('setUserId', userId, userKey?)` (empty string clears the login id); `gdp('clearUserId')`; `gdp('identify', visitorId)`; `gdp('setUserAttributes', attributes)`; `gdp('setOptions', ...)`; `gdp('setLocation', ...)`; `gdp('clearLocation')`; `gdp('registerPlugins', [...])`.

### Android (v3/v4 — `android-autotracker`, `android-tracker`)

- Dependency: `com.growingio.android:autotracker` (or BOM `com.growingio.android:autotracker-bom`); autotrack Gradle plugin `com.growingio.android.autotracker` / `com.growingio.android:autotracker-gradle-plugin`. Tracker-only projects depend on the same Maven artifact without the Gradle plugin and call `GrowingTracker.get()`.
- `GrowingAutotracker.get()` (autotrack SDK) / `GrowingTracker.get()` (tracker-only SDK).

| Call kind | Signature |
|---|---|
| event | `trackCustomEvent(String eventName, Map<String, Object> attributes?)` |
| identity | `setLoginUserId(String userId, String userKey?)`, `cleanLoginUserId()` |
| user property | `setLoginUserAttributes(Map<String, Object> attributes)` |
| general property | `setGeneralProps(Map<String, Object> variables)`, `removeGeneralProps(String... keys)`, `clearGeneralProps()`, `setDynamicGeneralPropsGenerator(DynamicGeneralPropsGenerator)` |
| visitor id | `getDeviceId()` |
| config | `setDataCollectionEnabled(boolean)`, `flushEvents()` |
| page (autotrack only) | `autotrackPage(Activity \| Fragment, String alias, Map<String, Object>? attributes)`, `setPageAttributes(page, Map)`, `setPageTitle(page, String)` |

### Apple / iOS (v3/v4 — `ios`)

- Swift Package Manager: `https://github.com/growingio/growingio-sdk-ios-autotracker.git` — product `GrowingAutotracker` (autotrack SDK) or `GrowingTracker` (tracker-only SDK). Platforms: iOS 10+, macOS 10.12+, watchOS 7+, tvOS 12+, visionOS 1+.
- Swift API on `Autotracker` (autotrack) or `Tracker` (tracker-only):

| Call kind | Signature |
|---|---|
| event | `track(_ eventName: String, attributes: [String: Any]?)` |
| identity | `setLoginUserId(_ userId: String)`, `setLoginUserId(_ userId: String, userKey: String?)`, `cleanLoginUserId()` |
| visitor id | `identify(_ deviceId: String)` (SDK 4.15.0+, `forceLogin` mode), `deviceId()` |
| user property | `setLoginUserAttributes(_ attributes: [String: Any])` |
| general property | `setGeneralProps(_ props: [String: Any])`, `removeGeneralProps(_ keys: [String])`, `clearGeneralProps()`, `setDynamicGeneralProps { ... }` |
| config | `setDataCollectionEnabled(_ enabled: Bool)`, `flushEvents()` |
| timer | `trackTimer(_ eventName:)`, `pauseTimer(_:)`, `resumeTimer(_:)`, `endTimer(_ timerId:, attributes:)`, `removeTimer(_:)`, `clearTimers()` |

Objective-C projects use the same SDK classes (`GrowingAutotracker` / `GrowingTracker`) — mirror the Swift method names without the Swift argument labels.

### HarmonyOS (v3/v4 — `harmonyos`)

- Dependency: ohpm package `@growingio/analytics`; `import { GrowingAnalytics, GrowingConfig } from '@growingio/analytics'`.
- API: `GrowingAnalytics.track(eventName, attributes?)`; `GrowingAnalytics.setLoginUserId(userId, userKey?)`; `GrowingAnalytics.cleanLoginUserId()`; `GrowingAnalytics.identify(deviceId)`; `GrowingAnalytics.setLoginUserAttributes(attributes)`; `GrowingAnalytics.setGeneralProps(props)`; `GrowingAnalytics.removeGeneralProps(keys)`; `GrowingAnalytics.clearGeneralProps()`; `GrowingAnalytics.setDynamicGeneralProps(generator)`; `GrowingAnalytics.getDeviceId()`; `GrowingAnalytics.setDataCollectionEnabled(bool)`; `GrowingAnalytics.trackTimerStart` / `trackTimerPause` / `trackTimerResume` / `trackTimerEnd`.

### React Native (v3/v4 — `react-native`)

- Dependency: `react-native-growing-tracker` (`npm install react-native-growing-tracker`); `import GrowingTracker from 'react-native-growing-tracker'`.
- `GrowingTracker.trackCustomEvent(eventName, attributes?)`; `GrowingTracker.setLoginUserId(userId)`; `GrowingTracker.cleanLoginUserId()`; `GrowingTracker.setLoginUserAttributes(attributes)`; `GrowingTracker.setLocation(lat, lng)`; `GrowingTracker.cleanLocation()`; `GrowingTracker.setDataCollectionEnabled(bool)`; `GrowingTracker.getDeviceId()` (Promise).

### Flutter (v3/v4 — `flutter`)

- Dependency: `growingio_flutter_plugin` (pubspec); `import 'package:growingio_flutter_plugin/growingio_flutter_plugin.dart'` (or the plugin's exported API).
- API on `GrowingAutotracker.getContext()`: `trackCustomEvent(eventName:, attributes:)`; `setLoginUserId(userId:, userKey:)`; `cleanLoginUserId()`; `setLoginUserAttributes(attributes:)`; `setGeneralProps(props:)`; `removeGeneralProps(keys:)`; `clearGeneralProps()`; `setLocation(latitude:, longitude:)`; `cleanLocation()`; `getDeviceId()`; `setDataCollectionEnabled(bool)`; `trackTimerStart(eventName:)` / `trackTimerPause` / `trackTimerResume` / `trackTimerEnd`; `flushEvents()`.

### Legacy 2.x Web / mini-program / H5 (`legacy-web`, `legacy-miniprogram`, `legacy-h5`)

- Web: CDN `https://assets.giocdn.com/2.1/gio.js`, global `gio`. Calls: `gio('init', projectId, options?)`, `gio('send')`, `gio('config', options)`, `gio('track', eventId, eventLevelVariables?)`, `gio('setUserId', userId)`, `gio('clearUserId')`, `gio('people.set', key, value \| object)`, `gio('visitor.set', key, value \| object)`, `gio('page.set', key, value \| object)`, `gio('evar.set', key, value \| object)`, `gio('sendPage')`, `gio('getVisitUserId')`, `gio('setOption'...)`.
- Mini-program 2.x/3.8: global `gio` queue (`gio('init', ...)`, `gio('track', eventId, properties?)`, `gio('setUserId', userId)`, `gio('clearUserId')`, `gio('identify', openId[, unionId])`, `gio('setUser', properties)`, `gio('setVisitor', properties)`, `gio('setPage', properties)`, `gio('setEvar', properties)`, `gio('getGioInfo')`, `gio('setOption', key, value)`).
- H5 (mini-program / WeChat official-account embedded pages): CDN `https://assets.giocdn.com/2.0/gio-wxwv.js`, global `gio`: `gio('init', projectId, appId?, options?)`, `gio('send')`, `gio('identify', openId, unionId?)`, `gio('setUserId', userId)`, `gio('clearUserId')`, `gio('setVisitor', ...)`, `gio('track', eventId, variables?)`, `gio('getGioInfo')`.

### Legacy 2.x native / cross-platform (`legacy-android`, `legacy-ios`, `legacy-flutter`, `legacy-rn`, `legacy-other-framework`)

| Platform | Dependency / import | Calls |
|---|---|---|
| Android | `com.growingio.android:vds-android-agent` (2.x classifier, e.g. `track-2.10.0`) | `GrowingIO.getInstance().track(eventId, JSONObject?)`, `setUserId(String)`, `clearUserId()`, `setPeopleVariable(key, value \| JSONObject)`, `setVisitor(JSONObject)`, `setPageVariable(Activity \| Fragment, key, value \| JSONObject)`, `setEvar(key, value \| JSONObject)` |
| Apple | CocoaPods `GrowingCoreKit` | `[Growing track:@"event" withVariable:@{...}]`, `[Growing setUserId:@"id"]`, `[Growing clearUserId]`, `[Growing setPeopleVariable:@{...}]` / `setPeopleVariableWithKey:andStringValue:`, `[Growing setVisitor:@{...}]`, `[Growing setPageVariable:@{...} toViewController:vc]`, `[Growing setEvar:@{...}]` (`Growing.track` in Swift) |
| Flutter | `flutter_growingio_track` | `GrowingIO.track(eventId, variable: {...})`, `GrowingIO.setUserId(id)`, `GrowingIO.clearUserId()`, `GrowingIO.setPeopleVariable({...})`, `GrowingIO.setVisitor({...})`, `GrowingIO.setEvar({...})` |
| React Native | `react-native-growingio` (`NativeModules.GrowingIO`) | `track(eventId, obj?)`, `setUserId(id)`, `clearUserId()`, `setPeopleVariable(obj)`, `setVisitor(obj)`, `setEvar(obj)`, `setPageVariable(pageName, obj)` |
| Other frameworks | Weex (`weex-growingio`), Cordova, APICloud (`APICloud-growingio`), AppCan, old uni-app (`growing.track({ eventId, eventLevelVariable })`, `growing.setUserId` ...), mini-game / game SDK | Same core method names (`track` / `setUserId` / `clearUserId` / `set*Variable` / `setEvar`); locate the thin framework wrapper and map each call to the core concept. |

### Server SDKs

| Variant | Dependency | Recognition |
|---|---|---|
| `server-java` | Maven `io.growing.sdk.java:growingio-java-sdk` (CDP line, e.g. `1.0.19-cdp`) | `new GrowingAPI.Builder().setProjectKey(accountId).setDataSourceId(dataSourceId).build()`; `new GioCdpEventMessage.Builder().eventKey(...).loginUserId(...).loginUserKey(...).anonymousId(...).addEventVariable(k, v).addEventVariables(map).build()` → `project.send(msg)`; user property `new GioCdpUserMessage.Builder().loginUserId(...).addUserVariable(k, v).addUserVariables(map).build()` → `project.send(msg)` |
| `server-python` | pip `growingio_tracker` | `GrowingTracker(account_id, data_source_id, server_host)`; `track_custom_event(event_name, login_user_id=, login_user_key=, anonymous_id=, attributes=)`; `track_user(login_user_id=, login_user_key=, anonymous_id=, attributes=)` |
| `server-go` | `github.com/growingio/growingio-sdk-go` | `sdk.InitAnalytics(config)`; `sdk.NewCustomEvent(name).WithLoginUserId(id).WithAttributes(map)` → `sdk.TrackCustomEvent(builder)`; `sdk.NewUser(id).WithAttributes(map)` → `sdk.TrackUser(builder)` |
| `server-php` | Composer `growingio/php-sdk` | `GrowingIO::getInstance($accountID, $host, $dataSourceId, $props)`; `$gio->trackCustomEvent($gio->getCustomEventFactory($loginUserId, $eventName)->setProperties([...])->create())`; `$gio->setUserAttributesEvent($gio->getUserAttributesFactory($loginUserId)->setProperties([...])->create())` |
| `legacy-server-java` | Maven `io.growing.sdk.java:growingio-java-sdk` (pre-CDP) | `new GIOEventMessage.Builder().eventTime(...).eventKey(...).loginUserId(...).addEventVariable(k, v).build()` → `GrowingAPI.send(msg)` |
| `legacy-server-php` | single-file `GrowingIO.php` (`include_once "GrowingIO.php"`) | `$gio = GrowingIO::getInstance($accountID, array())`; `$gio->track($loginUserId, $eventName, [k => v, ...])` |

## 2. Event mapping rules

> **Forward compatibility**: preserve event/property/user-property names verbatim (skip snake_case — AE matches names case-sensitively) when historical GrowingIO data has been (or will be) imported into AE offline and must join with new SDK data; transform only hard-constraint violations, matching the names the offline import used. See `mapping-framework.md` §1.

- v4 event call → `track(snake_case(eventName), attributes)`: `gdp('track', 'signUp', {...})` / `trackCustomEvent("signUp", map)` / `GrowingAnalytics.track('signUp', {...})` → `track("sign_up", {...})`.
- Legacy 2.x event call → `track(snake_case(eventId), eventLevelVariables)`: `gio('track', 'registerSuccess', {...})` / `gio.track("registerSuccess", json)` / `[Growing track:@"registerSuccess" withVariable:...]` → `track("register_success", {...})`.
- GrowingIO event identifiers are conventionally camelCase / PascalCase (`registerSuccess`, `BuyProduct`); snake_case conversion uses the generic algorithm (`mapping-framework.md` §1 step 2–3).
- **Reserved property names** (system/predefined fields, never custom properties): `cs1`, `userId`, `userKey`, `deviceId`, `sessionId`, `eventName`, `eventType`. If an event attribute or user property uses one of these names, drop it from the mapped `ae_props` and flag for user confirmation (identity belongs in `login()`, not in an event property).
- **Value constraints**:
  - v3/v4: attribute object key length ≤ 100; value length ≤ 1000 (string/number); array length ≤ 100 (flat string/number arrays only — the SDK joins them with `||` into a string on the wire; nested objects/arrays are not supported and become `[object Object]`). Map flat string arrays to AE `array_string`; flag numeric/mixed arrays.
  - 2.x legacy: key length ≤ 50; value length ≤ 1000; at most 100 properties; nested `JSONObject` / `JSONArray` values are forbidden. Resolve variable values from surrounding code; mark unresolved ones for confirmation.
- Event names have no documented `$` / `_` reserved-prefix ban like Firebase, but GrowingIO's built-in user properties do use `$` (for example `$basic_gender`, `$wechat_subscribeList`, `$alipay_isCertified`). Look each up in `references/ae-preset-properties.md`: map an `$` property to an AE `#` preset only when an exact equivalent exists; otherwise turn it into a normal custom property (snake_case) or drop it, and surface the choice to the user — never invent a `#` name.
- **Event timer**: `trackTimerStart(eventName)` + `trackTimerEnd(timerId, attributes?)` emits a CUSTOM event with an auto-added `event_duration` (seconds) attribute. Migrate `trackTimerStart`/`trackTimerEnd` to an AE `track(eventName, { ...attributes, "#duration": duration })` when the duration can be computed, or emit `track(eventName, attributes)` and flag the missing duration; `event_duration` maps to the AE preset `#duration`.

## 3. Identity mapping

- `setUserId(userId)` / `setLoginUserId(userId)` → AE `login(accountId)` (account_id_source `user_account`).
- `clearUserId()` / `cleanLoginUserId()` → AE `logout()` (explicit sign-out only; never on app close).
- `userKey` (second argument of `setUserId` / `setLoginUserId`): GrowingIO ID-mapping identity types. AE has a single account id; map the primary `userId` to `login(accountId)` and flag `userKey` usage as **`needs decision`** (confirm whether the extra identity type is migrated as a user property or dropped).
- **Visitor id** (`identify(deviceId)` on Web/mini-program/HarmonyOS/Apple 4.15+, `getDeviceId()` / `getVisitUserId()`): map to AE `#distinct_id` via the AE visitor-id API (`setDistinctId` / `identify`, name varies by SDK — read the wiki main doc) **only** when forward compatibility must match the imported `#distinct_id`; call it once at init before any event. Skip it when greenfield (leave the AE SDK-managed visitor id).
- `forceLogin: true` + `identify(openId / unionId)` (WeChat official-account H5 and mini-program): GrowingIO blocks upload until `identify` replaces the device id with the openId/unionId. In AE this is `setDistinctId(openId)` at startup before any event; flag the change (AE does not block upload while waiting for `identify`, so events before login would carry an SDK-generated visitor id — confirm the startup ordering with the user).
- Server SDK identity rides per event: `loginUserId` → AE per-event `#account_id`, `loginUserKey` → **`needs decision`** (same single-account-id limitation), `anonymousId` → per-event `#distinct_id` (forward compatibility), `eventTime` → per-event `#time` if enabled. Do not emit `login()` server-side.
- No group/role identifier API — nothing to map.

## 4. User property mapping

| Source operation | AE method | Notes |
|---|---|---|
| `setUserAttributes({ k: v })` (v4 Web / mini-program / uni-app / uniappx) | `user_set` | overwrite; the only user-property write in the v4 client API |
| `setLoginUserAttributes(attributes)` (v4 Android / Apple / HarmonyOS / Flutter / RN) | `user_set` | overwrite |
| `setPeopleVariable(k, v)` / `people.set(k, v)` (2.x Android / Web / iOS / RN / Flutter) | `user_set` | overwrite; legacy login-user variables |
| `setVisitor({...})` / `visitor.set(...)` (2.x) | `user_set` | GrowingIO's official v4 upgrade guide folds visitor variables into `setUserAttributes`; flag for user confirmation that visitor-scoped attributes become account-scoped in AE |
| `setUser(properties)` (2.x mini-program) | `user_set` | overwrite |
| `track_user(...)` (server Python) / `GioCdpUserMessage` (server Java) / `NewUser` (server Go) / `setUserAttributesEvent` (server PHP) | `user_set` | per-event account id from `login_user_id` |
| read-then-write increasing counter | `user_add` | only when the surrounding code clearly implements a numeric counter; GrowingIO has no native increment API |

- GrowingIO has **no** `setOnce` / `append` / `unset` user-property APIs — do not invent those AE calls.
- Predefined `$`-prefixed user properties: see §2 — match against `references/ae-preset-properties.md`; no exact equivalent → custom property (snake_case) or drop, with user confirmation.
- WeChat/Alipay mini-program user attributes `$wechat_*` / `$alipay_*` (e.g. `$wechat_nickname`, `$alipay_isCertified`) are preset identifiers in GrowingIO; AE has no `#` equivalent — convert to custom snake_case properties (or drop) and confirm with the user.

## 5. Super property mapping

GrowingIO v3/v4 exposes **general props** (`setGeneralProps`) that attach to every subsequent event — they are event properties, never user properties. Map them to AE static common event properties (`setSuperProperties`).

| Source operation | AE method | Notes |
|---|---|---|
| `gdp('setGeneralProps', props)` / `setGeneralProps(map \| props)` (Web, mini-program, Android, Apple, HarmonyOS, Flutter) | `set_super_properties` (`setSuperProperties({...})`) | static common event property; lands in `draft.json` `common_event_properties` |
| `setDynamicGeneralProps(generator)` / `setDynamicGeneralPropsGenerator(...)` / function values in `setGeneralProps` (e.g. `{ index_var: () => i++ }`) | optional AE dynamic common properties (`setDynamicSuperProperties(fn)`, Android `setDynamicSuperPropertiesTracker`) | offer as an optional Phase 4 enhancement; do not fail the migration if declined |
| `removeGeneralProps(keys)` / `clearGeneralProps(keys)` | **`needs decision`** | AE has no single-key removal; closest is one `setSuperProperties` with the remaining keys or a dynamic super property |
| `clearGeneralProps()` | **`needs decision`** | closest is AE `clearSuperProperties()` if the target SDK exposes it (verify in the wiki main doc); otherwise re-emit remaining keys |

> `setGeneralProps` **merges by key** across calls (same name + same type is overwritten), while AE `setSuperProperties` **overwrites the whole set** each call. Merge multiple call sites into a single `setSuperProperties` (or flag for user confirmation) so earlier keys are not silently dropped. On Web/mini-program it may be called before `init`; keep it in the same order relative to events.

Legacy 2.x has **no** general/super property API — `visitor.set`, `page.set` and `evar.set` are not super properties (see §4 and §6).

## 6. Auto-track decision

GrowingIO auto-collected events (not call sites) — map or drop:

| GrowingIO auto-track | Decision |
|---|---|
| `VISIT` (visit/session start) | drop (AE `ta_app_start` / `ta_page_show` cover lifecycle; confirm with user) |
| `ACTIVATE` (app first activation / install) | map to AE `ta_app_install` switch |
| `PAGE` (page view) | map to AE `ta_page_show` switch (web/mini-program) or `ta_app_view` switch (native) |
| `VIEW_CLICK` (element click) | optional: map to AE `ta_app_click` switch on native (Android/iOS); web has no click auto-track — drop (or user tracks as custom event) |
| `VIEW_CHANGE` (input/element change) | drop (no AE auto-track equivalent) |
| `FORM_SUBMIT` (legacy 2.x form submit) | drop |
| `IMP` (2.x element impression) | drop (confirm with user; GrowingIO v4 removed old `imp` in favor of impression-tracking plugins) |
| `APP_CLOSE` | map to AE `ta_app_end` switch |
| 唤醒 / DeepLink wake-up, ad/attribution events | drop |

Enable the chosen AE auto-track via the SDK init switch (see `ae-generate-tracking-code`), never as manual `track()`.

### Special variables with no 1:1 AE equivalent — `needs decision`

| GrowingIO API | Semantics | Guidance |
|---|---|---|
| `evar.set` / `setEvar` (2.x Web/mini-program/Android/iOS/Flutter/RN) | conversion variables for attribution analysis (sent as a separate `evar` data type) | **`needs decision`** — GrowingIO's own v4 upgrade guide removes `evar.set` and tells users to send conversion variables as `track()` event attributes; propose folding each `evar.set({k: v})` into the attributes of the subsequent business `track()` calls (or a common event property) and confirm with the user |
| `page.set` / `setPageVariable` / `setPageAttributes` (2.x + v4 Web/mini-program/Android/iOS) | page-level variables attached to page view / page events | **`needs decision`** — GrowingIO v4 renames `page.set` to `setPageAttributes` and expects it paired with `setPageListener`/`sendPage`; pair with AE page events (`ta_page_show` / `ta_app_view`) or fold into page view event attributes — confirm with the user |

Never silently drop `evar` / page-variable calls. List them in the Phase 2 mapping summary with the suggested target and wait for the user's decision.

## 7. Dependency identifiers

| Platform | Remove in `switch` mode | Notes |
|---|---|---|
| Web v4 | `gio-webjs-sdk`; CDN snippet `assets.giocdn.com/sdk/webjs/gdp.js` / `gdp-full.js` | remove the npm dependency or the `<script>` snippet and plugin scripts (`plugins/gioEventAutoTracking`, etc.) |
| Mini-program v4 | `gio-miniprogram-sdk`; plugin files under `plugins/` | remove the npm dependency / copied SDK & plugin files and the `gdp` global |
| uni-app | `gio-uniapp-sdk` | also remove `uni_modules` copies if the SDK was vendored |
| uni-app x | `gio-uniappx-autotracker` | remove the `uni_modules/gio-uniappx-autotracker` directory |
| Android v4 | `com.growingio.android:autotracker` (and `com.growingio.android:autotracker-bom`), Gradle plugin `com.growingio.android.autotracker` / `com.growingio.android:autotracker-gradle-plugin` | Gradle build files; remove the plugin application too when autotrack is replaced |
| Apple v4 | SPM `https://github.com/growingio/growingio-sdk-ios-autotracker.git` (products `GrowingAutotracker` / `GrowingTracker`) | remove the Swift package product dependency; CocoaPods installs use `GrowingAutotracker` / `GrowingTracker` pod names |
| HarmonyOS v4 | `@growingio/analytics` | ohpm dependency |
| React Native v4 | `react-native-growing-tracker` | package.json |
| Flutter v4 | `growingio_flutter_plugin` | pubspec.yaml |
| Server Java v4 | `io.growing.sdk.java:growingio-java-sdk` | Maven/Gradle coordinate (`1.0.x-cdp`) |
| Server Python | `growingio_tracker` | `pip install growingio_tracker` |
| Server Go | `github.com/growingio/growingio-sdk-go` | `go get github.com/growingio/growingio-sdk-go` |
| Server PHP v4 | `growingio/php-sdk` | Composer |
| Legacy Web 2.x | CDN snippet `assets.giocdn.com/2.1/gio.js` (or older `gio.js` copy) | remove the `<script>` snippet / bundled SDK file |
| Legacy mini-program 2.x | local `gio` SDK file/snippet | confirm the exact install path in the project |
| Legacy H5 | CDN snippet `assets.giocdn.com/2.0/gio-wxwv.js` | remove the `<script>` snippet |
| Legacy Android 2.x | `com.growingio.android:vds-android-agent` (2.x classifier such as `track-2.10.0`) | Gradle dependency + any GrowingIO Gradle plugin |
| Legacy Apple 2.x | CocoaPods `GrowingCoreKit` | Podfile |
| Legacy Flutter 2.x | `flutter_growingio_track` | pubspec.yaml |
| Legacy React Native 2.x | `react-native-growingio` | package.json |
| Legacy other frameworks | `weex-growingio`, `APICloud-growingio`, Cordova/AppCan/old uni-app plugin packages | remove the framework plugin/wrapper and its native SDK |
| Legacy server Java | `io.growing.sdk.java:growingio-java-sdk` (pre-CDP line) | coordinate may be the same groupId; remove the SDK initialization + `gio.properties` |
| Legacy server PHP | `GrowingIO.php` | remove the included single-file SDK |

AE SDK dependency is resolved via the AE wiki (`ae-generate-tracking-code` → `references/sdk-index.md`), not here.

## 8. Official docs

- GrowingIO v4 SDK docs (repo): https://github.com/growingio/growingio-sdk-docs
- GrowingIO v3 SDK docs (repo): https://github.com/growingio/growingio-sdk-docs-v3
- GrowingIO legacy 2.x SaaS docs (repo): https://github.com/growingio/growingio-docs-v3
- WebJS SDK (v4) repo: https://github.com/growingio/growingio-sdk-webjs-autotracker
- Mini-program SDK repo: https://github.com/growingio/growingio-sdk-miniprogram-autotracker
- Android SDK repo: https://github.com/growingio/growingio-sdk-android-autotracker
- Apple SDK repo: https://github.com/growingio/growingio-sdk-ios-autotracker
- HarmonyOS SDK repo: https://github.com/growingio/growingio-sdk-harmonyos
- Flutter plugin repos: https://github.com/growingio/flutter-growingio-sdk-autotracker-plugin (v4), https://github.com/growingio/flutter-growingio-track (legacy)
- React Native v4 plugin repo: https://github.com/growingio/react-native-growingio-sdk-tracker-plugin
- React Native legacy repo: https://github.com/growingio/react-native-growingio
- Server Java SDK repo: https://github.com/growingio/growingio-java-sdk
- Server Go SDK repo: https://github.com/growingio/growingio-sdk-go
- Server PHP SDK repo: https://github.com/growingio/growingio-php-sdk
