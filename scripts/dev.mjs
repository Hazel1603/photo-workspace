import { spawn } from 'node:child_process';

const processes = [
  spawn('node', ['scripts/thumbnailServer.mjs'], {
    stdio: 'inherit',
    env: process.env,
  }),
  spawn('vite', [], {
    stdio: 'inherit',
    env: process.env,
    shell: true,
  }),
];

let isShuttingDown = false;

function shutdown(exitCode = 0) {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  for (const child of processes) {
    if (!child.killed) {
      child.kill();
    }
  }

  process.exit(exitCode);
}

for (const child of processes) {
  child.on('exit', (code) => {
    if (!isShuttingDown && code !== 0 && code !== null) {
      shutdown(code);
    }
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
