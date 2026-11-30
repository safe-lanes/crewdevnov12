// Legacy acceptance reports are buffered, not written at fixed success paths.
// The central collector flushes these only for a failed test and discards them
// for a passing test. No filesystem or browser storage is shared between tests.
const artifacts: Array<{ name: string; content: string }> = [];
export async function writeBrowserArtifact(name: string, content: string): Promise<void> {
  artifacts.push({ name, content });
}
export function takeBrowserArtifacts() {
  return artifacts.splice(0);
}
