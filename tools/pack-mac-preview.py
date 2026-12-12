"""Build a locally signed .app ZIP from the locked Electron runtime and the shared app.asar."""

import argparse
from copy import copy
import hashlib
from io import BytesIO
import json
from pathlib import Path, PurePosixPath
import plistlib
import re
import shutil
import stat
import struct
import subprocess
import tempfile
import zipfile


PROJECT = Path(__file__).resolve().parent.parent
CONTENTS = "SciFlow.app/Contents/"
MAIN = Path("Contents/MacOS/SciFlow")
GLASS_SHA256 = "c209d1d2bfe12e40b5547b3dfebff9e6d87b2e46bd673c97b019b28ebb4fa8e5"
CPU = {"arm64": 0x0100000C, "x64": 0x01000007}
NESTED = r"^(Frameworks|SharedFrameworks|PlugIns|Plug-ins|XPCServices|Helpers|MacOS|Library/(Automator|Spotlight|LoginItems))/"


def file_digest(file):
    digest = hashlib.sha256()
    with open(file, "rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def asar_header_digest(archive):
    with archive.open("rb") as source:
        outer_size, header_size, payload_size, string_size = struct.unpack("<4I", source.read(16))
        if outer_size != 4 or not 0 < string_size <= header_size - 8 or payload_size + 4 != header_size:
            raise ValueError("Invalid ASAR header")
        return hashlib.sha256(source.read(string_size)).hexdigest()


def run_signer(signer, config, directory, *args):
    result = subprocess.run(
        [str(signer), args[0], "--config-file", str(config), *map(str, args[1:])],
        cwd=directory, capture_output=True, text=True, encoding="utf-8", errors="replace", check=False,
    )
    if result.returncode:
        raise RuntimeError((result.stdout + result.stderr)[-5200:])
    return result.stdout + result.stderr


def safe_path(name):
    entry = PurePosixPath(name)
    if entry.is_absolute() or ".." in entry.parts or "\\" in name or ":" in name:
        raise ValueError("Unexpected upstream ZIP path")
    return entry


def bundle_version(version):
    # Keep the full npm prerelease label in the ZIP and app.asar. Apple's
    # CFBundleShortVersionString requires a numeric major.minor.patch.
    core = re.split(r"[-+]", version, maxsplit=1)[0]
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", core):
        raise ValueError("Expected a numeric major.minor.patch for the macOS bundle")
    return core


def stage_app(source, target, package, asar, glass):
    modes, links = {}, {}
    for item in source.infolist():
        if not item.filename.startswith("Electron.app/"):
            continue
        relative = safe_path(item.filename).relative_to("Electron.app")
        if str(relative) == ".":
            continue
        # Chromium resolves helpers from CFBundleName. Rename both their
        # executable and .app paths, preserving the Electron Framework identity.
        if relative.as_posix() == "Contents/MacOS/Electron":
            relative = PurePosixPath(MAIN.as_posix())
        elif relative.as_posix().startswith("Contents/Frameworks/Electron Helper"):
            relative = PurePosixPath(relative.as_posix().replace("Electron Helper", "SciFlow Helper"))
        elif relative.as_posix() == "Contents/Resources/electron.icns":
            continue
        mode = item.external_attr >> 16
        modes[relative.as_posix()] = mode
        if stat.S_ISLNK(mode):
            # All stock aliases point into a framework version. Sign the real files
            # and restore the aliases in the ZIP without creating Windows links.
            destination = source.read(item)
            if "/" not in str(relative.parent) or ".framework" not in relative.as_posix():
                raise ValueError("Unexpected non-framework symlink")
            safe_path(destination.decode("utf-8"))
            links[relative] = destination
            continue
        path = target.joinpath(*relative.parts)
        if item.is_dir():
            path.mkdir(parents=True, exist_ok=True)
        elif relative.as_posix() != "Contents/Resources/default_app.asar":
            path.parent.mkdir(parents=True, exist_ok=True)
            with source.open(item) as src, path.open("wb") as dst:
                shutil.copyfileobj(src, dst)

    resources = target / "Contents/Resources"
    shutil.copyfile(asar, resources / "app.asar")
    shutil.copyfile(PROJECT / package["build"]["mac"]["icon"], resources / "pigeon.icns")
    if glass:
        native = glass / "prebuilds/darwin-arm64/node.napi.armv8.node"
        if file_digest(native) != GLASS_SHA256:
            raise ValueError("Use the locked electron-liquid-glass 1.1.1 Apple Silicon prebuild")
        shutil.copyfile(native, resources / "liquid-glass.node")
        shutil.copyfile(glass / "LICENSE", resources / "LICENSE.liquid-glass.txt")
        modes["Contents/Resources/liquid-glass.node"] = 0o100755
    for name, new_name in (("LICENSE", "LICENSE.electron.txt"), ("LICENSES.chromium.html", "LICENSES.chromium.html")):
        (resources / new_name).write_bytes(source.read(name))
    plist_file = target / "Contents/Info.plist"
    plist = plistlib.loads(plist_file.read_bytes())
    plist.update({
        "CFBundleIdentifier": package["build"]["appId"],
        "CFBundleExecutable": MAIN.name,
        "CFBundleIconFile": "pigeon.icns",
        "CFBundleName": package["build"]["productName"],
        "CFBundleDisplayName": package["build"]["productName"],
        "CFBundleShortVersionString": bundle_version(package["version"]),
        "CFBundleVersion": bundle_version(package["version"]),
        "LSApplicationCategoryType": package["build"]["mac"]["category"],
        "ElectronAsarIntegrity": {"Resources/app.asar": {"algorithm": "SHA256", "hash": asar_header_digest(asar)}},
    })
    plist_file.write_bytes(plistlib.dumps(plist, sort_keys=False))
    helpers = target / "Contents/Frameworks"
    roles = {"": "", " (Renderer)": ".renderer", " (GPU)": ".gpu", " (Plugin)": ".plugin"}
    for suffix, role in roles.items():
        name = "SciFlow Helper" + suffix
        helper = helpers / (name + ".app") / "Contents"
        helper_plist = helper / "Info.plist"
        if not (helper / "MacOS" / name).is_file():
            raise FileNotFoundError("Missing Electron helper: " + name)
        metadata = plistlib.loads(helper_plist.read_bytes())
        metadata["CFBundleExecutable"] = name
        metadata["CFBundleDisplayName"] = name
        metadata["CFBundleName"] = name
        metadata["CFBundleVersion"] = bundle_version(package["version"])
        metadata["CFBundleShortVersionString"] = metadata["CFBundleVersion"]
        metadata["CFBundleIdentifier"] = package["build"]["appId"] + ".helper" + role
        helper_plist.write_bytes(plistlib.dumps(metadata, sort_keys=False))
    return modes, links


def code_directory(file):
    header = file.read(32)
    if struct.unpack_from("<I", header)[0] != 0xFEEDFACF:
        raise ValueError("A 64-bit Mach-O executable is required")
    count = struct.unpack_from("<I", header, 16)[0]
    for _ in range(count):
        start = file.tell()
        command, size = struct.unpack("<II", file.read(8))
        if command == 0x1D:  # LC_CODE_SIGNATURE
            offset, length = struct.unpack("<II", file.read(8))
            file.seek(offset)
            signature = file.read(length)
            magic, _, entries = struct.unpack_from(">III", signature)
            if magic != 0xFADE0CC0:
                break
            for index in range(entries):
                slot, address = struct.unpack_from(">II", signature, 12 + 8 * index)
                if slot == 0:
                    kind, size = struct.unpack_from(">II", signature, address)
                    if kind == 0xFADE0C02:
                        return signature[address:address + size], offset
            break
        if size < 8:
            break
        file.seek(start + size)
    raise ValueError("Missing Mach-O code directory")


def sign_macho(binary, signer, config, staging, *flags):
    signed = binary.with_name(binary.name + ".signed")
    run_signer(signer, config, staging, "sign", "--digest", "sha256", *flags,
               binary.relative_to(staging), signed.relative_to(staging))
    signed.replace(binary)
    with binary.open("rb") as file:
        directory, _ = code_directory(file)
        return hashlib.sha256(directory).digest()[:20]


def sign_bundle(app, signer, config, staging):
    # Sign canonical framework versions and Mach-O children inside out, as on macOS.
    # The native bundle pathname walker in rcodesign 0.29 uses POSIX separators.
    framework = app.suffix == ".framework"
    contents = app / ("Versions/A" if framework else "Contents")
    info = contents / ("Resources/Info.plist" if framework else "Info.plist")
    metadata = plistlib.loads(info.read_bytes())
    executable = contents / ("" if framework else "MacOS") / metadata["CFBundleExecutable"]
    children = {}
    frameworks = contents / "Frameworks"
    if frameworks.is_dir():
        for child in sorted(frameworks.iterdir()):
            if child.suffix in (".app", ".framework"):
                relative = child.relative_to(contents).as_posix()
                children[relative] = {"cdhash": sign_bundle(child, signer, config, staging)}

    files, seals = {}, dict(children)
    nested_paths = [contents / PurePosixPath(name) for name in children]
    for path in sorted(contents.rglob("*")):
        if not path.is_file() or path == executable or any(parent in path.parents for parent in nested_paths):
            continue
        relative = path.relative_to(contents).as_posix()
        if relative in ("Info.plist", "PkgInfo") or relative.startswith("_CodeSignature/") or path.name == ".DS_Store":
            continue
        if re.match(r"^Resources/.*\.lproj/locversion\.plist$", relative):
            continue
        optional = relative.startswith("Resources/") and ".lproj/" in relative and not relative.startswith("Resources/Base.lproj/")
        with path.open("rb") as stream:
            macho = stream.read(4) == b"\xcf\xfa\xed\xfe"
        cdhash = sign_macho(path, signer, config, staging) if macho else None
        if cdhash and re.match(NESTED, relative):
            seal = {"cdhash": cdhash}
        else:
            content = path.read_bytes()
            seal = {"hash2": hashlib.sha256(content).digest()}
            if relative.startswith("Resources/") or relative == "version.plist":
                legacy = hashlib.sha1(content).digest()
                files[relative] = {"hash": legacy, "optional": True} if optional else legacy
        if optional:
            seal["optional"] = True
        seals[relative] = seal

    localized = {"optional": True, "weight": 1000}
    omit_local_version = {"omit": True, "weight": 1100}
    resources_rules = {
        r"^version\.plist$": True, "^Resources/": True, r"^Resources/.*\.lproj/": localized,
        r"^Resources/Base\.lproj/": {"weight": 1010}, r"^Resources/.*\.lproj/locversion\.plist$": omit_local_version,
    }
    resources_rules_v2 = {
        **resources_rules, "^.*": True, "^[^/]+$": {"nested": True, "weight": 10},
        NESTED: {"nested": True, "weight": 10}, r".*\.dSYM($|/)": {"weight": 11},
        r"^(.*/)?\.DS_Store$": {"omit": True, "weight": 2000}, r"^Info\.plist$": {"omit": True, "weight": 20},
        "^PkgInfo$": {"omit": True, "weight": 20}, "^Resources/": {"weight": 20}, r"^version\.plist$": {"weight": 20},
    }
    envelope = contents / "_CodeSignature/CodeResources"
    envelope.parent.mkdir(exist_ok=True)
    envelope.write_bytes(plistlib.dumps({"files": files, "files2": seals, "rules": resources_rules, "rules2": resources_rules_v2}))
    return sign_macho(executable, signer, config, staging,
                      "--binary-identifier", metadata["CFBundleIdentifier"],
                      "--info-plist-file", info.relative_to(staging),
                      "--code-resources-file", envelope.relative_to(staging))


def write_archive(app, output, modes, links):
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED, compresslevel=4, strict_timestamps=False) as target:
        for path in sorted(app.rglob("*")):
            relative = path.relative_to(app).as_posix()
            mode = modes.get(relative, 0o40755 if path.is_dir() else 0o100644)
            item = zipfile.ZipInfo("SciFlow.app/" + relative + ("/" if path.is_dir() else ""))
            item.create_system = 3
            item.external_attr = mode << 16
            item.compress_type = zipfile.ZIP_DEFLATED
            if path.is_dir():
                target.writestr(item, b"")
            else:
                with path.open("rb") as source, target.open(item, "w") as out:
                    shutil.copyfileobj(source, out)
        for relative, destination in links.items():
            item = zipfile.ZipInfo("SciFlow.app/" + relative.as_posix())
            item.create_system = 3
            item.external_attr = modes[relative.as_posix()] << 16
            target.writestr(item, destination)


