#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const args = new Set(process.argv.slice(2));

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { stdio: 'inherit' });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function collectGitFiles(commandArgs) {
  const result = spawnSync('git', commandArgs, { encoding: 'utf8' });
  if (result.status !== 0) {
    return [];
  }
  return result.stdout.split('\n').map((line) => line.trim()).filter(Boolean);
}

function changedFiles() {
  return [...new Set([
    ...collectGitFiles(['diff', '--name-only', 'HEAD']),
    ...collectGitFiles(['ls-files', '--others', '--exclude-standard'])
  ])];
}

function needs(files, patterns) {
  return files.some((file) => patterns.some((pattern) => pattern.test(file)));
}

function tasksFor(files) {
  const tasks = [
    ['npm', ['run', 'build']],
    ['npm', ['test']]
  ];

  if (needs(files, [/^(AGENTS|CLAUDE)\.md$/])) {
    tasks.push(['npm', ['run', 'check:agents-docs']]);
  }

  if (needs(files, [/^src\/core\/(source-logged-fetch|sandbox-runtime|internal-call-source|capability-api|mcp)\.ts$/, /^src\/commands\/te-dataops\/shared\.ts$/, /^tests\/(source-logged-fetch|cli-agent-context-transports)\.test\.ts$/])) {
    tasks.push(['npm', ['run', 'verify:cli-source-logging']]);
  }

  if (needs(files, [/^src\/core\/json-utils\.ts$/, /^tests\/json-utils\.test\.ts$/])) {
    tasks.push(['npm', ['run', 'verify:json-utils']]);
  }

  if (needs(files, [/^src\/commands\/te-analysis\//, /^skills\/ae-analysis\//, /^docs\/te-analysis\//, /^scripts\/verify-te-analysis/])) {
    tasks.push(
      ['npm', ['run', 'verify:analysis-tools']],
      ['npm', ['run', 'verify:analysis-skill']],
      ['npm', ['run', 'verify:analysis-agent-contract']],
      ['npm', ['run', 'verify:analysis-system']],
      ['npm', ['run', 'verify:analysis-four-modules']],
      ['npm', ['run', 'verify:analysis-cluster-routing']],
      ['npm', ['run', 'verify:analysis-common-tools']]
    );
  }

  if (needs(files, [
    /^src\/commands\/capability\//,
    /^tests\/cross-source-config-command\.test\.ts$/,
    /^skills\/ae-analysis\/references\/cross_source_config\.md$/,
    /^src\/core\/(capability-api|analysis-async-artifact)\.ts$/,
    /^src\/commands\/te-analysis\/(input-file|run)\//,
    /^src\/framework\/output\.ts$/,
  ])) {
    tasks.push(['npm', ['run', 'verify:cross-source-config']]);
  }

  if (needs(files, [/^src\/commands\/te-community\//, /^skills\/ae-community\//, /^test\/community-capability-routing\.test\.mjs$/])) {
    tasks.push(['npm', ['run', 'verify:community-capability']]);
  }

  if (needs(files, [
    /^src\/commands\/te-community\/data\//,
    /^src\/core\/(community-report-client|errors|logger)\.ts$/,
    /^src\/framework\/(types|runner|output|register)\.ts$/,
    /^skills\/ae-community\/(SKILL\.md|references\/community-data-report\.md)$/,
    /^(test|tests)\/community-(data-)?report-/,
    /^docs\/capability-command-admission\.md$/,
    /^(AGENTS|CLAUDE)\.md$/,
  ])) {
    tasks.push(['npm', ['run', 'verify:community-report']]);
  }

  if (needs(files, [
    /^src\/commands\/automation\//,
    /^skills\/ae-automation\//,
    /^tests\/automation-command\.test\.ts$/,
  ])) {
    tasks.push(['npm', ['run', 'verify:automation']]);
  }
  if (needs(files, [/^src\/commands\/(te-)?team\//, /^skills\/ae-team\//, /^tests\/team-run-watch\.test\.ts$/, /^scripts\/verify-te-team-tools\.mjs$/])) {
    tasks.push(['npm', ['run', 'verify:team-tools']]);
  }
  if (needs(files, [/^src\/commands\/agent\//, /^scripts\/verify-agent-tools\.mjs$/])) {
    tasks.push(['npm', ['run', 'verify:agent-tools']]);
  }
  if (needs(files, [
    /^src\/commands\/context\//,
    /^skills\/ae-current-context\//,
    /^tests\/current-page-context-command\.test\.ts$/,
  ])) {
    tasks.push(['npm', ['run', 'verify:current-context']]);
  }
  if (needs(files, [/tracking/i, /^test\/tracking-/])) {
    tasks.push(['npm', ['run', 'verify:tracking-tools']]);
  }
  if (needs(files, [/data-integration/i, /local-data/i])) {
    tasks.push(['npm', ['run', 'verify:tracking-tools']]);
  }
  if (needs(files, [/self-check/i])) {
    tasks.push(['npm', ['run', 'verify:self-check-overlay']]);
  }
  if (needs(files, [/install/i, /version-sync/i, /version-compat/i, /^src\/commands\/update\.ts$/])) {
    tasks.push(['npm', ['run', 'verify:install']], ['npm', ['run', 'verify:version-sync']], ['npm', ['run', 'verify:update-check']]);
  }
  if (needs(files, [/update-check/i])) {
    tasks.push(['npm', ['run', 'verify:update-check']]);
  }
  if (needs(files, [/^test\/config-commands\.test\.mjs$/, /^src\/commands\/config\//])) {
    tasks.push(['npm', ['run', 'verify:config']]);
  }
  if (needs(files, [/^src\/commands\/te-engage\//, /^skills\/ae-engage\//, /^test\/engage\/engage-(capability-command|skill-capability)\.test\.mjs$/])) {
    tasks.push(['npm', ['run', 'verify:engage-capability']]);
  }

  const seen = new Set();
  return tasks.filter((task) => {
    const key = task.join(' ');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function formatTask([command, commandArgs]) {
  return [command, ...commandArgs].join(' ');
}

if (args.has('--help')) {
  console.log('Usage: npm run qa-changed [-- --list]');
  console.log('Runs build, smoke test, and changed-domain verify scripts.');
  process.exit(0);
}

const files = changedFiles();
const tasks = tasksFor(files);

if (args.has('--list')) {
  console.log(tasks.map(formatTask).join('\n'));
  process.exit(0);
}

for (const task of tasks) {
  run(task[0], task[1]);
}
