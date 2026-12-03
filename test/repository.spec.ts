/*
```gherkin
@DL-175 @DL-186 @Q106
Feature: benchmarks bootstrap (better-effect/benchmarks)
  As a maintainer, I want the project, its rules and its CI in place, so that every later
  benchmark PR runs the same gate and holds only open code.
  The cases read the files of this repository as text and run the pure checks of
  tools/scripts/repository-checks.ts on them and on changed copies. This is repository tooling
  with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  Scenario: [BM-01] package.json is an exact manifest with one preflight (valid)
    Given package.json
    When checkManifest reads it
    Then it returns no problem
    And "private" is true, "type" is "module" and "license" is "MIT"
    And "packageManager" is "pnpm@12.6.0" and "engines.node" is ">=24"
    And "scripts" has "format-check", "lint", "typecheck", "build" and "test"
    And "scripts.check" is "pnpm format-check && pnpm lint && pnpm typecheck && pnpm build && pnpm test"
    And every "devDependencies" version is exact: three numbers joined by dots

  Scenario: [BM-02] AGENTS.md states where the rules are and what code may enter (valid)
    Given AGENTS.md and CLAUDE.md, where a quoted phrase may wrap across lines
    Then AGENTS.md links "https://github.com/better-effect/effect/blob/main/docs/process.md"
    And it links "https://github.com/better-effect/effect/blob/main/docs/architecture/arc42/G8-platform-conventions.md"
    And it says "the preflight is `pnpm check`"
    And it says "PR body starts with `Closes better-effect/effect#<n>`"
    And it states the open-code rule: "only open sample apps and micro-benchmarks" (or
      "open sample apps and micro-benchmarks only"), and in one sentence "never Zephyr" ... "internal code"
    And it says of every "Effect 4 sample" that it is written "against Effect's public API" and
      "never copied from Effect's repository or docs"
    And it has fewer than 200 lines
    And CLAUDE.md is exactly "@AGENTS.md" followed by one newline

  Scenario: [BM-03] the CI workflow passes every check (valid)
    Given .github/workflows/ci.yml, read by section: comment and blank lines are dropped, and keys
      are found by indentation
    When checkWorkflow reads it
    Then it returns no problem
    And these are the checks, each failed one giving one problem "<id>: <message>", in this order:
      | id              | rule                                                                                                                                                                        |
      | triggers        | "on" has only "pull_request" and "push", each with only "branches: [main]"                                                                                                  |
      | permissions     | the top-level "permissions" is exactly "contents: read"                                                                                                                     |
      | job-permissions | no job has its own "permissions"                                                                                                                                            |
      | jobs            | "jobs" holds exactly one job                                                                                                                                                |
      | forbidden       | no "pull_request_target" key, and no non-comment line has the word "secrets"                                                                                                |
      | uses-empty      | the list of "uses" values is not empty                                                                                                                                      |
      | pinned          | every "uses" value ends in "@" and 40 lowercase hex characters                                                                                                              |
      | gate            | in one job "pnpm install --frozen-lockfile" runs before "pnpm check"; the job has no "if", "continue-on-error" or "needs", and neither step has "if" or "continue-on-error" |

  Scenario: [BM-04] the licence is MIT and the README states the open-code rule (valid)
    Given LICENSE and README.md
    Then LICENSE starts with "MIT License"
    And README.md states the open-code rule, in the words of BM-02
    And it points to "AGENTS.md"

  Scenario Outline: [BM-05] checkManifest reports a broken manifest and never throws (invalid and exceptional)
    Given a valid manifest text, for which checkManifest returns no problem
    When this one change is made: <change>
    Then checkManifest does not throw
    And it returns exactly one problem: <problem>

    Examples:
      | change                                    | problem                                                                         |
      | typescript set to "^5.9.3"                | devDependencies.typescript is not an exact version: ^5.9.3                      |
      | scripts.check runs build before typecheck | scripts.check must run format-check, lint, typecheck, build, test in that order |
      | scripts.test removed                      | scripts.test is missing                                                         |
      | the text cut after {"name":               | package.json is not valid JSON                                                  |
      | the text replaced by []                   | package.json must hold a JSON object                                            |

  Scenario Outline: [BM-06] checkWorkflow reports every check a changed workflow breaks (exceptional)
    Given a valid workflow text with one comment line that names secrets, for which checkWorkflow
      returns no problem
    When this one change is made: <change>
    Then the changed text differs from the valid one
    And every problem has the form "<id>: <message>" with a non-empty message
    And the ids of the problems are exactly, in this order: <ids>

    Examples:
      | change                                                        | ids                   |
      | a pull_request_target trigger added under on                  | triggers, forbidden   |
      | checkout pinned to @v7                                        | pinned                |
      | env: { T: ${{ secrets.T }} } added to the job                 | forbidden             |
      | env: { T: ${{ secrets['T'] }} } added to the job              | forbidden             |
      | env: { ALL: ${{ toJSON(secrets) }} } added to the job         | forbidden             |
      | push branches [main] changed to ['**']                        | triggers              |
      | paths: ['src/**'] added under pull_request                    | triggers              |
      | a second job pre with if: false, which the gate job needs     | jobs, gate            |
      | the install step moved after pnpm check                       | gate                  |
      | the job given permissions: write-all                          | job-permissions       |
      | the contents: read line turned into a comment                 | permissions           |
      | the pnpm check step given if: false                           | gate                  |
      | the gate job given if: false                                  | gate                  |
      | the pnpm check step given continue-on-error: true             | gate                  |
      | the gate job given continue-on-error: true                    | gate                  |
```

Unit tests are generated from this BDD description.
*/

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

