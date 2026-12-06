import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const targets = { win32: ['--win', 'portable', '--x64'], darwin: ['--mac'] };
const platform = targets[process.platform];
if (!platform) throw new Error('Use a Windows or macOS host for the corresponding desktop package.');
const result = spawnSync(process.execPath, [require.resolve('electron-builder/out/cli/cli.js'),
  ...platform, '--publish', 'never', ...process.argv.slice(2)], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