def verify_macho(blob, arch, special_files=()):
    magic, cpu = struct.unpack_from("<II", blob)
    if magic != 0xFEEDFACF or cpu != CPU[arch]:
        raise ValueError("Mach-O CPU does not match package")
    directory, signature_offset = code_directory(BytesIO(blob))
    flags, offset, _, special_slots, pages, length = struct.unpack_from(">6I", directory, 12)
    if directory[36:38] != bytes((32, 2)) or not flags & 2 or length != signature_offset:
        raise ValueError("Invalid SHA-256 ad-hoc code directory")
    page_size = 1 << directory[39]
    if pages != (length + page_size - 1) // page_size or len(directory) < offset + 32 * pages:
        raise ValueError("Invalid code page table")
    view = memoryview(blob)
    for index in range(pages):
        start = index * page_size
        actual = hashlib.sha256(view[start:min(start + page_size, length)]).digest()
        if actual != directory[offset + 32 * index:offset + 32 * (index + 1)]:
            raise ValueError("Mach-O code page signature check failed")
    for slot, content in special_files:
        if slot > special_slots or hashlib.sha256(content).digest() != directory[offset - 32 * slot:offset - 32 * (slot - 1)]:
            raise ValueError("A resource envelope or Info.plist is not sealed")
    return hashlib.sha256(directory).digest()[:20]


