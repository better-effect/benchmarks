/** The scripts of the preflight, in the order `scripts.check` runs them. */
export const GATE_SCRIPTS: readonly string[] = [
  'format-check',
  'lint',
  'typecheck',
  'build',
  'test',
];

/** The `package.json` fields this repository holds exactly, as a dotted path and its value. */
export const PINNED_FIELDS: readonly (readonly [string, string | boolean])[] = [
  ['private', true],
  ['type', 'module'],
  ['license', 'MIT'],
  ['packageManager', 'pnpm@12.6.0'],
  ['engines.node', '>=24'],
];

const CHECK_SCRIPT = GATE_SCRIPTS.map((name) => `pnpm ${name}`).join(' && ');
const EXACT_VERSION = /^\d+\.\d+\.\d+$/;

const TRIGGERS: readonly string[] = ['pull_request', 'push'];
const GATE_BRANCHES = '[main]';
const TOP_PERMISSIONS = 'contents: read';
const FORBIDDEN = /\b(?:pull_request_target|secrets)\b/;
/** An action reference that ends in a full commit SHA. */
const PINNED = /^\S+@[0-9a-f]{40}$/;
/** The first line of a step that is a block mapping: a key and its colon. */
const BLOCK_KEY = /^\s*(["']?)[\w-]+\1\s*:(?:\s|$)/;
const INSTALL_COMMAND = 'pnpm install --frozen-lockfile';
const CHECK_COMMAND = 'pnpm check';
const STEP_BLOCKERS: readonly string[] = ['if', 'continue-on-error'];
const JOB_BLOCKERS: readonly string[] = [...STEP_BLOCKERS, 'needs'];
const LIST_ITEM = /^\s*-(?:\s|$)/;

type JsonObject = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const objectOf = (value: unknown): JsonObject => (isObject(value) ? value : {});

const valueAt = (manifest: JsonObject, dotted: string): unknown =>
  dotted.split('.').reduce<unknown>((value, key) => objectOf(value)[key], manifest);

/** A value as a problem text names it. It never walks into an object, so it cannot throw. */
const shown = (value: unknown): string =>
  typeof value === 'object' && value !== null ? 'an object or a list' : String(value);

const pinnedFieldProblems = (manifest: JsonObject): readonly string[] =>
  PINNED_FIELDS.filter(([field, expected]) => valueAt(manifest, field) !== expected).map(
    ([field, expected]) =>
      `${field} must be ${String(expected)}, found ${shown(valueAt(manifest, field))}`,
  );

const scriptProblems = (manifest: JsonObject): readonly string[] => {
  const scripts = objectOf(manifest['scripts']);
  const missing = GATE_SCRIPTS.filter((name) => typeof scripts[name] !== 'string').map(
    (name) => `scripts.${name} is missing`,
  );
  if (scripts['check'] === CHECK_SCRIPT) return missing;
  return [...missing, `scripts.check must run ${GATE_SCRIPTS.join(', ')} in that order`];
};

const isExactVersion = (version: unknown): boolean =>
  typeof version === 'string' && EXACT_VERSION.test(version);

const dependencyProblems = (manifest: JsonObject): readonly string[] => {
  const declared = manifest['devDependencies'] ?? {};
  if (!isObject(declared)) return ['devDependencies must be an object of exact versions'];
  return Object.entries(declared)
    .filter(([, version]) => !isExactVersion(version))
    .map(([name, version]) => `devDependencies.${name} is not an exact version: ${shown(version)}`);
};

const parseJson = (text: string): { readonly value: unknown } | undefined => {
  try {
    const value: unknown = JSON.parse(text);
    return { value };
  } catch {
    return undefined;
  }
};

/** The problems of a `package.json` text, one string for each broken rule. Never throws. */
export const checkManifest: (text: string) => readonly string[] = (text) => {
  const parsed = parseJson(text);
  if (parsed === undefined) return ['package.json is not valid JSON'];
  const manifest = parsed.value;
  if (!isObject(manifest)) return ['package.json must hold a JSON object'];
  return [
    ...pinnedFieldProblems(manifest),
    ...scriptProblems(manifest),
    ...dependencyProblems(manifest),
  ];
};

interface Entry {
  /** The text after the colon, without a trailing comment. */
  readonly value: string;
  /** The lines indented deeper than the key. */
  readonly nested: readonly string[];
}

interface Job {
  readonly name: string;
  readonly body: readonly string[];
}

interface Workflow {
  readonly lines: readonly string[];
  readonly jobs: readonly Job[];
}

interface WorkflowCheck {
  readonly id: string;
  /** The message of the failed check, or `undefined` when the workflow passes it. */
  readonly problem: (workflow: Workflow) => string | undefined;
}

// There is no YAML dependency, so the workflow is read by indentation. A form this reader does not
// know leaves a section empty, and the check on that section then fails.
const yamlLines = (text: string): readonly string[] =>
  text.split(/\r?\n/).filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));

