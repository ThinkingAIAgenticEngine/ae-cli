# Automation commands

| Command                         | Purpose              | Risk            |
| ------------------------------- | -------------------- | --------------- |
| `ae-cli automation list`        | Automation lifecycle | read            |
| `ae-cli automation get`         | Automation lifecycle | read            |
| `ae-cli automation create`      | Automation lifecycle | write           |
| `ae-cli automation update`      | Automation lifecycle | write           |
| `ae-cli automation enable`      | Automation lifecycle | write           |
| `ae-cli automation disable`     | Automation lifecycle | write           |
| `ae-cli automation delete`      | Automation lifecycle | high-risk-write |
| `ae-cli automation run`         | Manual run or webhook event with a task detail path and event receipt | write           |
| `ae-cli automation runs list`   | Automation lifecycle | read            |
| `ae-cli automation runs get`    | Automation lifecycle | read            |
| `ae-cli automation runs stop`   | Automation lifecycle | high-risk-write |
| `ae-cli automation runs retry`  | Automation lifecycle | write           |
| `ae-cli automation runs result` | Automation lifecycle | read            |

| Webhook command | Purpose | Risk |
| --- | --- | --- |
| `ae-cli automation webhook get` | Read masked configuration and permissions | read |
| `ae-cli automation webhook credential` | Explicit privileged secret access | read |
| `ae-cli automation webhook update` | Update settings at an observed auth revision | high-risk-write |
| `ae-cli automation webhook rotate` | Rotate credentials at observed versions | high-risk-write |
| `ae-cli automation events get` | Look up one event by its receipt ID and read its linked Run | read |
| `ae-cli automation events cancel` | Cancel one event waiting for a Run | high-risk-write |
