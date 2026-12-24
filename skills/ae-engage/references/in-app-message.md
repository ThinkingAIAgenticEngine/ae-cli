# Traditional In-app Message

Use the existing client channel and task commands. Traditional In-app channels use `channelType=3`, `channelSubBizType=client`, and a config with both `url=in_app` and `inAppFunnel`. A custom channel may also use `url=in_app` or have a parameter named `inAppMessage`.

## Create or update a template

Save this example as `message.json` to create a previewable `image_text` modal. Keep the full `styles` and `behavior` objects when changing the copy. The channel details page reads them to draw the preview, including the image style when the message has no image.

```json
{
  "template": { "id": "image_text", "version": 1 },
  "layout": "modal",
  "data": {
    "title": "Level {{ user.level | default: 'unknown' }}",
    "body": "{% if user.level >= 50 %}High level{% else %}Standard level{% endif %} · VIP {{ user.vip_level | default: 'unavailable' }}",
    "buttons": [{ "id": "primary", "text": "Got it", "action": { "type": "DISMISS" } }]
  },
  "liquidFields": ["title", "body"],
  "styles": {
    "container": { "backgroundColor": "#FFFFFF", "cornerRadius": 12, "widthPercent": 70, "landscapeWidthPercent": 50, "maxWidth": 500 },
    "image": { "aspectRatio": "2/1", "fit": "cover" },
    "title": { "color": "#20232B", "fontSize": 18, "align": "center" },
    "body": { "color": "#6B7280", "fontSize": 14, "align": "center" },
    "buttonGroup": { "direction": "horizontal" },
    "buttons": {
      "primary": { "textColor": "#FFFFFF", "backgroundColor": "#4B5CFF", "borderColor": "#4B5CFF", "borderWidth": 1, "cornerRadius": 8, "fontSize": 14, "paddingVertical": 10 },
      "secondary": { "textColor": "#4B5CFF", "backgroundColor": "#FFFFFF", "borderColor": "#4B5CFF", "borderWidth": 1, "cornerRadius": 8, "fontSize": 14, "paddingVertical": 10 }
    },
    "closeButton": { "color": "#23252B", "backgroundColor": "#FFFFFF", "backgroundOpacity": 0.9 },
    "overlay": { "color": "#000000", "opacity": 0.7 }
  },
  "behavior": { "showCloseButton": true, "closeOnOverlayClick": false, "autoCloseSeconds": 0 },
  "display": { "platforms": ["web", "ios", "android"] }
}
```

For Liquid, put the expressions in `data.title` or `data.body` and list the corresponding field names in the top-level `liquidFields` array. Omit `liquidFields` for plain text. Use user property names from your project. For example, a user with numeric `level=72` and `vip_level=6` receives `Level 72` and `High level · VIP 6` in the RCC strategy.

The supported template IDs are `image`, `image_text`, and `html`. Use `modal` or `bottom_sheet` for image and image-text templates, and `modal` for HTML.

Build `req.config` as a JSON string. Store the full message as a JSON string again in `paramsList[0].defaultValue`. Use a push ID type verified for the project.

```bash
jq -n --arg pushIdType "$PUSH_ID_TYPE" --slurpfile message message.json '{
  channelType: 3, channelSubBizType: "client", channelName: "In-app Message",
  pushIdType: $pushIdType, enableTouchEvent: 1,
  config: ({url: "in_app", inAppFunnel: {clickButton: 1}, userParamsList: [],
    paramsList: [{key: "inAppMessage", keyName: "In-app Message", type: "STRING", required: 1,
      defaultValue: ($message[0] | tojson)}]} | tojson)
}' > channel-req.json
ae-cli engage-setting channel create --project-id "$PROJECT_ID" --req "$(cat channel-req.json)"
```

For updates, get the channel and preserve the full config when passing `channel update-config --config`. With `--enable-touch-event 1`, set `inAppFunnel.clickButton` to `1` or `2`. With the funnel off, retain the marker as `{}` or retain the existing selection. Hermes fills in the system receipt event names.

## Send a device test

Register a test device and enable Debug mode on the client. Pass its Debug device ID and the actual message content for the test.

```bash
jq -c '[{key: "inAppMessage", type: "STRING", required: 1, value: (. | tojson)}]' message.json > content.json
ae-cli engage-setting channel test-send --project-id "$PROJECT_ID" --channel-id "$CHANNEL_ID" \
  --device-id "$DEVICE_ID" --content-list "$(cat content.json)"
```

`test_status=queued` confirms that the Debug task was created. Use its `debug_task_id` to query progress with the same project and CLI identity. Find the query capability with `ae-cli capability search "test status" --domain engage-setting`.

```bash
ae-cli capability run engage_setting.channel.test_status \
  --input "$(jq -nc --argjson project_id "$PROJECT_ID" --arg debug_task_id "$DEBUG_TASK_ID" \
    '{project_id:$project_id,debug_task_id:$debug_task_id}')"
```

`step=debug_result,status=success,in_app_delivered=true` confirms the popup was displayed. When `in_app_delivered=false`, the push succeeded and the popup receipt is still pending. Continue checking while the test is loading or the receipt is pending. `fail` or `timeout` ends the check. `--mock-push` validates the message without queueing it. Images are optional in device tests. Any supplied image URL must use HTTP or HTTPS.

## Save a client-triggered task and check receipts

Pass the selected `channelId` and `channelType=3` in the `engage-task task build-save-guide` context.
Use `triggerType=3` for A or `triggerType=5` for A without B. For each occurrence of A, use
`eventTriggerType=3` on the A rule. Follow the [trigger rules](save-task.md#trigger-envelope-matrix)
when building `triggerConfig.triggerDefinition`.

Read `data.result.field_rules.channel_content_schema` from the CLI response. Require
`is_in_app_channel=true` and a complete `example_content`. If missing, recheck the channel and
template before saving. The example is already a JSON array string. Its single `inAppMessage`
item has type `STRING` and a JSON string in `value`. Edit only the requested fields.

For example, to replace an existing image URL, use the full CLI response as `guide` and a
verified HTTP(S) URL as `imageUrl`. Repeat for each receiving group and language.

```js
const schema = guide.data.result.field_rules.channel_content_schema;
if (!schema.is_in_app_channel) throw new Error("Check the selected In-app channel");
const items = JSON.parse(schema.example_content);
const message = JSON.parse(items[0].value);
message.data.image.url = imageUrl;
items[0].value = JSON.stringify(message);
const content = JSON.stringify(items);
```

Set `channelConfig.groupContentList[].contentList[].content` directly to `content`.
Preserve `styles.container.landscapeWidthPercent` and `styles.buttonGroup.direction` even with
zero buttons. Keep `data.image.action` whenever an image is present. For a new non-clickable
image, use `{"url":"https://example.com/banner.png","alt":"","action":{"type":"NONE"}}` with
the actual URL. An `image` template requires an image. An `image_text` template may omit it.

Use `engage-task task save` for a draft, then the existing approval and task lifecycle commands. The task data report includes the enabled In-app receipt steps. `engage-task indicator-user run` with `view` or `click` queries matching users in the `date` or `trigger` view. `--exp-group-id` restricts the result to a single group. Actual arrival uses status `14`, and the selected click button uses `15` or `16`.

For large HTML payloads, use `ae-cli capability run ... --input input.json` to avoid shell argument size limits. The input file uses the Gateway envelope fields, including `project_id` and either `req` for create/save or `content_list` for a channel test.