const indentOf = (line: string): number => line.length - line.trimStart().length;

const shallowest = (lines: readonly string[]): number => Math.min(...lines.map(indentOf));

const withoutComment = (text: string): string => text.replace(/\s+#.*$/, '').trim();

const unquoted = (text: string): string => text.replace(/^(['"])(.*)\1$/, '$2');

const keyOf = (line: string): string => unquoted((line.split(':')[0] ?? '').trim());

const ownKeys = (lines: readonly string[]): readonly string[] => {
  const depth = shallowest(lines);
  return lines.filter((line) => indentOf(line) === depth).map(keyOf);
};

const entry = (lines: readonly string[], key: string): Entry | undefined => {
  const depth = shallowest(lines);
  const start = lines.findIndex((line) => indentOf(line) === depth && keyOf(line) === key);
  const head = lines[start];
  if (head === undefined) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => indentOf(line) <= depth);
  return {
    value: withoutComment(head.slice(head.indexOf(':') + 1)),
    nested: end === -1 ? rest : rest.slice(0, end),
  };
};

const under = (lines: readonly string[], key: string): readonly string[] =>
  entry(lines, key)?.nested ?? [];

/** A section as a problem text names it, on one line. */
const written = (found: Entry | undefined): string => {
  if (found === undefined) return 'nothing';
  return [found.value, ...found.nested.map((line) => line.trim())].join(' ').trim() || 'nothing';
};

/** The steps of a list, each as the lines of a mapping: the list marker becomes indentation. */
const stepChunks = (lines: readonly string[]): readonly (readonly string[])[] => {
  const depth = shallowest(lines);
  const chunks: string[][] = [];
  for (const line of lines) {
    if (indentOf(line) === depth && LIST_ITEM.test(line)) {
      const head = line.replace('-', ' ');
      chunks.push(head.trim() === '' ? [] : [head]);
    } else {
      chunks.at(-1)?.push(line);
    }
  }
  return chunks;
};

const stepsOf = ({ body }: Job): readonly (readonly string[])[] => stepChunks(under(body, 'steps'));

/** The inline script of a step. A script that goes on over more lines is no exact command. */
const runOf = (step: readonly string[]): string => {
  const found = entry(step, 'run');
  return found?.nested.length === 0 ? unquoted(found.value) : '';
};

const hasAnyKey = (lines: readonly string[], keys: readonly string[]): boolean =>
  ownKeys(lines).some((key) => keys.includes(key));

const readWorkflow = (text: string): Workflow => {
  const lines = yamlLines(text);
  const jobs = under(lines, 'jobs');
  return { lines, jobs: ownKeys(jobs).map((name) => ({ name, body: under(jobs, name) })) };
};

const isMainOnly = (on: readonly string[], event: string): boolean => {
  const filters = under(on, event);
  const branches = entry(filters, 'branches');
  return (
    ownKeys(filters).join() === 'branches' &&
    branches?.value === GATE_BRANCHES &&
    branches.nested.length === 0
  );
};

const triggersProblem = ({ lines }: Workflow): string | undefined => {
  const on = under(lines, 'on');
  const passes =
    ownKeys(on).toSorted().join() === TRIGGERS.join() &&
    TRIGGERS.every((event) => isMainOnly(on, event));
  if (passes) return undefined;
  const expected = `${TRIGGERS.join(' and ')}, each with only branches: ${GATE_BRANCHES}`;
  return `on must hold only ${expected}, found: ${written(entry(lines, 'on'))}`;
};

const permissionsProblem = ({ lines }: Workflow): string | undefined => {
  const found = entry(lines, 'permissions');
  const passes =
    found?.value === '' && found.nested.map(withoutComment).join('\n') === TOP_PERMISSIONS;
  return passes
    ? undefined
    : `the top-level permissions must be exactly ${TOP_PERMISSIONS}, found: ${written(found)}`;
};

const jobPermissionsProblem = ({ jobs }: Workflow): string | undefined => {
  const names = jobs.filter(({ body }) => ownKeys(body).includes('permissions'));
  if (names.length === 0) return undefined;
  const listed = names.map(({ name }) => name).join(', ');
  return `remove permissions from job ${listed}, so that the top-level ${TOP_PERMISSIONS} applies`;
};

const jobsProblem = ({ jobs }: Workflow): string | undefined => {
  if (jobs.length === 1) return undefined;
  const listed = jobs.map(({ name }) => name).join(', ') || 'none';
  return `jobs must hold exactly one job, found: ${listed}`;
};

const forbiddenProblem = ({ lines }: Workflow): string | undefined => {
  const offending = lines.filter((line) => FORBIDDEN.test(line)).map((line) => line.trim());
  if (offending.length === 0) return undefined;
  return `remove pull_request_target and the secrets context from: ${offending.join(' | ')}`;
};

/** The action reference that a job or a step mapping names with its own `uses` key. */
const referenceOf = (mapping: readonly string[]): readonly string[] => {
  const found = entry(mapping, 'uses');
  return found === undefined ? [] : [unquoted(written(found))];
};

/** The action references of the workflow. Text inside a value, such as a script, is none. */
const usesOf = ({ jobs }: Workflow): readonly string[] =>
  jobs.flatMap((job) => [job.body, ...stepsOf(job)].flatMap(referenceOf));

/** The steps written in a form whose keys this reader cannot see, such as a flow mapping. */
const unreadStepsOf = ({ jobs }: Workflow): readonly string[] =>
  jobs
    .flatMap(stepsOf)
    .filter(([head]) => head !== undefined && !BLOCK_KEY.test(head))
    .map((step) => step.map((line) => line.trim()).join(' '));

const usesEmptyProblem = (workflow: Workflow): string | undefined =>
  usesOf(workflow).length > 0
    ? undefined
    : 'no uses: value was found, add the checkout and setup steps pinned to a commit SHA';

const pinnedProblem = (workflow: Workflow): string | undefined => {
  const loose = usesOf(workflow)
    .filter((value) => !PINNED.test(value))
    .map((value) => `uses: is not pinned to a commit SHA: ${value}`);
  const unread = unreadStepsOf(workflow).map(
    (step) => `uses: cannot be checked, write this step as a block mapping: ${step}`,
  );
  const faults = [...loose, ...unread];
  return faults.length === 0 ? undefined : faults.join('; ');
};

/** Whether a job always runs both commands, in order, and fails the run when one of them fails. */
const enforcesGate = (job: Job): boolean => {
  if (hasAnyKey(job.body, JOB_BLOCKERS)) return false;
  const runs = stepsOf(job).map((step) => (hasAnyKey(step, STEP_BLOCKERS) ? '' : runOf(step)));
  const install = runs.indexOf(INSTALL_COMMAND);
  return install !== -1 && runs.indexOf(CHECK_COMMAND, install + 1) !== -1;
};

const gateProblem = ({ jobs }: Workflow): string | undefined =>
  jobs.some(enforcesGate)
    ? undefined
    : `one job without ${JOB_BLOCKERS.join(', ')} must run "${INSTALL_COMMAND}" and then ` +
      `"${CHECK_COMMAND}", in steps without ${STEP_BLOCKERS.join(', ')}`;

const WORKFLOW_CHECKS: readonly WorkflowCheck[] = [
  { id: 'triggers', problem: triggersProblem },
  { id: 'permissions', problem: permissionsProblem },
  { id: 'job-permissions', problem: jobPermissionsProblem },
  { id: 'jobs', problem: jobsProblem },
  { id: 'forbidden', problem: forbiddenProblem },
  { id: 'uses-empty', problem: usesEmptyProblem },
  { id: 'pinned', problem: pinnedProblem },
  { id: 'gate', problem: gateProblem },
];

/** The problems of a CI workflow text, one `<id>: <message>` string for each failed check. */
export const checkWorkflow: (text: string) => readonly string[] = (text) => {
  const workflow = readWorkflow(text);
  return WORKFLOW_CHECKS.flatMap(({ id, problem }) => {
    const message = problem(workflow);
    return message === undefined ? [] : [`${id}: ${message}`];
  });
};
