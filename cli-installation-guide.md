# AE CLI Installation Guide

Run this command once to install AE CLI and its matching global Skills. You can run it in a terminal or ask an AI Agent to run it.

```bash
npx @thinkingai/ae-cli@latest install
```

The installer detects supported clients automatically. Add any of these optional flags to the same command as needed.

- `--format json` prints the installation report as JSON for scripts. It only changes the output format. You don't need to run the installer twice.
- `--host <AE_HOST>` checks your sign-in status for the specified AE environment after installation.
- `--dry-run` previews the plan without installing anything.

## Use your own Skills

The recommended default installs the CLI and its matching Skills. If you maintain your own Skills, add `--skip-skills` to `install` or `update`.

```bash
npx @thinkingai/ae-cli@latest install --skip-skills
ae-cli update --skip-skills
```

After the command succeeds, the choice is saved for your local OS user and applies across AE environments and accounts. Later installs, manual updates, and automatic CLI version changes in the public distribution honor it. Login, account and environment changes, and configuration refreshes still work. These flows skip bundled Skill installation, updates, and cleanup, keeping existing local Skills in place.

To restore official Skill management, add `--with-skills` to `install` or `update`. The command synchronizes bundled Skills before clearing the saved CLI-only preference.

```bash
ae-cli install --with-skills
ae-cli update --with-skills
```

If the installed CLI already matches the target version, `update` can verify and reuse it while applying the chosen preference. Use only one of `--skip-skills` and `--with-skills` per command. `--dry-run` previews the operation and leaves the saved preference unchanged.

## Requirements and global Skills

Node.js 20 or later, npm, and npx must be available. The installer does not change the default Node version, use sudo, or modify project dependencies. macOS, Linux, and native Windows are supported. On Windows, use PowerShell or Command Prompt; WSL is optional. Global Skills are installed under the current user's home directory on each platform.

The running package determines the exact CLI version to install. The global executable is verified with `ae-cli --version`; PATH problems include the verified absolute path. Local npm links are protected by a small guard. Other installation conflicts use normal npm errors; the installer does not migrate existing installations.

The pinned Skills tool resolves supported global client directories, including the shared `~/.agents/skills` directory. AE does not maintain a separate client path table. A client that only reads its own directory may need the same install command run again after that client is installed. Project-only clients, unknown clients, remote/cloud clients, and manually imported Skills are outside automatic global synchronization. Overlapping source directories and unverified links are protected rather than replaced.

The external tool is pinned to `skills@1.5.12` to preserve Node 20 support and skip copying a Skill onto its own source directory. The installer does not maintain its own Agent catalog, ask users to select clients, or select clients based on the invoking AI. Unrelated user Skills are retained.

## Verification and output

The verified target CLI package's complete `skills/` directory defines the expected contents, including for historical packages without an installer or generated manifest. The synchronizer uses this source for installation and restoration. Missing or invalid package sources, modified copies, ownership conflicts, and tool failures are reported; they do not trigger an unrestricted remote installation retry. `skills.attempts` retains the attempted source and failure details.

Verification parses YAML/frontmatter and compares expected files in the shared global directory with the target package. Merely finding a directory, an `ae-*` name, or an exit code of zero is insufficient. Failures reported by the pinned tool for supported clients are also treated as failures, even when shared files exist.

- Complete verification: `ok: true`.
- Partial installation: `ok: false`, preserving the CLI result and listing failed Skills and reasons.
- Unrelated PromptScript/Eve project-only diagnostics and their failure summary are handled internally and not displayed as user warnings after verification succeeds.
- YAML errors, missing or stale files, supported-client installation errors, CLI version mismatch, and unsuccessful processes remain failures.

`--format json` emits one report on stdout. Progress goes to stderr; raw subprocess logs are not forwarded. Reports include `ok`, `dry_run`, `cli.package/version/path/verified`, `skills.directory/expected_count/installed_count/missing/source/version/failures/attempts`, `auth.host/authenticated`, and `next_steps`. Counts refer to unique Skills in the global directory. Use `--format table` for a human summary. Dry runs make no subprocess calls or installation/configuration writes.

`install --dry-run --format json` returns that report directly, with a root-level `commands` array. `update --dry-run --format json` keeps the command envelope (`ok` and `data`); its `data` includes `action`, `dryRun`, `target`, optional `host`, `commands`, and `skillsSources`.

For a CLI-only operation, the dry-run plan lists only the CLI installation command. The installation report sets `skills.status` to `"skipped"` and `skills.source` to `null`. The update plan has an empty `data.skillsSources` array. After the update, `data.skillsSource` is `null` and `data.installation` contains the installation report.

With `--with-skills`, the plan includes the CLI package installation and a diagnostic `node … install --with-skills` entry for Skill restoration.

Each `commands` array describes the current installation plan; `skillsSources` lists the current source choices. Array lengths and contents can change with the installer. Automation should run the complete `install` or `update` command, check its exit code and `ok`, and inspect the installation report. Do not depend on fixed array indexes or execute individual entries as a replacement for the installer.

The managed synchronizer uses the verified package source. Replaying historical GitHub fallback or `skills add --copy` commands would bypass business selection and copy protection.

## Host and login

`--host` is optional. The installer delegates status checks to `auth status`. A verified installation can succeed while the CLI is signed out.

