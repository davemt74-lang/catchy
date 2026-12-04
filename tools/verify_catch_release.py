"""Verify archive bytes, complete source, module graph, and fresh extraction."""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tempfile
import zipfile

VERSION = "1.31.0"
ENTRY_PAGES = {"index.html", "motion.html", "vision-lab.html", "hand-training.html", "compare.html", "catch.html", "accounts.html"}
MODULES = ["catch-game", "catch-natural-throw", "catch-feedback", "catch-motion",
           "catch-app", "catch-camera", "catch-diagnostics", "catch-assisted-toss"]
def release_aliases(names):
    return {name: name.replace("-v1.19.0", f"-v{VERSION}") for name in names
            if ("/" not in name and "-v1.19.0" in name and Path(name).suffix in {".html", ".js", ".css"})
            or name == "docs/motion-quickstart-v1.19.0.md"}

def alias_text(name, text, aliases):
    for old, new in aliases.items():
        text = text.replace(old, new)
    if name.endswith(".js"):
        text = text.replace("'1.19.0'", f"'{VERSION}'").replace('"1.19.0"', f'"{VERSION}"')
    if name.endswith(".html"):
        text = text.replace('="1.19.0"', f'="{VERSION}"').replace("v1.19.0</", f"v{VERSION}</")
    return text

SKIP = {".github", "tools", "tests", "releases"}

def release_source(root):
    entries = subprocess.check_output(["git", "ls-files", "-z"], cwd=root).decode().split("\0")
    return [p for p in entries if p and PurePosixPath(p).parts[0] not in SKIP
            and not p.startswith("docs/results/") and p != "FILES.sha256"
            and p != "Pinch-Canvas-v1.19.0-Full-Deployment (1).zip"]

