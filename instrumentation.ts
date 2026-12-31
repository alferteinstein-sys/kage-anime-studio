/**
 * Runs once when the Next.js server starts. Creates the local data folders (they
 * may be missing on a fresh or ephemeral host), loads saved render jobs and
 * resumes any that were unfinished when the server last stopped.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { mkdir } = await import("node:fs/promises");
    const path = await import("node:path");
    const dataRoot = path.join(process.cwd(), ".data");
    for (const sub of ["", "jobs", "clips", "renders", "voices"]) {
      await mkdir(path.join(dataRoot, sub), { recursive: true }).catch(() => undefined);
    }
    const { ensureJobs } = await import("./lib/local/jobs");
    ensureJobs();
  }
}
