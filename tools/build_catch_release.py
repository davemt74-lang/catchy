#!/usr/bin/env python3
"""Build a reproducible complete Vision Lab v1.31.0 deployment from tracked source."""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
VERSION = "1.31.0"
OUTPUT = ROOT / "releases" / f"Pinch-Canvas-Vision-Lab-v{VERSION}-Full-Deployment.zip"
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

        # Publish fresh URLs for the complete suite so shared navigation and
        # every changed editor dependency stay within the same release graph.
        # Keep existing entry points too, for bookmarks and uploaded backups.
        from verify_catch_release import release_aliases, alias_text, ENTRY_PAGES
        aliases = release_aliases(p.relative_to(stage).as_posix() for p in stage.rglob("*") if p.is_file())
        for original, destination in aliases.items():
            (stage / destination).write_text(alias_text(original, (stage / original).read_text(encoding="utf-8"), aliases), encoding="utf-8")
        for entry in ENTRY_PAGES:
            (stage / entry).write_text(alias_text(entry, (stage / entry).read_text(encoding="utf-8"), aliases), encoding="utf-8")
        notes = (
            "VP3 VISION LAB ROUTINE TRAINING MEMORY v1.31.0\n"
            "Extract this complete ZIP over your web-server /pinch/ directory.\n"
            "First-time accounts: open /pinch/install.php and complete the admin form.\n"
            "The installer shows a private setup-code file above public_html.\n"
            "Accounts and venues: /pinch/accounts-v1.31.0.html\n"
            "Account setup guide: docs/ACCOUNTS-v1.28.0.md\n"
            "PHP 8.1+ with PDO SQLite, HTTPS and a writable private folder are required.\n"
            "Motion capture: /pinch/motion-v1.31.0.html\n"
            "Hand training: /pinch/hand-training-v1.31.0.html\n"
            "Pinch Canvas: /pinch/launch-v1.31.0.html\n"
            "Catch Lab: /pinch/catch-v1.31.0.html (assisted toss retained)\n"
            "Record and test flows have a saved 1-30 second countdown, default 3.\n"
            "Press Cancel to stop a countdown; no recording has started yet.\n"
            "Hand training: Teach -> record -> review -> Save learns automatically.\n"
            "Try it records a separate fresh test, never a teaching example.\n"
            "The browser still requests camera access when Start camera is pressed.\n"
            "Capture coach: readiness, live tracking, observed-frame quality and fresh Retry.\n"
            "Hand practice: measured adjustment, highlighted replay moment and scoped progress.\n"
            "Practice becomes teaching only after explicit full replay and Save.\n"
            "Feedback is advisory; it never changes original examples or recognition thresholds.\n"
            "Guided sessions: choose 3-5 examples, record, replay and Save each take.\n"
            "Custom body mode: named movements, fresh positive/negative tests, result summaries.\n"
            "Movement reliability: per-name outcomes, confusion pairs and original-example conflict replay.\n"
            "Compare teaching revisions using separate new positive and other-movement tests.\n"
            "See docs/LIVE-PRACTICE-v1.28.0.md for evidence limits and the test workflow.\n"
            "Guided validation: choose names and test counts, record fresh takes, review outcomes and retest.\n"
            "Session progress restores as summaries with the camera off; poor tracking repeats the same step.\n"
            "Live practice: continuous named hand/body recognition with a saved countdown.\n"
            "Guided routine: choose learned movements and reps; the coach advances on completed matches.\n"
            "Signed-in practice saves completed and ended session summaries to Training history.\n"
            "See docs/TRAINING-HISTORY-v1.29.0.md for movement progress and suggested routines.\n"
            "Saved routines travel with their camera recognizer. See docs/TRAINING-PROGRAMS-v1.30.0.md.\n"
            "Review opt-in takes by exercise and contributor, keep selected training data and compare recognizer drafts.\n"
            "See docs/RECOGNIZER-REVISIONS-v1.31.0.md for the submission, comparison and publication workflow.\n"
            "Custom action mappings remain on hold. No new actions are triggered.\n"
            "Software acceptance is separate from physical webcam acceptance.\n"
        )
        (stage / "VISION-LAB-v1.31.0.txt").write_text(notes, encoding="utf-8")
        (stage / "BUILD-INFO.txt").write_text(
            f"Pinch Canvas / VP3 Vision Lab full installation v{VERSION}\n"
            f"Source commit: {source_sha}\n"
            f"Source UTC: {datetime.fromtimestamp(source_time, timezone.utc).isoformat()}\n"
            "Regular files 0644, directories 0755.\n", encoding="utf-8")
        install = stage / "INSTALL.txt"
        install.write_text(notes + "\n" + install.read_text(encoding="utf-8"), encoding="utf-8")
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
                    info = zipfile.ZipInfo(name + "/", date_time=(2026, 12, 2, 0, 0, 0))
                    info.create_system = 3
                    info.external_attr = 0o40755 << 16
                    info.compress_type = zipfile.ZIP_STORED
                    out.writestr(info, b"")
                else:
                    info = zipfile.ZipInfo(name, date_time=(2026, 12, 2, 0, 0, 0))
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

