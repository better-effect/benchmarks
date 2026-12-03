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
