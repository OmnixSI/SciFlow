// Inspect the exact PE resources users see in Windows Explorer. Run after
// npm run dist:win, optionally passing the NSIS-extracted application folder
// and the extracted "Uninstall SciFlow.exe" to check the installer payload.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {createRequire} = require('node:module');
const builder = createRequire(require.resolve('app-builder-lib'));
const {NtExecutable, NtExecutableResource, Resource} = builder('resedit');
const {getRawHeader, extractFile} = builder('@electron/asar');
const {version} = require('../package.json');
const root = path.join(__dirname, '..');
const icon = fs.readFileSync(path.join(root, 'build/pigeon.ico'));
const frames = new Map();
for (let n=0; n<icon.readUInt16LE(4); n++) {
  const entry=6+16*n;
  const offset=icon.readUInt32LE(entry+12);
  const size=icon.readUInt32LE(entry+8);
  frames.set(icon[entry] || 256, icon.subarray(offset,offset+size));
}
assert.deepEqual([...frames.keys()], [16,20,24,32,40,48,64,96,128,256]);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function verify(file, app=false) {
  const exe=NtExecutable.from(fs.readFileSync(file));
  const {entries}=NtExecutableResource.from(exe);
  const vi=Resource.VersionInfo.fromEntries(entries)[0];
  for (const lang of vi.getAllLanguagesForStringValues()) {
    const fields=vi.getStringValues(lang);
    assert.equal(fields.ProductName,'SciFlow');
    assert.equal(fields.ProductVersion.split('.').slice(0,3).join('.'),version);
  }
  const groups=entries.filter(entry=>entry.type===14);
  assert.equal(groups.length,1);
  const group=Buffer.from(groups[0].bin);
  assert.equal(group.readUInt16LE(4),frames.size);
  const found=new Set();
  for(let n=0;n<frames.size;n++) {
    const entry=6+14*n;
    const id=group.readUInt16LE(entry+12);
    const width=group[entry]||256;
    const data=entries.find(item=>item.type===3 && item.id===id);
    assert(data && frames.has(width) && Buffer.from(data.bin).equals(frames.get(width)),
      path.basename(file)+' does not use pigeon.ico at '+width+'px');
    found.add(width);
  }
  assert.equal(found.size,frames.size);
  if (app) {
    assert(!exe.is32bit());
    const asar=path.join(path.dirname(file),'resources/app.asar');
    const digest=sha(getRawHeader(asar).headerString);
    const integrity=JSON.parse(Buffer.from(entries.find(item=>item.id==='ELECTRONASAR').bin));
    assert.equal(integrity.length,1);
    assert.equal(integrity[0].alg,'SHA256');
    assert.equal(integrity[0].value,digest);
    assert.equal(JSON.parse(extractFile(asar,'package.json')).version,version);
    for (const name of ['ui/bundle.mjs','src/main.mjs','resources/research-model/model.onnx',
      'resources/research-model/vocab.txt','resources/bridge-study/reference.zip']) {
      assert.equal(sha(extractFile(asar,name)),sha(fs.readFileSync(path.join(root,name))),name);
    }
    console.log('Verified x64 ASAR header, UI, main, BGE, vocabulary and reference study');
  }
  console.log(path.basename(file),version,found.size+' matching pigeon frames');
}
verify(path.join(root,'dist','SciFlow-'+version+'.exe'));
verify(path.join(process.argv[2]||path.join(root,'dist/win-unpacked'),'SciFlow.exe'),true);
if (process.argv[3]) verify(process.argv[3]);
