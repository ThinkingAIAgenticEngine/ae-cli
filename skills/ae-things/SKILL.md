---
name: ae-things
version: 1.0.4
description: "Manage workspace Threads (tracked goals, owners, progress and files across conversations) with ae-cli things in an explicitly identified AgentSpace. Use for Thread reminders to collaborators or the assignee, even when the target Thread is missing. Use proactively for assignments, deliverables, delivery cadences, to-dos, next steps, milestones or phased plans. Chat and comment threads alone do not identify workspace Threads."
---

# Workspace Threads

A workspace Thread tracks a goal across conversations. Use `ae-cli things` in the explicitly identified current TE space. Read the [CLI reference](references/cli.md) first. Never guess IDs or automatically select another space. Use the user's language for replies and Thread content. Keep commands, flags and field identifiers unchanged.

A chat, email or comment thread alone does not identify a workspace Thread. If the intended object is unclear, clarify before creating, changing or sending a reminder about a Thread.

<a id="when-to-create-things"></a>

## When to create Threads

**Decide proactively whether to create Threads; do not wait for an explicit request such as "create a Thread for me".** Apply the same rules to personal and shared spaces.

Create Threads directly, without asking first, when any of these signals appears:

- An assignment identifies who does what, such as "Have A investigate X and B investigate Y."
- A deliverable is paired with intent to proceed, such as "produce a final proposal", "follow this cadence" or "schedule the work".
- The conversation contains commitments, to-dos, next steps, milestones or phased plans.
- The user restates an agreed decision and points toward execution.

Do not create Threads in these cases:

- Informational questions, conceptual explanations or casual conversation.
- Options are still being compared, the discussion is hypothetical, or the user explicitly says not to decide yet.
- Deduplication finds an existing equivalent Thread: point it out instead of creating a duplicate.
- The user has said not to create Threads.

**When uncertain, present the proposed Threads (titles, assignees and description outlines) in the reply and ask for confirmation once. Merely formatting assignments into a list without taking action is not sufficient.**

### Creation sequence

1. Confirm that an explicit AgentSpace is bound. Without one, do not create Threads.
2. Use `members` to map names mentioned in the conversation to member IDs. Use a unique match as `--assignee-id`. With zero or multiple matches, omit the assignee (the server defaults to the current user) and identify the unresolved assignment in the reply.
3. Deduplicate with `list --query` or `options --query`.
4. Run `create` for each Thread: name the deliverable rather than repeating the user's words, describe the goal and acceptance criteria, and include `--command-id` for idempotent retries.
5. When needed, use `conversation bind` to bind the primary Thread or `link-conversation` to add an ordinary reference.
6. Report the created Thread numbers, titles and assignees, including assignments still awaiting confirmation.

**Granularity:** create one Thread per independently deliverable unit with its own owner. Threads do not support parent-child relationships or groups. For example, "A, B and C each investigate one area, then combine the results into a final proposal" maps to four Threads, not one and not one per sentence.

### Authorization boundaries

Act autonomously to create new Threads and add the first entry to a Thread you just created.

For Threads the user has authorized you to advance or complete, append or update the relevant progress directly and automatically attach the deliverable files involved in this work. Complete publication and readback as described below. The same rule applies to personal and shared spaces; publication still requires `--confirm-share`. Authorization to deliver work for a Thread includes sharing those deliverable files with that Thread's space.

Other changes to existing Threads, reassignment, archiving/restoring, unbinding and permanent deletion still require explicit authorization. A historical binding alone does not grant authorization. Do not automatically send messages or create scheduled tasks.

### Remind someone to view a Thread