def verify_bundle(archive, root, arch, framework=False):
    contents = root + ("/Versions/A/" if framework else "/Contents/")
    plist_bytes = archive.read(contents + ("Resources/Info.plist" if framework else "Info.plist"))
    plist = plistlib.loads(plist_bytes)
    name = contents + ("" if framework else "MacOS/") + plist["CFBundleExecutable"]
    if not archive.getinfo(name).external_attr >> 16 & stat.S_IXUSR:
        raise ValueError("Executable permission missing: " + name)
    resource_bytes = archive.read(contents + "_CodeSignature/CodeResources")
    cdhash = verify_macho(archive.read(name), arch, ((1, plist_bytes), (3, resource_bytes)))
    envelope = plistlib.loads(resource_bytes)
    nested = 0
    for relative, seal in envelope["files2"].items():
        artifact = contents + relative
        if "hash2" in seal and hashlib.sha256(archive.read(artifact)).digest() != seal["hash2"]:
            raise ValueError("Resource hash mismatch: " + artifact)
        if "cdhash" in seal:
            if artifact.endswith((".framework", ".app")):
                actual, count = verify_bundle(archive, artifact, arch, artifact.endswith(".framework"))
                nested += count
            else:
                actual = verify_macho(archive.read(artifact), arch)
            if actual != seal["cdhash"]:
                raise ValueError("Nested code signature mismatch: " + artifact)
            nested += 1
    return cdhash, nested


