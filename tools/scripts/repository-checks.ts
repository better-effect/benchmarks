/** Body of every function that has no implementation yet. */
const notImplemented = (): never => {
  throw new Error('not implemented');
};

/** The problems of a `package.json` text, one string for each broken rule. Never throws. */
export const checkManifest: (text: string) => readonly string[] = () => notImplemented();

/** The problems of a CI workflow text, one `<id>: <message>` string for each failed check. */
export const checkWorkflow: (text: string) => readonly string[] = () => notImplemented();
