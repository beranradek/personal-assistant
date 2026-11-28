import { describe, it, expect } from "vitest";
import { describeShellExit, createStderrTail } from "./shell-exit.js";

const ELECTRON = "/data/avatar/runtime/node_modules/electron/dist/electron";
const SANDBOX_ERROR =
  "[1:1128/1:FATAL:sandbox/linux/suid/client/setuid_sandbox_host.cc:172] The SUID sandbox helper binary was found, " +
  "but is not configured correctly. Rather than run without sandboxing I'm aborting now.";

describe("describeShellExit", () => {
  it("gives no message for a normal end and for an end that the host asked for", () => {
    expect(describeShellExit({ code: 0, signal: null, stderr: "", electronPath: ELECTRON, stoppedByHost: false })).toBeNull();
    expect(describeShellExit({ code: null, signal: "SIGTERM", stderr: "", electronPath: ELECTRON, stoppedByHost: true })).toBeNull();
  });

  it("explains the Linux sandbox failure with the commands that correct it", () => {
    const text = describeShellExit({ code: null, signal: "SIGTRAP", stderr: SANDBOX_ERROR, electronPath: ELECTRON, stoppedByHost: false });
    expect(text).toContain("The avatar window could not start");
    expect(text).toContain("user namespaces");
    expect(text).toContain("/etc/apparmor.d/pa-avatar-electron");
    expect(text).toContain(`profile pa-avatar-electron "${ELECTRON}" flags=(unconfined)`);
    expect(text).toContain("sudo apparmor_parser -r /etc/apparmor.d/pa-avatar-electron");
    expect(text).not.toContain("--no-sandbox");
  });

  it("shows the exit code or signal and the last error lines for an unknown failure", () => {
    const text = describeShellExit({ code: 7, signal: null, stderr: "one\n\ntwo\nthree\n", electronPath: ELECTRON, stoppedByHost: false });
    expect(text).toContain("exit code 7");
    expect(text).toContain("two\nthree");
    const killed = describeShellExit({ code: null, signal: "SIGSEGV", stderr: "", electronPath: ELECTRON, stoppedByHost: false });
    expect(killed).toContain("signal SIGSEGV");
  });
});

describe("createStderrTail", () => {
  it("keeps only the newest text", () => {
    const tail = createStderrTail(10);
    tail.add("0123456789");
    tail.add("abcdef");
    expect(tail.text()).toBe("6789abcdef");
  });
});
