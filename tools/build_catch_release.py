#!/usr/bin/env python3
"""Build a reproducible complete Catch v1.20.0 deployment from tracked source."""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
VERSION = "1.20.0"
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
    source_sha = subprocess.check_output(
        ["git", "log", "-1", "--format=%H", "--", ".", ":!releases", ":!docs/results"], cwd=ROOT, text=True).strip()
    source_time = int(subprocess.check_output(["git", "show", "-s", "--format=%ct", source_sha], cwd=ROOT, text=True))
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
        modules = ["catch-game", "catch-natural-throw", "catch-feedback", "catch-motion",
                   "catch-app", "catch-camera", "catch-diagnostics", "catch-assisted-toss"]
        for module in modules:
            text = (stage / f"{module}-v1.19.0.js").read_text(encoding="utf-8")
            for dependency in modules:
                text = text.replace(f"'./{dependency}-v1.19.0.js'", f"'./{dependency}-v{VERSION}.js'")
            (stage / f"{module}-v{VERSION}.js").write_text(text, encoding="utf-8")
        write_alias(stage, "catch-v1.19.0.html", f"catch-v{VERSION}.html", [
            ("Catch Lab <span>· v1.19.0</span>", f"Catch Lab <span>· v{VERSION}</span>"),
            ('src="./catch-app-v1.19.0.js"', f'src="./catch-app-v{VERSION}.js"'),
        ])
        # Other workspaces keep their existing v1.19.0 navigation and assets.
        notes = (
            "CATCH LAB ASSISTED TOSS v1.20.0\n"
            "Base full suite: Pinch Canvas / VP3 Vision Lab v1.19.0\n"
            "Extract this complete ZIP over your web-server /pinch/ directory.\n"
            "Open /pinch/catch-v1.20.0.html. Other workspaces remain included.\n"
            "Keep the three-finger grip. A confirmed opening always gets a gentle\n"
            "25% forward toss, including a stationary release. Palm movement adds\n"
            "a bounded boost and limited steering toward Orbit. No backpull needed.\n"
            "Tracking loss freezes ownership; it cannot release a toss.\n"
            "Diagnostics: Settings > Motion > Copy Diagnostic Report.\n"
            "Software acceptance is separate from physical webcam acceptance.\n"
        )
        (stage / "CATCH-PATCH-v1.20.0.txt").write_text(notes, encoding="utf-8")
        (stage / "BUILD-INFO.txt").write_text(
            f"Pinch Canvas full installation; Catch Lab hotfix v{VERSION}\n"
            f"Underlying suite: v1.19.0\nSource commit: {source_sha}\n"
            f"Source UTC: {datetime.fromtimestamp(source_time, timezone.utc).isoformat()}\n"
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
        from verify_catch_release import verify_release
        verify_release(OUTPUT, source=ROOT)
        print(f"Packaged {OUTPUT}: {OUTPUT.stat().st_size} bytes")
        print(f"Archive SHA256: {hashlib.sha256(OUTPUT.read_bytes()).hexdigest()}")
        print(f"Verified {len(regular)} source files plus manifest.")

if __name__ == "__main__":
    build()
