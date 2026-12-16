const { execFileSync } = require('node:child_process');

// node-hid ships N-API prebuilds for Windows x64. electron-builder's default
// install-app-deps forces a source rebuild through node-gyp, which requires a
// local Visual Studio C++ toolchain. On Windows use the bundled prebuild
// instead; Linux/macOS keep the standard Electron rebuild.
if (process.platform === 'win32') {
  console.log('[postinstall] Windows: using node-hid bundled N-API prebuild; skipping @electron/rebuild.');
  process.exit(0);
}

const cli = require.resolve('electron-builder/cli.js');
execFileSync(process.execPath, [cli, 'install-app-deps'], { stdio: 'inherit' });
