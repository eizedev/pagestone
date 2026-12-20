// The jobs and steps of a GitHub Actions workflow, read as text for the repository's tests of
// the workflows (workflows.test.ts, supply-chain.test.ts). A job is the lines below its key, a
// step the lines from its `- ` to the next step at its indent; comments are left out of both.

/** A file's lines without their comments. */
const uncommented = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .map((line) => line.replace(/\s+#\s.*$/, ""))
    .join("\n");

/** The jobs of a workflow by name, each as the lines below its key, comments left out. */
export function jobs(workflow: string): Map<string, string> {
  const found = new Map<string, string>();
  const body = workflow.split(/^jobs:\n/m)[1] ?? "";
  for (const part of body.split(/^(?= {2}[\w-]+:\s*$)/m)) {
    const [, name = ""] = /^ {2}([\w-]+):/.exec(part) ?? [];
    if (name) found.set(name, uncommented(part));
  }
  return found;
}

/** The steps of `text`, a job or an action, that use `action`, each as its lines. */
export function stepsUsing(text: string, action: string): string[] {
  const lines = uncommented(text).split("\n");
  const found: string[] = [];
  lines.forEach((line, index) => {
    if (!new RegExp(`^\\s*(?:-\\s+)?uses:\\s*${action.replaceAll(".", "\\.")}\\s*$`).test(line))
      return;
    let start = index;
    while (start > 0 && !/^\s*- /.test(lines[start] ?? "")) start -= 1;
    const indent = /^(\s*)- /.exec(lines[start] ?? "")?.[1]?.length ?? 0;
    let end = index + 1;
    while (end < lines.length) {
      const next = lines[end] ?? "";
      const own = /^(\s*)\S/.exec(next)?.[1]?.length;
      if (own !== undefined && own <= indent) break;
      end += 1;
    }
    found.push(lines.slice(start, end).join("\n"));
  });
  return found;
}
