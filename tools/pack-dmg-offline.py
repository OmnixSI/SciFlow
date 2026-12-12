"""Build a read-only DMG from pack-mac-preview's verified internal staging ZIP.

Requires ds-store, mkfs.hfsplus, fsck.hfsplus, and libdmg-hfsplus (hfsplus,
dmg, custom-icon). For a native macOS release use npm run dist:mac.
"""
import argparse
import hashlib
from pathlib import Path, PurePosixPath
import shutil
import stat
import subprocess
import tempfile
import zipfile
from ds_store import DSStore

PROJECT = Path(__file__).resolve().parent.parent


def run(*args, silent=False):
    return subprocess.run([str(a) for a in args], check=True,
                          stdout=subprocess.DEVNULL if silent else None)


def finder(directory):
    shutil.copyfile(PROJECT / "build/pigeon.icns", directory / ".VolumeIcon.icns")
    with DSStore.open(str(directory / ".DS_Store"), "w+") as db:
        db["."]["bwsp"] = dict(WindowBounds="{{160, 200}, {576, 334}}", ShowStatusBar=False,
                              ShowPathbar=False, ShowSidebar=False, ShowToolbar=False,
                              ShowTabView=False, ContainerShowSidebar=False, SidebarWidth=0)
        db["."]["icvp"] = dict(viewOptionsVersion=1, backgroundType=1,
                              backgroundColorRed=0.995, backgroundColorGreen=0.961,
                              backgroundColorBlue=0.905, gridOffsetX=0.0, gridOffsetY=0.0,
                              gridSpacing=124.0, arrangeBy="none", showIconPreview=True,
                              showItemInfo=False, labelOnBottom=True, textSize=14.0,
                              iconSize=108.0, scrollPositionX=0.0, scrollPositionY=0.0)
        db["."]["vSrn"] = ("long", 1)
        db["."]["icvl"] = ("type", b"icnv")
        db["."]["vstl"] = ("type", b"icnv")
        db["SciFlow.app"]["Iloc"] = (148, 149)
        db["Applications"]["Iloc"] = (428, 149)


def layout(source, root, image):
    links, executable, total = {}, [], 0
    with zipfile.ZipFile(source) as archive:
        for entry in archive.infolist():
            parts = PurePosixPath(entry.filename)
            if (not parts.parts or parts.parts[0] != "SciFlow.app" or ".." in parts.parts
                    or ":" in entry.filename or len(entry.filename) > 600 or not entry.filename.isascii()):
                raise ValueError("Unexpected bundle path")
            target = root.joinpath(*parts.parts)
            if entry.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            mode = entry.external_attr >> 16
            if stat.S_ISLNK(mode):
                dest = archive.read(entry).decode("ascii")
                if dest.startswith("/") or ".." in PurePosixPath(dest).parts:
                    raise ValueError("Unexpected link")
                links["/" + entry.filename] = dest
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(entry) as inp, target.open("xb") as out:
                shutil.copyfileobj(inp, out)
            total += entry.file_size
            if mode & 0o111:
                executable.append("/" + entry.filename)
    if ("/SciFlow.app/Contents/MacOS/SciFlow" not in executable or len(links) < 10 or
            (root / "SciFlow.app/Contents/Resources/pigeon.icns").read_bytes() != (PROJECT / "build/pigeon.icns").read_bytes()):
        raise ValueError("Executable, icon or framework aliases missing")
    finder(root)
    size = ((total // (1024 * 1024)) + 90) * 1024 * 1024
    with image.open("wb") as out:
        out.truncate(size)
    run("mkfs.hfsplus", "-v", "SciFlow", image)
    run("hfsplus", image, "addall", root, "/", silent=True)
    for name in executable:
        run("hfsplus", image, "chmod", "0755", name)
    for name, dest in {**links, "/Applications": "/Applications"}.items():
        run("hfsplus", image, "symlink", name, dest)
    run("custom-icon", image, "set")
    run("custom-icon", image)
    run("fsck.hfsplus", "-fn", image)
    run("hfsplus", image, "ls", "/")
    run("hfsplus", image, "ls", "/SciFlow.app/Contents/MacOS/")


def build(source, output):
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="sciflow-dmg-", dir=output.parent) as tmp:
        root, image, packaged = (Path(tmp) / s for s in ("layout", "volume.hfs", "SciFlow.dmg"))
        root.mkdir()
        layout(source, root, image)
        run("dmg", "build", image, packaged, silent=True)
        reloaded = Path(tmp) / "reloaded.hfs"
        run("dmg", "extract", packaged, reloaded, silent=True)
        with image.open("rb") as f, reloaded.open("rb") as g:
            if hashlib.file_digest(f, "sha256").digest() != hashlib.file_digest(g, "sha256").digest():
                raise ValueError("DMG round-trip changed the volume")
        run("custom-icon", reloaded)
        run("7zz", "t", packaged, silent=True)
        packaged.replace(output)
    with output.open("rb") as fp:
        print("DMG verified", output.name, output.stat().st_size, hashlib.file_digest(fp, "sha256").hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("zip", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(args.zip.resolve(), args.output.resolve())
