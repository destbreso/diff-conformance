#!/usr/bin/env node
// The child process entry point. Nothing but the run, so that importing the
// worker's logic from the parent cannot start a worker by accident.

import { runWorker } from "./worker.js";

void runWorker(process.argv.slice(2))
  .then((json) => {
    process.stdout.write(json);
  })
  .catch((err: unknown) => {
    process.stdout.write(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    process.exitCode = 2;
  });