import { checkManifest, checkWorkflow } from '../tools/scripts/repository-checks.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

const PROCESS_LINK = 'https://github.com/better-effect/effect/blob/main/docs/process.md';
const G8_LINK =
  'https://github.com/better-effect/effect/blob/main/docs/architecture/arc42/G8-platform-conventions.md';
const AGENTS_PHRASES: readonly string[] = [
  PROCESS_LINK,
  G8_LINK,
  'the preflight is `pnpm check`',
  'PR body starts with `Closes better-effect/effect#<n>`',
  'Effect 4 sample',
  "against Effect's public API",
  "never copied from Effect's repository or docs",
];
const AGENTS_LINE_LIMIT = 200;
const ONLY_OPEN_CODE =
  /\bonly open sample apps and micro-benchmarks\b|\bopen sample apps and micro-benchmarks only\b/i;
const NO_INTERNAL_CODE = /\bnever Zephyr\b[^.]*\binternal code\b/i;

const CHECK_SCRIPT = 'pnpm format-check && pnpm lint && pnpm typecheck && pnpm build && pnpm test';
const REORDERED_CHECK_SCRIPT =
  'pnpm format-check && pnpm lint && pnpm build && pnpm typecheck && pnpm test';
const PINNED_FIELDS = {
  private: true,
  type: 'module',
  license: 'MIT',
  packageManager: 'pnpm@12.6.0',
  engines: { node: '>=24' },
} as const;

const MANIFEST = {
  name: 'better-effect-benchmarks',
  ...PINNED_FIELDS,
  scripts: {
    'format-check': 'oxfmt --check .',
    lint: 'oxlint --deny-warnings .',
    typecheck: 'tsc --noEmit',
    build: 'tsc -p tsconfig.build.json',
    test: 'rstest run',
    check: CHECK_SCRIPT,
  },
  devDependencies: { typescript: '5.9.3', oxfmt: '0.77.0' },
};
const VALID_MANIFEST = JSON.stringify(MANIFEST);

const manifestWithScripts = (scripts: Readonly<Record<string, string>>): string =>
  JSON.stringify({ ...MANIFEST, scripts });