def verify_release(archive, source=None, extract_to=None):
    archive = Path(archive)
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        if len(names) != len(set(names)):
            raise ValueError("Duplicate archive paths")
        for info in z.infolist():
            p = PurePosixPath(info.filename)
            if p.is_absolute() or ".." in p.parts or "\\" in info.filename:
                raise ValueError(f"Unsafe archive path {info.filename}")
            mode = info.external_attr >> 16
            if mode != (0o40755 if info.is_dir() else 0o100644):
                raise ValueError(f"Incorrect permissions {info.filename}: {oct(mode)}")
        if z.testzip() is not None:
            raise ValueError("CRC verification failed")
        required = ["index.html", "launch-v1.19.0.html", "motion-v1.19.0.html",
                    "hand-training-v1.19.0.html", "compare-v1.19.0.html", f"catch-v{VERSION}.html",
                    f"motion-v{VERSION}.html", f"hand-training-v{VERSION}.html", f"recording-countdown-v{VERSION}.js",
                    "vendor/hand_landmarker.task", "vendor/pose_landmarker_lite.task",
                    "vendor/vision_bundle.mjs", "FILES.sha256", "install.php", "api/accounts.php", "api/accounts-core.php", "accounts-v1.31.0.html", "accounts-app-v1.31.0.js", "accounts-v1.31.0.css", "docs/ACCOUNTS-v1.28.0.md", "docs/TRAINING-HISTORY-v1.29.0.md", "api/training-history.php", "api/program-data.php", "api/training-programs.php", "docs/TRAINING-PROGRAMS-v1.30.0.md"]
        required += [f"{m}-v{VERSION}.js" for m in MODULES]
        required += [f"{m}-v{VERSION}.js" for m in ["live-practice", "live-practice-client", "live-practice-view", "live-practice-worker", "training-history", "training-history-view", "training-program", "training-program-view", "recognizer-revision", "recognizer-revision-view", "recognizer-revision-worker"]]
        required += ["api/program-revisions.php", "docs/RECOGNIZER-REVISIONS-v1.31.0.md"]
        required.append(f"live-practice-v{VERSION}.css")
        for name in required:
            if name not in names: raise ValueError(f"Missing required release path {name}")
        manifest = {}
        for line in z.read("FILES.sha256").decode().splitlines():
            digest, name = line.split("  ", 1)
            if name in manifest: raise ValueError(f"Duplicate manifest path {name}")
            manifest[name] = digest
            if hashlib.sha256(z.read(name)).hexdigest() != digest:
                raise ValueError(f"Manifest mismatch: {name}")
        if set(manifest) != {p for p in names if not p.endswith("/") and p != "FILES.sha256"}:
            raise ValueError("Manifest does not cover the exact archive file set")
        source_count = 0
        if source:
            source = Path(source)
            for name in release_source(source):
                if name not in names: raise ValueError(f"Missing tracked source: {name}")
                if name in {"BUILD-INFO.txt", "INSTALL.txt"}: continue
                expected = (source / name).read_bytes()
                if name in ENTRY_PAGES:
                    expected = alias_text(name, expected.decode(), release_aliases(names)).encode()
                if z.read(name) != expected:
                    raise ValueError(f"Archive differs from source: {name}")
                source_count += 1
        aliases = release_aliases(names)
        for old, new in aliases.items():
            if new not in names or z.read(new).decode() != alias_text(old, z.read(old).decode(), aliases):
                raise ValueError(f"Versioned asset mismatch: {new}")
        html = z.read(f"catch-v{VERSION}.html").decode()
        if f'src="./catch-app-v{VERSION}.js"' not in html or f"· v{VERSION}</span>" not in html:
            raise ValueError("Incorrect Catch entry page/version")
        pending = [f"catch-app-v{VERSION}.js", f"motion-app-v{VERSION}.js", f"hand-training-app-v{VERSION}.js", f"compare-app-v{VERSION}.js", f"accounts-app-v{VERSION}.js"]
        visited = set()
        reference = re.compile(r"(?:from\s*|import\s*\(|new URL\s*\()\s*['\"](\.[^'\"]+)['\"]")
        while pending:
            name = pending.pop()
            if name in visited: continue
            visited.add(name)
            for relative in reference.findall(z.read(name).decode()):
                target = (PurePosixPath(name).parent / relative).as_posix()
                while target.startswith("./"): target = target[2:]
                if target not in names and target.rstrip("/") + "/" not in names:
                    raise ValueError(f"Missing module/asset: {name} -> {target}")
                if target.endswith((".js", ".mjs")): pending.append(target)
        with tempfile.TemporaryDirectory(prefix="catch-fresh-") as temp:
            destination = Path(temp)
            z.extractall(destination)
            script = """import {pathToFileURL} from 'node:url';
const root = process.argv[1];
const {CatchMotionTracker} = await import(pathToFileURL(root+'/catch-motion-v1.31.0.js'));
const {CatchGame} = await import(pathToFileURL(root+'/catch-game-v1.31.0.js'));
const {CatchDiagnostics} = await import(pathToFileURL(root+'/catch-diagnostics-v1.31.0.js'));
if(new CatchMotionTracker({naturalThrow:true}).getSnapshot().fresh !== false) throw Error('motion startup');
if(new CatchGame().getSnapshot().phase !== 'ready') throw Error('game startup');
if(new CatchDiagnostics().report().schema !== 'pinch.catch.diagnostics.v1') throw Error('diagnostics startup');
const {trainingReadiness, inspectTrainingRecording} = await import(pathToFileURL(root+'/training-feedback-v1.31.0.js'));
if(trainingReadiness({mode:'hand'}).title!=='Start the camera') throw Error('feedback startup');
if(inspectTrainingRecording(null).status!=='unavailable') throw Error('feedback evidence guard');
"""
            subprocess.run(["node", "--input-type=module", "-e", script, str(destination)], check=True, capture_output=True, text=True)
            if extract_to:
                target = Path(extract_to)
                target.mkdir(parents=True, exist_ok=True)
                shutil.copytree(destination, target, dirs_exist_ok=True)
        result = {"version": VERSION, "archive": archive.name, "bytes": archive.stat().st_size,
                  "sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
                  "manifestFiles": len(manifest), "sourceFilesMatched": source_count,
                  "moduleGraphFiles": len(visited), "versionedAliases": len(aliases), "freshExtraction": "passed"}
        print(json.dumps(result, sort_keys=True))
        return result

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--extract-to", type=Path)
    args = parser.parse_args()
    verify_release(args.archive, args.source, args.extract_to)