Use the following flow to sign in or when the `CREDENTIAL_STORE_UNREADABLE` hint directs you to reauthorize. Follow the hint first if it reports a directory access problem or a credential write in progress.

```bash
ae-cli auth login --host <AE_HOST> --no-wait
```

Show the returned `verification_url` to the user. After browser authorization:

```bash
ae-cli auth login --host <AE_HOST> --device-code <DEVICE_CODE>
ae-cli auth status --host <AE_HOST>
```

Ordinary login obtains a CLI token after browser authorization and validates it when the server supports validation. Before saving the new credentials, it backs up unreadable files for that host in a private directory under `~/.ae-cli/secure-tokens/`. Cancelled or failed authorization preserves the original files. `CLI_CREDENTIAL_SAVE_FAILED` means authorization completed and the local save failed. Address the local issue in the hint and retry login. Keep token values private.

## Business selection after login

With official Skill management enabled, first installation without confirmed business state installs all bundled Skills. After successful login, `config refresh`, an account switch, or an active-environment switch, config determines the optional business selection. Analysis and foundation Skills remain available. Explicitly disabling a business removes its CLI-managed copies, including copies with local edits. Enabled businesses are restored from the package. Unknown states preserve existing copies. Installation, update, and automatic version synchronization reuse this selection, so an upgrade does not restore disabled Skills.

```bash
ae-cli config refresh
ae-cli config show
```

The global selection follows one active local environment. An explicit `--host` refresh reads that environment's config without changing global Skills, even when its URL matches the active host. External-token and sandbox invocations do not manage local global Skills. Failed config or Skill synchronization does not revoke successful authentication. Partial synchronization reports protected or failed paths; resolve the reported conflict and retry. Existing copies are adopted once only when they exactly match a known package source. No regular backup is needed because the CLI package retains the complete resources.

Older Skills installations may have created client links to the shared global directory. The synchronizer migrates an existing same-name link only when its destination is a managed shared Skill whose contents still match both its ownership record and the installed package. A confirmed disabled business removes the verified links before its shared copy; an enabled business replaces them with managed copies. Unknown business states leave links unchanged. Custom targets, modified shared contents, and links to package sources remain protected.

Start a new Agent session after synchronization. Descriptions already loaded into a conversation cannot be withdrawn.

## Host-compatible upgrades and downgrades

```bash
ae-cli update --host <AE_HOST>
ae-cli update --target 6.0.40 --dry-run
```

The target is the exact `aeCliVersion` returned by the host, not npm latest or the cluster's general product version. By default, CLI and Skills follow that target together. Existing automatic synchronization eligibility, locking, retry limits, and pending-Skills recovery are retained. Automatic changes apply only to the public distribution, after login and during normal commands; help, version, auth, config, install, update, CI, and configured sandbox/skip modes do not initiate automatic synchronization.

Host checks are cached for up to 24 hours. A cluster upgrade is discovered on a later eligible command after refresh, not by a background updater. Explicit `ae-cli update --host <AE_HOST>` queries immediately. A successful automatic switch asks the caller to rerun the original command.

For example, a CLI with this installer can switch from 6.0.50 to an older 6.0.40 package using that package's bundled Skills. After the switch, the installed 6.0.40 CLI runs future updates with its own historical code; new validation and diagnostic handling do not survive the downgrade. The published 6.0.40 already has automatic upgrade/downgrade support, but invokes an unpinned Skills tool and does not perform this installer's complete verification. Successful version selection does not guarantee historical Skills tooling will work in every Node/network environment.

An installer that supports CLI-only updates can preserve local Skills while installing an older target. If the installed target predates the preference, its later commands can manage Skills under that version’s rules.

To use the newer installer while still respecting the current host version, including to repair an older updater's failed Skills step:

```bash
npx @thinkingai/ae-cli@latest update --host <AE_HOST>
```

The newer command orchestrates the work; the installed target remains the host-required version. Required package versions must be published and accessible. Global CLI installation follows one target at a time; switching between differently versioned hosts can switch that installation again.

## Advanced manual troubleshooting

Prefer the unified installer. For a specific client or source diagnosis, advanced users can still invoke the external Skills tool directly:

```bash
npx -y skills@1.5.12 add <INSTALLED_CLI_SKILLS_PATH> -g -y --agent codex
npx -y skills@1.5.12 list -g --json
```

Raw manual-tool output is not the AE installer's final result. Do not infer completeness from the list alone, delete unrelated Skills, or overwrite a source link to resolve a conflict.

## AI installation prompt

> Install AE CLI and its matching Skills globally. Check Node.js 20+, npm, and npx without changing my default Node version. Run `npx @thinkingai/ae-cli@latest install --with-skills --format json`, adding `--host <AE_HOST>` only if I supplied a host. No Agent selection is needed. Judge success by the installer's final `ok`, CLI verification, and global Skills verification. The installer handles unrelated project-only client diagnostics internally. If installation fails, report the named Skills and reasons; do not hide YAML errors, missing files, or actual installation failures. Do not modify project files, delete unrelated Skills, use sudo, overwrite an npm source link, or print/copy/save tokens. After successful installation, guide me through device-code login if needed and wait for browser authorization. Then use `ae-cli update --host <AE_HOST>` to match the environment. If an older CLI cannot finish its update, use `npx @thinkingai/ae-cli@latest update --host <AE_HOST>` to retain exact host-version selection. Report the installed version, global Skills directory, verified Skill count, and authentication status.
