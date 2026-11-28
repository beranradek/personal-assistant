/**
 * Why the avatar window (the Electron shell) stopped. Gives the text for the user when the stop was a failure.
 */

export interface ShellExit {
  code: number | null;
  signal: string | null;
  /** The newest error output of the shell. */
  stderr: string;
  /** Path of the Electron program. */
  electronPath: string;
  /** True when the host stopped the shell (normal end of the conversation). */
  stoppedByHost: boolean;
}

const ERROR_LINES = 6;

/** Keeps the newest `maxChars` characters of the error output. */
export function createStderrTail(maxChars = 4000): { add(chunk: string): void; text(): string } {
  let text = "";
  return {
    add: (chunk) => {
      text = (text + chunk).slice(-maxChars);
    },
    text: () => text,
  };
}

/** The message for a shell that stopped because of a failure. `null` for a normal end. */
export function describeShellExit(exit: ShellExit): string | null {
  if (exit.stoppedByHost || (exit.code === 0 && !exit.signal)) return null;
  if (/SUID sandbox helper binary/.test(exit.stderr)) {
    // Ubuntu 24.04 and later: AppArmor permits unprivileged user namespaces only to programs that have a profile.
    return [
      "The avatar window could not start: the system does not let Electron use its sandbox (unprivileged user namespaces).",
      "To permit it for this one program, create an AppArmor profile (one time, needs sudo):",
      "",
      "  sudo tee /etc/apparmor.d/pa-avatar-electron >/dev/null <<'PROFILE'",
      "abi <abi/4.0>,",
      "include <tunables/global>",
      `profile pa-avatar-electron "${exit.electronPath}" flags=(unconfined) {`,
      "  userns,",
      "  include if exists <local/pa-avatar-electron>",
      "}",
      "PROFILE",
      "  sudo apparmor_parser -r /etc/apparmor.d/pa-avatar-electron",
      "",
      'Then run "pa avatar" again.',
    ].join("\n");
  }
  const how = exit.signal ? `signal ${exit.signal}` : `exit code ${exit.code}`;
  const lines = exit.stderr.split("\n").map((line) => line.trimEnd()).filter(Boolean).slice(-ERROR_LINES);
  return [`The avatar window could not start or stopped with an error (${how}).`, ...lines].join("\n");
}
