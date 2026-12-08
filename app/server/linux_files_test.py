"""Runs only against private temporary homes, never the user's real files/Trash."""
import io
import json
import os
import shutil
import subprocess
from pathlib import Path
import tempfile
import types
import unittest

files = types.ModuleType("solara_files")
exec(compile(SOLARA_BOOTSTRAP["options"]["filesSource"], "linux_files.py", "exec"), files.__dict__)


class FileTests(unittest.TestCase):
    def setUp(self):
        self.fixture = tempfile.TemporaryDirectory(prefix="solara-files-test-")
        self.addCleanup(self.fixture.cleanup)
        self.home = Path(self.fixture.name)
        self.options = {"testHome": str(self.home)}

    def call(self, handler, **options):
        return getattr(files, handler)({**self.options, **options})

    def make(self, name="note.txt", text="original"):
        path = self.home / name
        path.write_text(text, encoding="utf-8")
        return path

    def test_paths_and_no_overwrite(self):
        self.call("file_action", action="create-folder", path="~", name="projects")
        self.assertEqual(self.call("list_directory", path="~/projects")["path"], str(self.home / "projects"))
        first, second = self.make("first.txt"), self.make("second.txt", "preserve")
        with self.assertRaises(FileExistsError):
            self.call("file_action", action="rename", path=str(first), name=second.name)
        self.assertEqual(second.read_text(), "preserve")
        for name in ["../escape", ".", "..", "bad\0name"]:
            with self.assertRaises(ValueError):
                self.call("file_action", action="create-folder", path="~", name=name)

    def test_desktop_reads_are_non_mutating_and_explicit_creation_uses_real_home_files(self):
        result = self.call("list_directory", path="desktop:")
        self.assertFalse(result["exists"])
        self.assertTrue(result["writable"])
        self.assertFalse((self.home / "Desktop").exists())
        result = self.call("file_action", action="create-file", path="desktop:", name="notes.json", content="{}\n")
        desktop = self.home / "Desktop"
        self.assertEqual(result["path"], str(desktop / "notes.json"))
        self.assertEqual(json.loads((desktop / "notes.json").read_text()), {})
        self.call("file_action", action="create-folder", path="desktop:", name="project")
        source = self.make("source.txt", "preserved")
        copied = self.call("file_action", action="copy", items=[{"path": str(source)}], destination="desktop:")
        self.assertTrue(copied["ok"])
        self.assertEqual((desktop / "source.txt").read_text(), "preserved")
        listing = self.call("list_directory", path="desktop:")
        self.assertTrue(listing["exists"])
        self.assertEqual({entry["name"] for entry in listing["entries"]}, {"notes.json", "project", "source.txt"})

    def test_desktop_respects_xdg_localized_names_without_executing_shell_configuration(self):
        config = self.home / ".config/user-dirs.dirs"
        config.parent.mkdir()
        config.write_text('IGNORED=$(touch "' + str(self.home / "must-not-exist") + '")\nXDG_DESKTOP_DIR="$HOME/Desk space"\n')
        self.call("ensure_desktop")
        self.assertTrue((self.home / "Desk space").is_dir())
        self.assertFalse((self.home / "must-not-exist").exists())
        self.assertFalse((self.home / "Desktop").exists())
        for value in ('"$(touch /tmp/never-execute)"', '"$UNKNOWN/Desktop"', 'relative-path', '"unterminated'):
            config.write_text("XDG_DESKTOP_DIR=" + value + "\n")
            with self.assertRaises(ValueError):
                self.call("list_directory", path="desktop:")
        config.write_text('XDG_DESKTOP_DIR="$HOME"\n')
        self.assertEqual(self.call("desktop_directory"), self.home / "Desktop")

    def test_desktop_symlinks_and_external_xdg_paths_cannot_expand_the_write_boundary(self):
        with tempfile.TemporaryDirectory(prefix="solara-desktop-outside-") as value:
            outside = Path(value)
            (outside / "preserve.txt").write_text("untouched")
            (self.home / "Desktop").symlink_to(outside, target_is_directory=True)
            result = self.call("list_directory", path="desktop:")
            self.assertFalse(result["writable"])
            with self.assertRaises(ValueError):
                self.call("file_action", action="create-file", path="desktop:", name="blocked.txt")
            self.assertEqual(list(outside.iterdir()), [outside / "preserve.txt"])

    def test_invalid_desktop_creation_does_not_even_create_the_desktop_directory(self):
        for name in ("../escape", "bad\0name"):
            with self.assertRaises(ValueError):
                self.call("file_action", action="create-file", path="desktop:", name=name)
        with self.assertRaises(ValueError):
            self.call("file_action", action="create-file", path="desktop:", name="too-large.txt", content="x" * (files.MAX_TEXT + 1))
        self.assertFalse((self.home / "Desktop").exists())

    def test_copy_keep_both_and_batch_move(self):
        source = self.make()
        result = self.call("file_action", action="copy", path=str(source), destination="~")
        self.assertTrue(result["ok"])
        copied = self.home / "note (copy).txt"
        self.assertEqual(copied.read_text(), "original")
        destination = self.home / "dest"
        destination.mkdir()
        result = self.call("file_action", action="move", items=[{"path": str(source)}, {"path": str(copied)}], destination=str(destination))
        self.assertEqual(len(result["completed"]), 2)
        self.assertFalse(source.exists())
        self.assertEqual((destination / source.name).read_text(), "original")

    def test_new_file_is_empty_exactly_named_and_never_replaces_existing_items(self):
        for name in ("main.py", ".gitignore", "LICENSE", "new \u6587\u4ef6.md"):
            result = self.call("file_action", action="create-file", path="~", name=name)
            self.assertEqual(result["path"], str(self.home / name))
            self.assertEqual((self.home / name).read_bytes(), b"")
        self.call("file_action", action="create-file", path="~", name="data.json", content="{}\n")
        self.assertEqual(json.loads((self.home / "data.json").read_text()), {})
        self.call("file_action", action="create-file", path="~", name="example.sh")
        self.assertEqual((self.home / "example.sh").stat().st_mode & 0o111, 0)
        existing = self.make("preserve.txt", "unchanged")
        with self.assertRaises(FileExistsError):
            self.call("file_action", action="create-file", path="~", name=existing.name)
        self.assertEqual(existing.read_text(), "unchanged")
        folder = self.home / "a-directory"
        folder.mkdir()
        with self.assertRaises(FileExistsError):
            self.call("file_action", action="create-file", path="~", name=folder.name)
        self.assertTrue(folder.is_dir())
        (self.home / "a-link").symlink_to(existing)
        with self.assertRaises(FileExistsError):
            self.call("file_action", action="create-file", path="~", name="a-link")
        self.assertEqual(existing.read_text(), "unchanged")
        for name in ("../escape", "sub/path", "\0", "\u6587" * 86):
            with self.assertRaises(ValueError):
                self.call("file_action", action="create-file", path="~", name=name)

    def test_boundaries_and_symlinks(self):
        outside = self.home / "outside"
        outside.symlink_to("/tmp", target_is_directory=True)
        with self.assertRaises(ValueError):
            self.call("file_action", action="create-file", path=str(outside), name="must-not-be-created")
        with self.assertRaises(ValueError):
            self.call("file_action", action="trash", path="/etc/hosts")
        source = self.make()
        link = self.home / "link"
        link.symlink_to(source)
        destination = self.home / "dest"
        destination.mkdir()
        self.assertTrue(self.call("file_action", action="copy", path=str(link), destination=str(destination))["ok"])
        self.assertTrue((destination / "link").is_symlink())
        self.assertTrue(self.call("file_action", action="trash", path=str(link))["ok"])
        self.assertTrue(source.exists())

    def test_nested_and_stale_selection(self):
        parent = self.home / "folder"
        parent.mkdir()
        child = parent / "child"
        child.write_text("x")
        with self.assertRaises(ValueError):
            self.call("file_action", action="copy", path=str(parent), destination=str(parent))
        with self.assertRaises(ValueError):
            self.call("file_action", action="trash", items=[{"path": str(parent)}, {"path": str(child)}])
        old = files.identity(child)
        child.write_text("changed")
        with self.assertRaises(ValueError):
            self.call("file_action", action="trash", items=[{"path": str(child), "identity": old}])

    def test_trash_restore_metadata_and_conflict(self):
        source = self.make("hello \u4e16\u754c #.txt")
        self.assertTrue(self.call("list_trash")["isTrash"])
        self.assertFalse(files.trash_root(self.options).exists())
        self.assertTrue(self.call("file_action", action="trash", path=str(source))["ok"])
        snapshot = self.call("list_trash")
        item = snapshot["entries"][0]
        self.assertEqual(item["name"], source.name)
        self.assertEqual(item["originalPath"], str(source))
        self.assertFalse(source.exists())
        source.write_text("do not replace")
        self.assertFalse(self.call("trash_action", action="restore", ids=[item["trashId"]])["ok"])
        self.assertEqual(source.read_text(), "do not replace")
        source.unlink()
        self.assertTrue(self.call("trash_action", action="restore", ids=[item["trashId"]])["ok"])
        self.assertEqual(source.read_text(), "original")
        self.assertFalse(self.call("list_trash")["entries"])

    def test_empty_confirmation_and_snapshot(self):
        first = self.make()
        self.call("file_action", action="trash", path=str(first))
        revision = self.call("list_trash")["revision"]
        with self.assertRaises(ValueError):
            self.call("trash_action", action="empty", revision=revision)
        self.call("file_action", action="trash", path=str(self.make("new.txt")))
        with self.assertRaises(ValueError):
            self.call("trash_action", action="empty", revision=revision, confirmed=True)
        self.assertEqual(len(self.call("list_trash")["entries"]), 2)
        revision = self.call("list_trash")["revision"]
        self.assertTrue(self.call("trash_action", action="empty", revision=revision, confirmed=True)["ok"])
        self.assertEqual(self.call("list_trash")["entries"], [])

    def test_orphan_and_symlink_trash(self):
        root = files.ensure_trash(self.options)
        (root / "files" / "orphan").write_text("x")
        item = self.call("list_trash")["entries"][0]
        self.assertTrue(item["warning"])
        self.assertFalse(self.call("trash_action", action="restore", ids=["orphan"])["ok"])
        self.assertTrue(self.call("trash_action", action="delete", ids=["orphan"], confirmed=True)["ok"])
        (root / "files").rmdir()
        (root / "files").symlink_to(self.home, target_is_directory=True)
        with self.assertRaises(ValueError):
            self.call("list_trash")

    def test_editor_conflict_and_mode(self):
        path = self.make()
        path.chmod(0o640)
        item = self.call("file_info", path=str(path))
        self.assertTrue(item["editable"])
        self.assertEqual(item["modifiedAt"], int(path.stat().st_mtime * 1000))
        result = self.call("write_file", path=str(path), content="new\ntext", version=item["version"])
        self.assertEqual(result["content"], "new\ntext")
        self.assertEqual(path.stat().st_mode & 0o777, 0o640)
        with self.assertRaises(ValueError):
            self.call("write_file", path=str(path), content="stale", version=item["version"])
        self.assertEqual(path.read_text(), "new\ntext")
        self.assertFalse(self.call("file_info", path="/etc/hosts")["editable"])

    @unittest.skipUnless(shutil.which("gio"), "GIO is optional")
    def test_gio_trash_interoperability(self):
        source = self.make("native \u6587\u4ef6.txt")
        env = {**os.environ, "HOME": str(self.home), "XDG_DATA_HOME": str(self.home / ".local/share")}
        subprocess.run(["gio", "trash", str(source)], env=env, check=True, capture_output=True)
        item = self.call("list_trash")["entries"][0]
        self.assertEqual(item["name"], source.name)
        self.assertTrue(self.call("trash_action", action="restore", ids=[item["trashId"]])["ok"])
        self.assertEqual(source.read_text(), "original")

    def test_directory_copy_and_safe_symlink_delete(self):
        source = self.home / "project"
        source.mkdir()
        (source / ".hidden").write_text("hidden")
        (source / "link").symlink_to("/etc/hosts")
        result = self.call("file_action", action="copy", path=str(source), destination="~")
        self.assertTrue(result["ok"])
        copy = self.home / "project (copy)"
        self.assertEqual((copy / ".hidden").read_text(), "hidden")
        self.assertTrue((copy / "link").is_symlink())
        self.assertTrue(self.call("file_action", action="trash", path=str(copy))["ok"])
        identifier = self.call("list_trash")["entries"][0]["trashId"]
        self.assertTrue(self.call("trash_action", action="delete", ids=[identifier], confirmed=True)["ok"])
        self.assertTrue(Path("/etc/hosts").exists())


output = io.StringIO()
result = unittest.TextTestRunner(stream=output, verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(FileTests))
print(json.dumps({"ok": True, "result": {"passed": result.wasSuccessful(), "tests": result.testsRun, "output": output.getvalue()}}), flush=True)