def validate_archive(output, arch, package, asar, links):
    with zipfile.ZipFile(output) as archive:
        if archive.testzip():
            raise ValueError("ZIP integrity check failed")
        plist = plistlib.loads(archive.read(CONTENTS + "Info.plist"))
        expected_id = package["build"]["appId"]
        version = bundle_version(package["version"])
        if (plist["CFBundleIdentifier"] != expected_id or
                plist["CFBundleShortVersionString"] != version or plist["CFBundleVersion"] != version):
            raise ValueError("Unexpected app identity or version")
        if hashlib.sha256(archive.read(CONTENTS + "Resources/app.asar")).hexdigest() != file_digest(asar):
            raise ValueError("Mac and Windows application payloads differ")
        if plist["ElectronAsarIntegrity"]["Resources/app.asar"]["hash"] != asar_header_digest(asar):
            raise ValueError("The Electron ASAR integrity entry differs")

        if (plist["CFBundleExecutable"] != MAIN.name or plist["CFBundleIconFile"] != "pigeon.icns" or
                archive.read(CONTENTS + "Resources/pigeon.icns") != (PROJECT / "build/pigeon.icns").read_bytes()):
            raise ValueError("Wrong executable or ICNS resource")
        if CONTENTS + "Resources/liquid-glass.node" in archive.namelist():
            verify_macho(archive.read(CONTENTS + "Resources/liquid-glass.node"), arch)
        _, nested = verify_bundle(archive, "SciFlow.app", arch)
        code_resources = plistlib.loads(archive.read(CONTENTS + "_CodeSignature/CodeResources"))
        if code_resources["files2"]["Resources/app.asar"]["hash2"].hex() != file_digest(asar):
            raise ValueError("ASAR is not sealed by the application signature")
        sealed_frameworks = [name for name in archive.namelist() if "/Versions/A/_CodeSignature/CodeResources" in name]
        if nested < 8 or len(sealed_frameworks) < 4:
            raise ValueError("Nested Electron framework seals missing")
        for relative, destination in links.items():
            name = "SciFlow.app/" + relative.as_posix()
            if archive.read(name) != destination or not stat.S_ISLNK(archive.getinfo(name).external_attr >> 16):
                raise ValueError("Original framework alias missing: " + name)
        print(f"Verified {arch}: {plist['LSMinimumSystemVersion']}+, {nested} sealed nested entries, "
              f"{len(links)} framework aliases, {file_digest(output)}")