const BROKEN_MANIFESTS = [
  {
    change: 'typescript set to "^5.9.3"',
    text: JSON.stringify({
      ...MANIFEST,
      devDependencies: { ...MANIFEST.devDependencies, typescript: '^5.9.3' },
    }),
    problem: 'devDependencies.typescript is not an exact version: ^5.9.3',
  },
  {
    change: 'scripts.check runs build before typecheck',
    text: manifestWithScripts({ ...MANIFEST.scripts, check: REORDERED_CHECK_SCRIPT }),
    problem: 'scripts.check must run format-check, lint, typecheck, build, test in that order',
  },
  {
    change: 'scripts.test removed',
    text: manifestWithScripts(
      Object.fromEntries(Object.entries(MANIFEST.scripts).filter(([name]) => name !== 'test')),
    ),
    problem: 'scripts.test is missing',
  },
  {
    change: 'the text cut after {"name":',
    text: VALID_MANIFEST.slice(0, '{"name":'.length),
    problem: 'package.json is not valid JSON',
  },
  {
    change: 'the text replaced by []',
    text: '[]',
    problem: 'package.json must hold a JSON object',
  },
];

const VALID_WORKFLOW = `name: CI

# This comment names secrets, and comment lines are not read.
on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  check:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1
        with:
          node-version: 24
      - run: pnpm install --frozen-lockfile
      - run: pnpm check
`;

const ON_PULL_REQUEST = '  pull_request:\n    branches: [main]\n';
const JOB_HEAD = '  check:\n';
const RUNS_ON = '    runs-on: ubuntu-24.04\n';
const INSTALL_STEP = '      - run: pnpm install --frozen-lockfile\n';
const CHECK_STEP = '      - run: pnpm check\n';

/** A change that adds lines right after a part of the valid workflow. */
const added = (after: string, lines: string): { readonly from: string; readonly to: string } => ({
  from: after,
  to: `${after}${lines}`,
});

const BROKEN_WORKFLOWS: readonly {
  readonly change: string;
  readonly from: string;
  readonly to: string;
  readonly ids: readonly string[];
}[] = [
  {
    change: 'a pull_request_target trigger added under on',
    ...added('on:\n', '  pull_request_target:\n    branches: [main]\n'),
    ids: ['triggers', 'forbidden'],
  },
  {
    change: 'checkout pinned to @v7',
    from: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    to: 'actions/checkout@v7',
    ids: ['pinned'],
  },
  {
    change: 'env: { T: ${{ secrets.T }} } added to the job',
    ...added(RUNS_ON, '    env: { T: "${{ secrets.T }}" }\n'),
    ids: ['forbidden'],
  },
  {
    change: "env: { T: ${{ secrets['T'] }} } added to the job",
    ...added(RUNS_ON, `    env: { T: "\${{ secrets['T'] }}" }\n`),
    ids: ['forbidden'],
  },
  {
    change: 'env: { ALL: ${{ toJSON(secrets) }} } added to the job',
    ...added(RUNS_ON, '    env: { ALL: "${{ toJSON(secrets) }}" }\n'),
    ids: ['forbidden'],
  },
  {
    change: "push branches [main] changed to ['**']",
    from: '  push:\n    branches: [main]\n',
    to: "  push:\n    branches: ['**']\n",
    ids: ['triggers'],
  },
  {
    change: "paths: ['src/**'] added under pull_request",
    ...added(ON_PULL_REQUEST, "    paths: ['src/**']\n"),
    ids: ['triggers'],
  },
  {
    change: 'a second job pre with if: false, which the gate job needs',
    from: JOB_HEAD,
    to: `  pre:
    if: false
    runs-on: ubuntu-24.04
    steps:
      - run: echo pre
${JOB_HEAD}    needs: pre
`,
    ids: ['jobs', 'gate'],
  },
  {
    change: 'the install step moved after pnpm check',
    from: `${INSTALL_STEP}${CHECK_STEP}`,
    to: `${CHECK_STEP}${INSTALL_STEP}`,
    ids: ['gate'],
  },
  {
    change: 'the job given permissions: write-all',
    ...added(JOB_HEAD, '    permissions: write-all\n'),
    ids: ['job-permissions'],
  },
  {
    change: 'the contents: read line turned into a comment',
    from: '  contents: read\n',
    to: '  # contents: read\n',
    ids: ['permissions'],
  },
  {
    change: 'the pnpm check step given if: false',
    ...added(CHECK_STEP, '        if: false\n'),
    ids: ['gate'],
  },
  {
    change: 'the gate job given if: false',
    ...added(JOB_HEAD, '    if: false\n'),
    ids: ['gate'],
  },
  {
    change: 'the pnpm check step given continue-on-error: true',
    ...added(CHECK_STEP, '        continue-on-error: true\n'),
    ids: ['gate'],
  },
  {
    change: 'the gate job given continue-on-error: true',
    ...added(JOB_HEAD, '    continue-on-error: true\n'),
    ids: ['gate'],
  },
];

