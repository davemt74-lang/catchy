#!/usr/bin/env python3
"""Safely import the existing v1.19.0 distribution ZIP into this repository."""
from __future__ import annotations

import os
from pathlib import Path, PurePosixPath
import re
import stat
import sys
import zipfile

ROOT = Path(__file__).resolve().parent.parent
ARCHIVE = ROOT / "Pinch-Canvas-v1.19.0-Full-Deployment (1).zip"
MAX_FILES = 5000
MAX_UNPACKED_BYTES = 500 * 1024 * 1024
MAX_SINGLE_FILE = 95 * 1024 * 1024
PROHIBITED_SUFFIXES = {".pem", ".p12", ".pfx", ".key"}
PROHIBITED_BASENAMES = {".env", ".env.local", "id_rsa", "id_ed25519",
                        "credentials.json", "service-account.json"}
PROHIBITED_DIRS = {".git", ".github", "__MACOSX", "node_modules"}
DANGEROUS_VALUE = re.compile(
    rb"(-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|"
    rb"gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{40,}|"
    rb"AKIA[0-9A-Z]{16})"
)

def fail(message: str) -> None:
    raise SystemExit("Unsafe/unusable ZIP: " + message)

def main() -> None:
    if not ARCHIVE.is_file():
        fail(f"missing {ARCHIVE.name}")
    with zipfile.ZipFile(ARCHIVE) as z:
        members = z.infolist()
        if len(members) > MAX_FILES:
            fail("too many entries")
        if sum(m.file_size for m in members) > MAX_UNPACKED_BYTES:
            fail("unpacked archive exceeds size limit")
        normalized = []
        for m in members:
            raw = m.filename.replace("\\", "/")
            if not raw or raw.startswith("/") or "\x00" in raw:
                fail(f"invalid path {raw!r}")
            parts = PurePosixPath(raw).parts
            if any(p in {"", ".", ".."} for p in raw.split("/")) and not m.is_dir():
                fail(f"unsafe path {raw!r}")
            if ".." in parts or ":" in parts[0] or any(p in PROHIBITED_DIRS for p in parts):
                fail(f"unsafe path {raw!r}")
            mode = m.external_attr >> 16
            if stat.S_ISLNK(mode):
                fail(f"symlink entry {raw!r}")
            if m.file_size > MAX_SINGLE_FILE:
                fail(f"oversized file {raw!r}")
            normalized.append((m, parts))
        files = [(m, parts) for (m, parts) in normalized if not m.is_dir()]
        if not files:
            fail("no files")
        # Strip one outer wrapper directory if the entire archive has one.
        top = {parts[0] for _, parts in files}
        strip = len(top) == 1 and all(len(parts) > 1 for _, parts in files)
        if strip:
            print(f"Removing wrapper directory: {next(iter(top))}")
        seen = set()
        prepared = []
        for member, parts in files:
            if strip:
                parts = parts[1:]
            dest = ROOT.joinpath(*parts)
            key = dest.relative_to(ROOT).as_posix().casefold()
            if key in seen:
                fail(f"duplicate output {key}")
            seen.add(key)
            if parts[-1] in PROHIBITED_BASENAMES or Path(parts[-1]).suffix.lower() in PROHIBITED_SUFFIXES:
                fail(f"sensitive filename {key}")
            if dest.exists():
                fail(f"refusing to overwrite existing file {key}")
            prepared.append((member, dest))
        # Validate contents before writing anything.
        for member, dest in prepared:
            suffix = dest.suffix.lower()
            if suffix in {".php", ".js", ".mjs", ".cjs", ".json", ".html", ".htm", ".css", ".txt", ".md",
                          ".yml", ".yaml", ".xml", ".sh", ".ini", ".config", ".env", ".sql"}:
                with z.open(member) as inp:
                    if DANGEROUS_VALUE.search(inp.read(MAX_SINGLE_FILE + 1)):
                        fail(f"possible secret in {dest.relative_to(ROOT)}")
        for member, dest in prepared:
            dest.parent.mkdir(parents=True, exist_ok=True)
            with z.open(member) as inp, dest.open("wb") as out:
                while block := inp.read(1024 * 1024):
                    out.write(block)
        print(f"Imported {len(prepared)} files; archive remains available for provenance.")
        print("Verify extracted application source and tests before merging the PR.")

if __name__ == "__main__":
    main()
