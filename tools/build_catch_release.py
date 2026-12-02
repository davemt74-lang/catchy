#!/usr/bin/env python3
"""Build a reproducible complete Catch v1.19.2 deployment from tracked source."""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
VERSION = "1.19.2"
OUTPUT = ROOT / "releases" / f"Pinch-Canvas-Catch-v{VERSION}-Full-Deployment.zip"
SKIP = {".github", "tools", "tests", "releases"}
ORIGINAL_ZIP = "Pinch-Canvas-v1.19.0-Full-Deployment (1).zip"

def update(text: str, old: str, new: str, path: str) -> str:
    if old not in text:
        raise ValueError(f"Missing expected version marker in {path}: {old}")
    return text.replace(old, new)

def write_alias(stage: Path, source: str, destination: str, replacements=()):
    text = (stage / source).read_text(encoding="utf-8")
    for old, new in replacements:
        text = update(text, old, new, source)
    (stage / destination).write_text(text, encoding="utf-8")

def build() -> None:
    # Include only tracked release source. Never package the original ZIP, Git
    # history, CI scripts, or unrelated build output into the web root.
    entries = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).split(b"\0")
    files = [Path(item.decode("utf-8")) for item in entries if item]
    source_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    with tempfile.TemporaryDirectory(prefix="pinch-full-") as temp:
        stage = Path(temp)
        for relative in files:
            if not relative.parts or relative.parts[0] in SKIP or relative.name == ORIGINAL_ZIP:
                continue
            if relative.parts[:2] == ("docs", "results") or relative.name == "FILES.sha256":
                continue
            origin = ROOT / relative
            if not origin.is_file():
                continue
            if origin.is_symlink():
                raise ValueError(f"Symlink not permitted: {relative}")
            destination = stage / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(origin, destination)

        # Only Catch gets a new URL and module graph. The stable hand tracker,
        # main Canvas, styling, AI gateway and other versioned workspaces remain
        # unchanged. This is a Catch hotfix, not a new whole-suite version.
        write_alias(stage, "catch-game-v1.19.0.js", "catch-game-v1.19.2.js")
        write_alias(stage, "catch-natural-throw-v1.19.0.js", "catch-natural-throw-v1.19.2.js")
        write_alias(stage, "catch-feedback-v1.19.0.js", "catch-feedback-v1.19.2.js")
        write_alias(stage, "catch-motion-v1.19.0.js", "catch-motion-v1.19.2.js", [
            ("from './catch-natural-throw-v1.19.0.js'",
             "from './catch-natural-throw-v1.19.2.js'"),
        ])
        write_alias(stage, "catch-app-v1.19.0.js", "catch-app-v1.19.2.js", [
            ("from './catch-game-v1.19.0.js'", "from './catch-game-v1.19.2.js'"),
            ("from './catch-motion-v1.19.0.js'", "from './catch-motion-v1.19.2.js'"),
            ("from './catch-feedback-v1.19.0.js'", "from './catch-feedback-v1.19.2.js'"),
        ])
        write_alias(stage, "catch-v1.19.0.html", "catch-v1.19.2.html", [
            ("Catch Lab <span>· v1.19.0</span>", "Catch Lab <span>· v1.19.2</span>"),
            ('src="./catch-app-v1.19.0.js"', 'src="./catch-app-v1.19.2.js"'),
        ])
        # Keep the DOM's versioned navigation on 1.19.0: other workspaces do
        # not have 1.19.2 aliases. The new Catch file is directly installable.
        notes = (
            "CATCH LAB THROW RELIABILITY PATCH v1.19.2\n"
            "Base full suite: Pinch Canvas / VP3 Vision Lab v1.19.0\n"
            "Extract this ZIP over the existing Pinch application directory.\n"
            "Then open catch-v1.19.2.html (not catch-v1.19.0.html).\n"
            "All regular source modules and camera settings remain compatible.\n"
            "Three-finger pickup retained, thumb-middle hold and bounded release\n"
            "power feedback are software-tested. Physical camera validation required.\n"
            "No unverified promise of 10/10 physical tracking is made.\n"
        )
        (stage / "CATCH-PATCH-v1.19.2.txt").write_text(notes, encoding="utf-8")
        (stage / "BUILD-INFO.txt").write_text(
            f"Pinch Canvas full installation; Catch Lab hotfix v{VERSION}\n"
            f"Underlying suite: v1.19.0\nSource commit: {source_sha}\n"
            f"Packaged UTC: {datetime.now(timezone.utc).isoformat()}\n"
            "Regular files 0644, directories 0755.\n", encoding="utf-8")
        install = stage / "INSTALL.txt"
        install.write_text(
            f"CATCH LAB HOTFIX v{VERSION}: After extraction, open catch-v{VERSION}.html.\n"
            "The main Pinch Canvas remains at v1.19.0.\n\n"
            + install.read_text(encoding="utf-8"), encoding="utf-8")
        regular = sorted(p for p in stage.rglob("*") if p.is_file() and p.name != "FILES.sha256")
        manifest = "".join(
            hashlib.sha256(p.read_bytes()).hexdigest() + "  " + p.relative_to(stage).as_posix() + "\n"
            for p in regular)
        (stage / "FILES.sha256").write_text(manifest, encoding="ascii")

        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(OUTPUT, "w", zipfile.ZIP_DEFLATED, compresslevel=7) as out:
            for p in sorted(stage.rglob("*")):
                name = p.relative_to(stage).as_posix()
                if p.is_dir():
                    info = zipfile.ZipInfo(name + "/", date_time=(2026, 12, 1, 0, 0, 0))
                    info.create_system = 3
                    info.external_attr = 0o40755 << 16
                    info.compress_type = zipfile.ZIP_STORED
                    out.writestr(info, b"")
                else:
                    info = zipfile.ZipInfo(name, date_time=(2026, 12, 1, 0, 0, 0))
                    info.create_system = 3
                    info.external_attr = 0o100644 << 16
                    info.compress_type = zipfile.ZIP_DEFLATED
                    out.writestr(info, p.read_bytes())
        with zipfile.ZipFile(OUTPUT) as z:
            if z.testzip() is not None:
                raise ValueError("CRC verification failed")
            for required in ["index.html", "catch-v1.19.2.html", "catch-app-v1.19.2.js",
                             "catch-motion-v1.19.2.js", "catch-natural-throw-v1.19.2.js",
                             "catch-game-v1.19.2.js", "catch-feedback-v1.19.2.js", "FILES.sha256"]:
                if required not in z.namelist():
                    raise ValueError(f"Missing required release path {required}")
            for line in z.read("FILES.sha256").decode().splitlines():
                digest, name = line.split("  ", 1)
                if hashlib.sha256(z.read(name)).hexdigest() != digest:
                    raise ValueError(f"Manifest mismatch: {name}")
        print(f"Packaged {OUTPUT}: {OUTPUT.stat().st_size} bytes")
        print(f"Archive SHA256: {hashlib.sha256(OUTPUT.read_bytes()).hexdigest()}")
        print(f"Verified {len(regular)} source files plus manifest.")

if __name__ == "__main__":
    build()
