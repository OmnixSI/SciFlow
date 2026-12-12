// Optional Linux build of the same NSIS installer when no Windows runner is
// available. Use electron-builder's own NSIS reader, also used on macOS, to
// extract the uninstall program without running 32-bit Windows code.
const fs = require('node:fs/promises');
const path = require('node:path');
const { build, Platform, Arch } = require('electron-builder');
const { WinPackager } = require('app-builder-lib/out/winPackager');
const { NsisTarget } = require('app-builder-lib/out/targets/nsis/NsisTarget');
const { nsisTemplatesDir, AppPackageHelper, CopyElevateHelper, UninstallerReader } =
  require('app-builder-lib/out/targets/nsis/nsisUtil');

class StaticNsis extends NsisTarget {
  async computeScriptAndSignUninstaller(defines, commands, installerPath, sharedHeader, archs) {
    if (this.options.script || this.options.installerIcon !== this.options.uninstallerIcon) {
      throw new Error('The static build requires the standard script and identical installer/uninstaller icons');
    }
    const script = await fs.readFile(path.join(nsisTemplatesDir, 'installer.nsi'), 'utf8');
    const output = path.join(this.outDir, path.basename(installerPath, 'exe') + '__uninstaller.exe');
    defines.BUILD_UNINSTALLER = null;
    defines.UNINSTALLER_OUT_FILE = path.win32.join('Z:', output);
    await this.executeMakensis(defines, commands, sharedHeader + await this.computeFinalScript(script, false, archs));
    await UninstallerReader.exec(installerPath, output);
    await this.packager.signIf(output);
    delete defines.BUILD_UNINSTALLER;
    defines.UNINSTALLER_OUT_FILE = output;
    return { script, isCustomScript:false };
  }
}
class LinuxPackager extends WinPackager {
  createTargets(targets, mapper) {
    if (targets.length !== 1 || targets[0] !== 'nsis') throw new Error('Use the NSIS x64 target');
    mapper('nsis', outDir => new StaticNsis(this, outDir, 'nsis', new AppPackageHelper(new CopyElevateHelper())));
  }
}
if (process.platform !== 'linux') throw new Error('Use npm run dist:win on Windows');
build({targets:Platform.WINDOWS.createTarget('nsis', Arch.x64),publish:'never',
  platformPackagerFactory: info => new LinuxPackager(info)})
  .catch(error => { console.error(error); process.exitCode=1; });
