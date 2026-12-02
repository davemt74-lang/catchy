import contextlib
import io
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from verify_catch_release import verify_release

ARCHIVE = ROOT / "releases/Pinch-Canvas-Vision-Lab-v1.20.1-Full-Deployment.zip"

class ReleaseChecks(unittest.TestCase):
    def test_complete_source_and_fresh_extraction(self):
        with contextlib.redirect_stdout(io.StringIO()): result = verify_release(ARCHIVE, source=ROOT)
        self.assertGreater(result["manifestFiles"], 400)
        self.assertGreater(result["moduleGraphFiles"], 20)
        self.assertEqual(result["freshExtraction"], "passed")

    def test_duplicate_path_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp) / "duplicate.zip"
            shutil.copyfile(ARCHIVE, target)
            with zipfile.ZipFile(target, "a") as z:
                z.writestr("catch-app-v1.20.1.js", b"modified")
            with self.assertRaisesRegex(ValueError, "Duplicate archive"):
                verify_release(target)

    def test_unsafe_path_rejected_before_extraction(self):
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp) / "unsafe.zip"
            shutil.copyfile(ARCHIVE, target)
            with zipfile.ZipFile(target, "a") as z:
                z.writestr("../outside.txt", b"outside")
            with self.assertRaisesRegex(ValueError, "Unsafe archive"):
                verify_release(target)

    def test_corrupt_manifest_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp) / "bad-manifest.zip"
            with zipfile.ZipFile(ARCHIVE) as original, zipfile.ZipFile(target, "w") as z:
                for info in original.infolist():
                    data = original.read(info.filename)
                    if info.filename == "FILES.sha256": data = b"0" * 64 + data[64:]
                    z.writestr(info, data)
            with self.assertRaisesRegex(ValueError, "Manifest mismatch"):
                verify_release(target)

if __name__ == "__main__": unittest.main()
