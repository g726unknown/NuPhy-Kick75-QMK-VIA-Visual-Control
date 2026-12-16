const fs = require('node:fs');
const path = require('node:path');

/**
 * When cross-packaging (for example Linux -> Windows zip), @electron/rebuild
 * produces native binaries for the host platform. node-hid ships N-API
 * prebuilds for every supported target, so remove the mismatched host build
 * and let pkg-prebuilds load the bundled target prebuild at runtime.
 * Native builds on the target OS (e.g. windows-latest CI) are left untouched.
 */
exports.default = async function afterPack(context) {
  const target = context.electronPlatformName;
  if (target === process.platform) return;
  const nativeBuild = path.join(
    context.appOutDir,
    'resources',
    'app.asar.unpacked',
    'node_modules',
    'node-hid',
    'build',
  );
  fs.rmSync(nativeBuild, { recursive: true, force: true });
  console.log(`[afterPack] Cross-packaging ${process.platform} -> ${target}: removed host node-hid binaries; bundled ${target} N-API prebuilds will be used.`);
};
