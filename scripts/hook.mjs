#!/usr/bin/env node
// Keep this top part in syntax that Node 14 parses: no `?.`, no `??`, no top-level await.
var event = process.argv[2];
var major = Number(process.env.CALLIGRAM_TEST_NODE_MAJOR || process.versions.node.split('.')[0]);
process.exitCode = 0;
process.stdout.on('error', function () {}); // a closed pipe must not break the session
// shortcut: Node older than 14.8 cannot parse even this file; Claude Code shows a non-blocking hook error then, which is acceptable
if (major < 22) {
  if (event === 'session-start') process.stdout.write('{"systemMessage":"Calligram needs Node.js 22 or newer, so it is not saving anything. Install it from https://nodejs.org and restart Claude Code."}\n');
} else {
  import('../lib/hook.mjs').then(function (m) {
    if (m.HOOK_EVENTS.indexOf(event) < 0) return;
    return m.readStdin(process.stdin, 1000).then(function (stdinText) {
      // a stdin that never closes must not keep the process alive
      process.stdin.removeAllListeners();
      process.stdin.destroy();
      var r = m.handleHook({ event: event, stdinText: stdinText, env: process.env });
      if (r && r.stdout) process.stdout.write(r.stdout + '\n');
    });
  }).catch(function () { /* never break a session */ });
}
