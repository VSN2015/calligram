#!/usr/bin/env node
// Keep this top part in syntax that Node 14 parses: no `?.`, no `??`, no top-level await, no import.meta.
process.exitCode = 0;
if (Number(process.versions.node.split('.')[0]) >= 22) {
  Promise.all([import('../lib/worker.mjs'), import('../lib/version.mjs'), import('../lib/paths.mjs')]).then(function (mods) {
    var m = mods[0];
    var p = process.env.CALLIGRAM_PORT;
    var d = process.env.CALLIGRAM_DRAW_TIMEOUT_MS; // for trying by hand only
    var drawTimeoutMs = /^\d+$/.test(d || '') && Number(d) >= 1000 ? Number(d) : undefined;
    var mt = process.env.CALLIGRAM_MEMORY_TICK_MS; // for trying by hand only
    var memoryTickMs = /^\d+$/.test(mt || '') && Number(mt) >= 1000 ? Number(mt) : undefined;
    return m.startWorker({
      home: mods[2].calligramHome(process.env),
      port: /^\d+$/.test(p || '') ? Number(p) : m.DEFAULT_PORT,
      version: process.env.CALLIGRAM_TEST_VERSION || mods[1].pluginVersion(),
      codeFile: process.argv[1],
      drawTimeoutMs: drawTimeoutMs,
      memoryTickMs: memoryTickMs,
    }).then(function (w) {
      if (!w.ok) return;
      ['SIGTERM', 'SIGINT', 'SIGHUP'].forEach(function (sig) { process.on(sig, function () { w.stop().catch(function () {}); }); });
      return w.stopped;
    });
  }).catch(function () { process.exit(0); /* nothing to report to; no orphan may keep listening */ });
}