const readText = (relative: string): string => readFileSync(path.join(ROOT, relative), 'utf8');

/** A text with every run of white space made one space, so a phrase may wrap across lines. */
const unwrapped = (text: string): string => text.replace(/\s+/g, ' ');

const expectOpenCodeRule = (text: string): void => {
  expect(text).toMatch(ONLY_OPEN_CODE);
  expect(text).toMatch(NO_INTERNAL_CODE);
};

describe('benchmarks bootstrap', () => {
  it('[BM-01] package.json is an exact manifest with one preflight (valid)', () => {
    const text = readText('package.json');

    expect(checkManifest(text)).toEqual([]);

    const manifest: unknown = JSON.parse(text);
    expect(manifest).toMatchObject({ ...PINNED_FIELDS, scripts: { check: CHECK_SCRIPT } });
  });

  it('[BM-02] AGENTS.md states where the rules are and what code may enter (valid)', () => {
    const rules = readText('AGENTS.md');
    const prose = unwrapped(rules);

    for (const phrase of AGENTS_PHRASES) expect(prose).toContain(phrase);
    expectOpenCodeRule(prose);
    expect(rules.trimEnd().split('\n').length).toBeLessThan(AGENTS_LINE_LIMIT);
    expect(readText('CLAUDE.md')).toBe('@AGENTS.md\n');
  });

  it('[BM-03] the CI workflow passes every check (valid)', () => {
    expect(checkWorkflow(readText('.github/workflows/ci.yml'))).toEqual([]);
  });

  it('[BM-04] the licence is MIT and the README states the open-code rule (valid)', () => {
    expect(readText('LICENSE').startsWith('MIT License')).toBe(true);

    const readme = unwrapped(readText('README.md'));
    expectOpenCodeRule(readme);
    expect(readme).toContain('AGENTS.md');
  });

  it.each(BROKEN_MANIFESTS)(
    '[BM-05] checkManifest reports a broken manifest and never throws: $change',
    ({ text, problem }) => {
      expect(checkManifest(VALID_MANIFEST)).toEqual([]);

      expect(() => checkManifest(text)).not.toThrow();
      expect(checkManifest(text)).toEqual([problem]);
    },
  );

  it.each(BROKEN_WORKFLOWS)(
    '[BM-06] checkWorkflow reports every check a changed workflow breaks: $change',
    ({ from, to, ids }) => {
      const changed = VALID_WORKFLOW.replace(from, () => to);

      expect(changed).not.toBe(VALID_WORKFLOW);
      expect(checkWorkflow(VALID_WORKFLOW)).toEqual([]);

      const problems = checkWorkflow(changed);
      for (const problem of problems) expect(problem).toMatch(/^[a-z-]+: \S/);
      expect(problems.map((problem) => problem.slice(0, problem.indexOf(':')))).toEqual(ids);
    },
  );
});