def build(runtime, asar, signer, output_dir, glass=None):
    package = json.loads((PROJECT / "package.json").read_text(encoding="utf-8"))
    checksums = json.loads((PROJECT / "node_modules/electron/checksums.json").read_text(encoding="utf-8"))
    match = re.fullmatch(r"electron-v([0-9.]+)-darwin-(arm64)\.zip", runtime.name)
    if not match or match[1] != package["devDependencies"]["electron"]:
        raise ValueError("Use the Apple Silicon ZIP from the Electron version locked in package.json")
    if file_digest(runtime) != checksums.get(runtime.name):
        raise ValueError("Upstream Electron ZIP checksum differs")
    arch = match[2]
    suffix = "" if "-preview." in package["version"] else "-preview"
    name = f'SciFlow-{package["version"]}-macOS-{arch}{suffix}.zip'
    output = output_dir / name
    output_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="sciflow-sign-", dir=output_dir) as folder:
        staging = Path(folder)
        config = staging / "empty.toml"
        config.touch()
        signed = staging / "SciFlow.app"
        with zipfile.ZipFile(runtime) as upstream:
            modes, links = stage_app(upstream, signed, package, asar, glass)
        sign_bundle(signed, signer, config, staging)
        if not (signed / MAIN).is_file():
            raise FileNotFoundError("Signed app is missing the Electron executable")
        draft_zip = staging / name
        write_archive(signed, draft_zip, modes, links)
        validate_archive(draft_zip, arch, package, asar, links)
        draft_zip.replace(output)
    print(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runtime", required=True, type=Path)
    parser.add_argument("--asar", required=True, type=Path)
    parser.add_argument("--signer", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--glass", type=Path, help="Verified electron-liquid-glass package directory")
    options = parser.parse_args()
    build(options.runtime.resolve(), options.asar.resolve(), options.signer.resolve(), options.output.resolve(), options.glass)
