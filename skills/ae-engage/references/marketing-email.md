# Marketing email drafts

Use this guide for newly authored marketing email in a task or an `email_push` node. Apply
the [channel and unsubscribe rules](save-task.md#marketing-unsubscribe-footer) first.

## Choose and adapt the copy

- Match the user's intent to one of the six scenarios below. A welcome thanks the user for
  joining. Onboarding guides a first action. Use the returning-user benefit scenario only
  when the user asks to promote a benefit. Use win-back for a general invitation to return.
  For other marketing scenarios, write to the requested goal and use the same layout.
- For a scenario-only request, start with its default subject, preheader, visible headline,
  paragraphs, and button label. The defaults are shown in Simplified Chinese. Localize them
  to the intended language of each entry, including the entry whose code is `default`.
- When given a product, brand, feature, offer, or return goal, write the relevant parts using
  that information. Give the reader one concrete reason to act and one destination. Reuse
  user-provided finished copy. Keep custom HTML or layouts in their existing format and
  apply the linked unsubscribe rules to them.
- Use the neutral defaults if a benefit or release is not confirmed. Mention verified
  offers, eligibility, deadlines, release status, and saved progress only when supported by
  the supplied information. Put any missing fact in the draft summary.

## Fill the default layout

The [shared HTML template](../assets/marketing-email.html) uses a centered white column on a
light background, one main heading, short paragraphs, one primary button, and a separated
signature and unsubscribe footer. The default accent is `#4F46E5`. Use the supplied brand
color in six-digit hex format. Use the supplied signature or the known brand or product
team name. Otherwise use the localized equivalent of “Product Team”.

The default layout is a complete HTML document with the doctype, language, UTF-8 charset,
viewport, and email subject as its title. Apply CSS through classes. Keep one `<style>`
after the email content and footer, immediately before `</body>`, so the content appears
first in the editable source.

For a verified destination, set `ctaUrl` to its absolute HTTP or HTTPS address. Leave `ctaUrl`
empty if a destination is missing. The draft can be saved with the styled button still visible
and inactive. Mention the missing destination in the draft summary.

Pass the adapted copy to the [local renderer](../scripts/render-marketing-email.mjs) as JSON
on stdin. In addition to the default fields below, provide `language` (such as `zh-CN`),
`ctaUrl` (which may be `""`), `signature`, `unsubscribeLabel` (such as `取消订阅`), and
optionally `accentColor`. The renderer takes plain-text copy and escapes it for HTML. Set
`ENGAGE_SKILL_DIR` to the directory containing the loaded `ae-engage` Skill.

```bash
node "$ENGAGE_SKILL_DIR/scripts/render-marketing-email.mjs" < draft-copy.json > email-items.json
```

The result is the `subject` and `body` item array. `body.value` contains the full HTML
document with the hidden inbox preview text immediately inside `<body>`. `body.config` is
a JSON string containing the HTML editor marker, the full editable source and preheader.
Both HTML versions use the same stylesheet. The footer uses `{{unsubscribe_url}}` for
Hermes to bind at send time. For tasks, serialize the item array as a JSON string for
`channelConfig.groupContentList[].contentList[].content`. For Flow, use the array in the node's
`contentList[].content`. Render each authored language and task experiment group separately,
keeping the task guide's existing group associations.

## Scenario defaults

### Welcome email

```json
{
  "subject": "欢迎加入！",
  "preheader": "开启你的全新体验。",
  "headline": "欢迎加入！",
  "paragraphs": ["很高兴与你相遇，感谢你的选择与信任。", "现在就开启你的全新体验，发现更多精彩吧！"],
  "ctaLabel": "立即体验"
}
```

### New-user onboarding

```json
{
  "subject": "一起开启你的第一步",
  "preheader": "从一次简单的体验开始，轻松上手。",
  "headline": "开启你的第一步",
  "paragraphs": ["准备好开启全新体验了吗？", "立即开始探索，了解更多功能与服务，轻松上手。"],
  "ctaLabel": "开始上手"
}
```

### New-user benefit

Use the default below while the offer details are missing. For a confirmed offer, use the
headline `你的专属福利已就绪`, open with `感谢你的加入！`, and adapt `我们特别为你准备了一份新用户专属福利，快来查看并领取吧！`
to the verified benefit and how to get it. Use `查看新人福利` for the button.

```json
{
  "subject": "新人体验指南",
  "preheader": "了解从哪里开始，以及接下来可以做什么。",
  "headline": "欢迎开启新人体验",
  "paragraphs": ["感谢你的加入！", "先了解新人入门信息，再选择你想体验的内容。"],
  "ctaLabel": "查看新人指南"
}
```

### Win-back

```json
{
  "subject": "好久不见，欢迎回来看看",
  "preheader": "有空时，回来看看你感兴趣的内容。",
  "headline": "好久不见！",
  "paragraphs": ["期待与你再次相遇。", "回来看看，继续探索更多精彩内容与体验吧！"],
  "ctaLabel": "返回体验"
}
```

### Returning-user benefit

Use the default below while the offer details are missing. For a confirmed offer, use the
headline `专属回归福利` and adapt `好久不见！我们为你准备了一份专属回归福利。` and
`期待你的再次到来，开启更多精彩体验。` to the verified benefit and its terms. Use `查看回归福利` for the button.

```json
{
  "subject": "欢迎回来看看",
  "preheader": "看看现在可以从哪里重新开始。",
  "headline": "好久不见，欢迎回来",
  "paragraphs": ["好久不见，很高兴再次见到你。", "有空时，回来看看现在可以体验哪些内容。"],
  "ctaLabel": "查看回归信息"
}
```

### New-feature recommendation

Use the default below while launch details are missing. For a confirmed launch, use the
headline `发现全新体验`, and adapt `全新功能与精彩内容现已上线！` and
`快来探索最新变化，发现更多可能吧！` to what shipped and what it helps the reader do. Use `了解新功能` for the button.

```json
{
  "subject": "看看有哪些功能可以体验",
  "preheader": "找到适合你的功能，从感兴趣的地方开始。",
  "headline": "探索功能与内容",
  "paragraphs": ["想看看有哪些功能可以体验吗？", "从感兴趣的内容开始，找到适合你的用法。"],
  "ctaLabel": "查看功能介绍"
}
```
