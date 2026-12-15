'use strict';

// The helper's quit command (or EOF) runs its native cleanup. Give it time to
// finish without letting a wedged helper block the app's exit indefinitely.
function stopHost(host, timeoutMs = 2500) {
  if (!host || host.exitCode != null || host.signalCode != null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (stopped) => {
      clearTimeout(timer);
      host.removeListener('close', onClose);
      resolve(stopped);
    };
    const onClose = () => finish(true);
    const timer = setTimeout(() => finish(false), timeoutMs);
    host.once('close', onClose);
    try {
      if (host.stdin.writable) {
        host.stdin.end('{"cmd":"shellHooks","on":false,"osd":false,"alttab":false}\n{"cmd":"quit"}\n');
      }
    } catch {
      // The pipe may close ahead of the process. Still wait for close or timeout.
    }
  });
}

module.exports = { stopHost };
