import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location("solara_apps", Path(__file__).with_name("linux_apps.py"))
apps = importlib.util.module_from_spec(spec)
spec.loader.exec_module(apps)


class DesktopApplicationsTest(unittest.TestCase):
    def test_downloads_only_use_explicit_https_publishers(self):
        self.assertEqual(apps.checked_url("https://packages.mozilla.org/apt/repo-signing-key.gpg"), "https://packages.mozilla.org/apt/repo-signing-key.gpg")
        for url in ("http://packages.mozilla.org/a", "https://packages.mozilla.org.evil.test/a", "https://evil.test/a", "file:///etc/passwd", "https://user:secret@packages.mozilla.org/a", "https://packages.mozilla.org:444/a"):
            with self.assertRaises(ValueError):
                apps.checked_url(url)

    def test_existing_repository_files_are_not_replaced(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "source"
            apps.put_owned_config(file, b"first")
            apps.put_owned_config(file, b"first")
            with self.assertRaises(ValueError):
                apps.put_owned_config(file, b"second")
            self.assertEqual(file.read_bytes(), b"first")
            link = Path(directory) / "link"
            link.symlink_to(file)
            with self.assertRaises(ValueError):
                apps.put_owned_config(link, b"first")

    def test_installation_requires_a_known_application_and_explicit_boolean(self):
        for options in ({}, {"id": "anything", "confirmed": True}, {"id": "firefox", "confirmed": "true"}, {"id": "vscode", "confirmed": False}):
            with self.assertRaises(ValueError):
                apps.install(options)

    def test_vscode_bad_checksum_never_reaches_package_installation(self):
        calls = []
        def run(args, **kwargs):
            calls.append(args)
            return "amd64\n" if args == ["dpkg", "--print-architecture"] else ""
        metadata = {"url": "https://vscode.download.prss.microsoft.com/code.deb", "sha256hash": "0" * 64}
        with patch.object(apps.os, "geteuid", return_value=0), patch.object(apps, "status", return_value={"canInstall": True, "vscode": None}), patch.object(apps, "run", side_effect=run), patch.object(apps, "download", return_value=json.dumps(metadata).encode()), patch.object(apps, "download_package", return_value="f" * 64):
            with self.assertRaisesRegex(ValueError, "checksum"):
                apps.install({"id": "vscode", "confirmed": True})
        self.assertFalse(any("install" in args for args in calls))

    def test_firefox_wrong_signing_key_never_changes_repository_configuration(self):
        with patch.object(apps.os, "geteuid", return_value=0), patch.object(apps, "status", return_value={"canInstall": True, "firefox": None}), patch.object(apps, "run", side_effect=lambda args, **kw: "fpr:::::::::WRONGKEY:\n" if args[0] == "gpg" else ""), patch.object(apps.shutil, "which", return_value="/usr/bin/gpg"), patch.object(apps, "download", return_value=b"test key"), patch.object(apps, "put_owned_config") as write:
            with self.assertRaisesRegex(ValueError, "signing key"):
                apps.install({"id": "firefox", "confirmed": True})
            write.assert_not_called()

    def test_application_launch_preserves_argument_boundaries_and_sandbox_defaults(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "project with spaces;$(ignored)"
            target.mkdir()
            process = Mock()
            process.wait.return_value = 0
            with patch.object(apps, "status", return_value={"wslg": True, "vscode": "/usr/share/code/code"}), patch.object(apps.subprocess, "Popen", return_value=process) as start:
                apps.launch({"id": "vscode", "path": str(target)})
                self.assertEqual(start.call_args.args[0], ["/usr/share/code/code", "--new-window", str(target)])
                self.assertNotIn("shell", start.call_args.kwargs)

    def test_control_characters_and_special_files_are_not_editor_targets(self):
        for value in ("bad\0path", "bad\npath", "", "/dev/null"):
            with self.assertRaises(ValueError):
                apps.resolve_path(value)

    def test_embedded_installation_requires_confirmation_and_root_before_any_package_command(self):
        with patch.object(apps, "run") as run:
            for options in ({}, {"id": "anything", "confirmed": True}, {"id": "firefox", "confirmed": "true"}):
                with self.assertRaises(ValueError):
                    apps.main("install-embedded", options)
            with patch.object(apps.os, "geteuid", return_value=1000):
                with self.assertRaises(ValueError):
                    apps.main("install-embedded", {"id": "firefox", "confirmed": True})
            run.assert_not_called()

    def test_embedded_installer_only_adds_the_fixed_display_dependencies(self):
        states = iter([{"canInstall": True}, {"graphicsReady": False}, {"graphicsReady": True}])
        with patch.object(apps.os, "geteuid", return_value=0), patch.object(apps, "status", side_effect=lambda: next(states)), patch.object(apps, "run", return_value="") as run, patch.object(apps, "install", return_value={"installed": True}):
            apps.main("install-embedded", {"id": "firefox", "confirmed": True})
            self.assertEqual(run.call_args_list[-1].args[0], ["apt-get", "-o", "DPkg::Lock::Timeout=120", "install", "-y", "--no-install-recommends"] + apps.GRAPHICS_PACKAGES)


if __name__ == "__main__":
    unittest.main(verbosity=2)
