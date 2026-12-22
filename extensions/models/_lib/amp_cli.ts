/**
 * The one program ai-usage-snapshot runs: `amp usage`, signed in by the person
 * running it. Tests pass a fake instead of {@link realAmp}.
 *
 * @module
 */

/** What the amp call gave back. */
export interface AmpResult {
  /** The exit code, or null if amp could not start or was stopped. */
  code: number | null;
  /** Standard output. */
  stdout: string;
  /** Standard error. */
  stderr: string;
  /** Why there is no exit code. */
  failure?: "missing" | "blocked" | "timeout";
}

/** Runs `amp usage` once. */
export type Amp = () => Promise<AmpResult>;

/** How long amp may take. */
export const AMP_LIMIT_MS = 30_000;

/**
 * Runs the real amp from the PATH, with an argument array and never a shell.
 * No token is read or passed here: amp uses its own sign-in. It is killed
 * after 30 seconds.
 */
export const realAmp: Amp = async () => {
  let child: Deno.ChildProcess;
  try {
    // swamp-quality-ignore deno-command: reading amp's own usage list is this extension's purpose; the arguments are a fixed array, never a shell
    child = new Deno.Command("amp", {
      args: ["--no-color", "usage"],
      env: { NO_COLOR: "1", AMP_SKIP_UPDATE_CHECK: "1" },
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
    }).spawn();
  } catch (error) {
    return {
      code: null,
      stdout: "",
      stderr: "",
      failure: error instanceof Deno.errors.NotFound ? "missing" : "blocked",
    };
  }
  let stop = () => {};
  const stopped = new Promise<AmpResult>((resolve) => {
    stop = () => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Already gone.
      }
      resolve({ code: null, stdout: "", stderr: "", failure: "timeout" });
    };
  });
  const timer = setTimeout(stop, AMP_LIMIT_MS);
  const decode = (b: Uint8Array) => new TextDecoder().decode(b);
  try {
    // Not only the output: something amp started may keep its pipes open.
    return await Promise.race([
      child.output().then((out) => ({
        code: out.code,
        stdout: decode(out.stdout),
        stderr: decode(out.stderr),
      })),
      stopped,
    ]);
  } finally {
    clearTimeout(timer);
  }
};
