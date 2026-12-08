import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location("solara_embedded", Path(__file__).with_name("embedded_apps.py"))
embedded = importlib.util.module_from_spec(spec)
spec.loader.exec_module(embedded)


class EmbeddedApplicationsTest(unittest.TestCase):
    def test_native_apps_never_run_as_root(self):
        with patch.object(embedded.os, "geteuid", return_value=0):
            with self.assertRaisesRegex(ValueError, "regular user"):
                embedded.Session({"id": "firefox"})

    def test_editor_reuses_tabs_without_shell_interpolation_or_sandbox_flags(self):
        session = embedded.Session.__new__(embedded.Session)
        session.identifier = "vscode"
        session.profile = Path("/tmp/owned profile")
        session.proxy_port = 12345
        path = Path("/tmp/中文 project;$(not a command).py")
        args = session.app_args(path, reuse=True)
        self.assertEqual(args[0], "/usr/share/code/code")
        self.assertEqual(args[-1], str(path))
        self.assertIn("--reuse-window", args)
        self.assertIn("--ozone-platform=x11", args)
        self.assertIn("--password-store=gnome-libsecret", args)
        self.assertNotIn("--password-store=basic", args)
        self.assertIn("--proxy-server=http://127.0.0.1:12345", args)
        self.assertNotIn("--no-sandbox", args)
        self.assertNotIn("--disable-workspace-trust", args)
        self.assertIn("--new-window", session.app_args(path))

    def test_private_scheme_handlers_preserve_global_associations_and_forward_only_typed_urls(self):
        with tempfile.TemporaryDirectory(prefix="solara-application-test-") as root:
            home = Path(root)
            config = home / "config"
            config.mkdir()
            original = config / "mimeapps.list"
            original.write_text("[Default Applications]\nx-scheme-handler/http=keep.desktop;\n")
            before = dict(os.environ)
            source = Path(__file__).with_name("embedded_browser.py").read_text()
            session = embedded.Session({"id": "firefox", "profileHome": str(home), "browserSource": source.replace("\n", "\r\n"), "proxyPort": 12345})
            try:
                session.setup_links()
                mime_path = session.mime_path
                self.assertEqual(mime_path.stat().st_mode & 0o777, 0o600)
                self.assertEqual(original.read_text(), "[Default Applications]\nx-scheme-handler/http=keep.desktop;\n")
                self.assertEqual(session.env["HTTPS_PROXY"], "http://127.0.0.1:12345")
                self.assertEqual(os.environ, before)
                wrapper = str(session.directory / "bin/xdg-open")
                self.assertNotIn(b"\r", Path(wrapper).read_bytes())
                value = "https://github.com/solara-test?name=demo&value=%24(not-a-command)"
                response = embedded.subprocess.run([wrapper, value], env=session.env, capture_output=True, timeout=5)
                self.assertEqual(response.returncode, 0)
                connection, _ = session.browser.accept()
                with connection:
                    self.assertEqual(json.loads(connection.recv(16384))["url"], value)
                self.assertEqual(response.stdout, b"")
                self.assertEqual(response.stderr, b"")
                response = embedded.subprocess.run(["/usr/bin/xdg-open", value], env={**session.env, "DISPLAY": ":123"}, capture_output=True, timeout=5)
                self.assertEqual(response.returncode, 0, response.stderr.decode(errors="replace"))
                connection, _ = session.browser.accept()
                with connection:
                    self.assertEqual(json.loads(connection.recv(16384))["url"], value)
                for value in ("javascript:alert(1)", "data:text/html,unsafe", "https://user:password@example.com", "https://example.com/\n"):
                    response = embedded.subprocess.run([wrapper, value], env=session.env, capture_output=True, timeout=5)
                    self.assertEqual(response.returncode, 1)
                    self.assertEqual(response.stderr, b"")
            finally:
                session.dispose()
            self.assertFalse(mime_path.exists())
            self.assertTrue(original.exists())

    def test_browser_and_editor_callbacks_have_fixed_arguments_and_no_shell_or_security_bypass(self):
        session = embedded.Session.__new__(embedded.Session)
        session.profile = Path("/tmp/profile with spaces")
        session.identifier = "firefox"
        session.spawn = Mock(return_value=Mock(wait=Mock(return_value=0)))
        url = "https://github.com/solara-test?state=not-a-real-token&value=%24hello"
        self.assertEqual(session.command({"action": "browse", "url": url}), {"requested": True})
        self.assertEqual(session.spawn.call_args.args[0], ["/usr/bin/firefox", "--profile", str(session.profile), "--new-tab", url])
        self.assertNotIn("--no-remote", session.app_args(None))
        with self.assertRaises(ValueError):
            session.command({"action": "browse", "url": "vscode://sample/callback"})
        session.identifier = "vscode"
        session.command({"action": "browse", "url": "vscode://sample/callback"})
        self.assertEqual(session.spawn.call_args.args[0], ["/usr/share/code/code", "--user-data-dir", str(session.profile), "--open-url", "vscode://sample/callback"])
        with self.assertRaises(ValueError):
            session.command({"action": "browse", "url": "https://github.com"})

    def test_only_a_live_window_on_the_private_display_can_be_activated(self):
        session = embedded.Session.__new__(embedded.Session)
        session.identifier = "firefox"
        session.env = {"DISPLAY": ":123", "XAUTHORITY": "/tmp/private-authority"}
        session.log = tempfile.TemporaryFile()
        try:
            with patch.object(embedded.subprocess, "run", return_value=Mock(stdout="0x0000abcd 0 host Firefox window\ninvalid row\n")) as run:
                self.assertEqual(session.windows(), [{"id": "0x0000abcd", "title": "Firefox window"}])
                with self.assertRaises(ValueError):
                    session.command({"action": "activate", "window": "0x00000001"})
                self.assertFalse(any("-ia" in call.args[0] for call in run.call_args_list))
                session.command({"action": "activate", "window": "0x0000abcd"})
                self.assertEqual(run.call_args.args[0], ["wmctrl", "-ia", "0x0000abcd"])
        finally:
            session.log.close()

    def test_display_source_keeps_unix_only_transport_and_private_portal_environment(self):
        source = Path(__file__).with_name("embedded_apps.py").read_text()
        self.assertIn('"-rfbport", "-1"', source)
        self.assertIn('"-nolisten", "tcp"', source)
        self.assertIn('"-rfbunixmode", "0600"', source)
        self.assertLess(source.index('self.env["DISPLAY"] ='), source.index('self.bus ='))
        for value in ("bad\0path", "bad\npath", "/dev/null"):
            with self.assertRaises(ValueError):
                embedded.resolve_path(value)


if __name__ == "__main__":
    unittest.main(verbosity=2)
