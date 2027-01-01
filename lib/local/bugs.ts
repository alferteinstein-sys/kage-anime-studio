import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

/** One bug report sent from the app by a person using it. */
export interface BugReport {
  id: string;
  /** What the person says went wrong, in their own words. */
  text: string;
  /** Optional way to reach them. */
  contact?: string;
  /** The page they sent it from. */
  page?: string;
  /** True once the report has been dealt with. */
  fixed: boolean;
  createdAt: string;
}

const dataDir = () => path.join(process.cwd(), ".data");
const bugFile = () => path.join(dataDir(), "bugs.json");

export async function listBugs(): Promise<BugReport[]> {
  try {
    const raw = await readFile(bugFile(), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is BugReport => Boolean(item) && typeof (item as BugReport).id === "string");
  } catch {
    return [];
  }
}

async function saveBugs(bugs: BugReport[]): Promise<void> {
  await mkdir(dataDir(), { recursive: true });
  const tmp = `${bugFile()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(bugs, null, 2), "utf8");
  await rename(tmp, bugFile());
}

/** Saves a new bug report. The text must already be checked and trimmed. */
export async function addBug(input: { text: string; contact?: string; page?: string }): Promise<BugReport> {
  const bug: BugReport = {
    id: randomUUID(),
    text: input.text,
    contact: input.contact || undefined,
    page: input.page || undefined,
    fixed: false,
    createdAt: new Date().toISOString(),
  };
  const bugs = await listBugs();
  bugs.push(bug);
  // Keep the newest 300 reports so the file stays small.
  await saveBugs(bugs.slice(-300));
  return bug;
}

/** Marks a report as handled. Returns the updated report, or null if it is not there. */
export async function markBugFixed(id: string, fixed: boolean): Promise<BugReport | null> {
  const bugs = await listBugs();
  const bug = bugs.find((item) => item.id === id);
  if (!bug) return null;
  bug.fixed = fixed;
  await saveBugs(bugs);
  return bug;
}