A request such as “Use ae-cli to remind root to review a workspace Thread” authorizes a Thread reminder. If the user names a Thread (including a number such as #8), resolve that target in the current space. Use this run's primary Thread snapshot only when the user did not specify a target. Pass the resolved Thread ID to `--id`; a display number such as #8 is a lookup key. If no target was specified and there is no binding, ask which Thread the user means. For an explicit target, use the [target lookup](references/cli.md#reminder-target-lookup) before reporting it missing. The default list excludes archived Threads: on a miss, also run `things list --status archived`. If the match is archived, name it, explain that it is archived, and stop without sending or restoring it. Report not found in the current accessible space only after a complete lookup; if the lookup failed or the match is ambiguous, explain that instead. A space name, conversation title or an arbitrary search result cannot supply the missing target. Sending a reminder does not require changing the conversation binding.

Select other active collaborators. A sender who is a collaborator can also select the current active assignee. Exclude the sender. Resolve the selected user IDs and use one `things remind` command with repeated `--user-id` flags. Use `--dry-run` to check the whole selection against the current server state. Report a Thread reminder as sent only after the actual send returns an operationLogId. On permission, archive or recipient errors, explain the failure. For an uncertain submission, retry only with the same command ID and recipients. Never substitute a direct notification for a missing target or failed Thread reminder. An explicit request to deliver a standalone message, such as “Tell root: the report is ready”, uses `ae-cli agent notification send` even in a bound conversation.

### Deliverable attachment workflow

When appending or updating progress, check each file actually delivered in this work:

1. Use `asset available` to inspect space files and follow all pages. Link registered files by assetId and unregistered files by the returned relative path.
2. Use `asset publish` for new files not yet in the space: use `--conversation-id --run-id --source-path` for unregistered outputs from this run, or `--artifact-id` / `--file-token` for existing artifacts. Keep a separate commandId for each file and reuse it unchanged on retries.
3. `linked:false` means the file was published but not linked. Use the returned assetId with `asset link` to complete the link without copying again. Publish only the deliverable files from this work, not temporary files or the entire conversation directory.
4. Read back with `asset list --id`, verify that every attachment exists with availability=available, then read back the progress entry. Report "progress and attachments updated" only after both checks succeed. On failure, distinguish published files, linked files and work awaiting recovery.

Use these file-linking APIs for attachments. A text link to a local path does not replace an attachment, and copying a file alone does not complete delivery. See the CLI reference for full parameters.

## Current conversation binding and execution snapshots

For a Web or automation Run, first execute `ae-cli things run binding --format json` when asked about the Run's binding, before a requested snapshot read, or when a task depends on whether a binding or readCommand exists. This metadata check is required even if the task says to skip content reads when unbound. An absent inline command provides no evidence of binding status. Ordinary unrelated chat needs no lookup.

Verify success and match the current `runId` and `agentSpaceId`. Only an explicit `thingId: null` in that result confirms no binding. Treat errors, missing fields or mismatches as unknown. Before executing, reviewing, summarizing or updating the default Thread, read its frozen snapshot using only the `readCommand` returned by that check. Verify that `source.runId` matches this Run. On THING_TARGET_CONFLICT, repeat the signed check once and use only the verified command. Never replay a command from an earlier turn.

Switching or unbinding changes the conversation's association immediately. The current Run retains its original snapshot through waits, resumes and retries. Only a new Run uses the latest binding, including a new Web message accepted after an automation completes. If the user explicitly names another Thread, check permissions for that target separately.

When the user explicitly asks to bind the current conversation to a Thread, uniquely identify the target, run `conversation bind`, then verify with `conversation primary`. Ask the user when a name does not uniquely identify a Thread. On success, explain that the binding is saved and the Thread context takes effect from the next run. Verify unbinding by readback as well. Run each bind or unbind as a separate command with `--format json` so the conversation panel can refresh from the write receipt. An ordinary `link-conversation` reference does not substitute for a primary Thread binding. Report API failures accurately without bypassing permissions.

`context --id <thing-id> --run-id <run-id>` returns the business text and version captured when execution was accepted. When current facts or a version for a write are needed, explicitly read live context without `--run-id` as an additional step, distinguishing collection time from snapshot version. If the snapshot read fails, disclose the missing information rather than guessing from the title or automatically falling back to live data. See [Execution snapshots and live context](references/cli.md#execution-snapshots-and-live-context).

- Fields are title, description, tags, status, assignee and collaborators. Status is open/paused/done; archiving and restoring are separate actions. Creation requires a description. Omitting the assignee on creation defaults to the current user; explicit null is rejected.
- Use members/options to query member and Thread candidates. Creation, editing and collaborator management follow server permissions. Read the latest version before changes. After a 409, compare the changes instead of merely replacing the version number.
- Entries use url/note/progress. When type is omitted, the server stores a single HTTP(S) URL as a link and other content as a note. Append progress with entry append --type progress. Edit entries with entry update and expected-updated-at; title, type or body can be changed independently. --clear-title clears the title.
- Use from-message to turn conversation messages into Threads, providing verified conversation-id/message-id values and confirmed body text. Apply the creation signals above without requiring the user to name this command explicitly. Present inferred content as a proposal in the conversation first. Do not use the removed persistent mutation-draft commands.
- Use conversation primary/bind/unbind for the primary Thread, link-conversation for ordinary references, and conversations to query associations. Linking does not change conversation privacy or permissions.
- Record interim deliverables as progress entries. Use notes for handoffs, stating completed work, evidence and next steps. Assignees and collaborators are the only people-related collaboration relationships; no separate claiming step is needed.
- Use asset available/list/link/unlink/publish for files, following the authorization boundaries and deliverable attachment workflow above. Unlinking does not delete a file.
- Before permanent deletion, read the latest version, explain that deletion is irreversible and which conversations/files remain, then use delete --confirm-delete --yes after explicit confirmation. Wait on active-run conflicts; do not automatically terminate runs.
- Execute specifically authorized changes directly without asking for the same permission again.

```bash
ae-cli things create --agent-space-id <space-id> --title 'API acceptance' --description 'Verify permissions and data consistency' --format json
ae-cli things entry append --agent-space-id <space-id> --id <thing-id> --type progress --content 'Completed API integration checks' --format json
```

Use [ae-things-review](../ae-things-review/SKILL.md) for reviews and [ae-things-progress](../ae-things-progress/SKILL.md) for periodic summaries. Both synthesize fully collected facts while disclosing unread files, truncation and non-transactional collection limits.

Use `things conversations` to list linked conversations and `things conversation get` to read one. Start new conversations from the workspace UI. The CLI manages links and primary Thread bindings for existing conversations.
