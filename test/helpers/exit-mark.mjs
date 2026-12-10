// Preloaded with NODE_OPTIONS=--import: records that this process has exited (see hook-entry.test.mjs).
import { appendFileSync } from 'node:fs';
if (process.env.CALLIGRAM_TEST_EXIT_LOG) process.on('exit', () => appendFileSync(process.env.CALLIGRAM_TEST_EXIT_LOG, `${process.argv[1]}\n`));
