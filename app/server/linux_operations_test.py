import io
import json
from pathlib import Path
import shlex
import tempfile
import types
import unittest
from unittest.mock import patch

operations = types.ModuleType("solara_operations")
exec(compile(SOLARA_BOOTSTRAP["options"]["source"], "linux_operations.py", "exec"), operations.__dict__)


class OperationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="solara-operations-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.options = {"testHome": str(self.root)}

    def call(self, handler, **values):
        return getattr(operations, handler)({**self.options, **values})

    def manifest(self, value):
        (self.root / "package.json").write_text(json.dumps(value))

    def test_home_boundaries(self):
        (self.root / "outside").symlink_to("/etc", target_is_directory=True)
        for path in ["/etc", str(self.root / "outside"), "../etc"]:
            with self.assertRaises(ValueError):
                self.call("storage", path=path)

    def test_storage_handles_spaces_hidden_and_symlinks(self):
        (self.root / "large folder").mkdir()
        (self.root / "large folder" / "data").write_text("x" * 20000)
        (self.root / ".hidden").write_text("hidden")
        (self.root / "link").symlink_to("/etc", target_is_directory=True)
        result = self.call("storage", path="~")
        names = {item["name"]: item for item in result["entries"]}
        self.assertIn(".hidden", names)
        self.assertFalse(names["link"]["directory"])
        self.assertEqual(names["link"]["sizeBytes"], 0)
        self.assertGreater(names["large folder"]["sizeBytes"], names[".hidden"]["sizeBytes"])

    def test_port_parsing(self):
        sample = b'tcp LISTEN 0 128 [::1]:3000 [::]:* users:(("python3",pid=42,fd=3))\nudp UNCONN 0 0 0.0.0.0:53 0.0.0.0:*\n'
        with patch.object(operations, "run", return_value=(sample, "", 0)):
            value = self.call("ports")["entries"]
        self.assertEqual(value[0]["address"], "::1")
        self.assertEqual(value[0]["pids"], [42])
        self.assertEqual(value[1]["port"], 53)

    def test_service_names_and_core_protection(self):
        for name in ["--now", "../ssh.service", "a.service;id", "a.socket"]:
            with self.assertRaises(ValueError):
                operations.service_name(name)
        for name in ["dbus.service", "systemd-resolved.service", "wsl-pro.service", "ssh.service"]:
            self.assertTrue(operations.protected_service(name))
            with self.assertRaises(ValueError):
                self.call("service_action", unit=name, action="stop", confirmed=True)

    def test_service_confirmation_and_stale_guard(self):
        with patch.object(operations, "run") as execute:
            with self.assertRaises(ValueError):
                self.call("service_action", unit="sample.service", action="stop")
            with patch.object(operations, "service_info", return_value={"version": "new", "startup": "enabled", "controllable": True}):
                with self.assertRaises(ValueError):
                    self.call("service_action", unit="sample.service", action="restart", confirmed=True, version="old")
            execute.assert_not_called()

    def test_services_include_inactive_installed_units(self):
        loaded = [{"unit": "running.service", "load": "loaded", "active": "active", "sub": "running", "description": "Running"},
                  {"unit": "removed.service", "load": "not-found", "active": "inactive", "sub": "dead"}]
        installed = [{"unit_file": name, "state": state} for name, state in [
            ("running.service", "enabled"), ("idle.service", "disabled"),
            ("dbus.service", "static"), ("worker@.service", "disabled"),
            ("blocked.service", "masked-runtime")]]
        replies = [(json.dumps(value).encode(), "", 0) for value in (loaded, installed)]
        with patch.object(operations, "run", side_effect=replies):
            entries = {item["name"]: item for item in self.call("services")["entries"]}
        self.assertTrue(entries["idle.service"]["controllable"])
        self.assertEqual(entries["idle.service"]["active"], "inactive")
        self.assertEqual(entries["running.service"]["active"], "active")
        self.assertNotIn("removed.service", entries)
        for name in ["dbus.service", "worker@.service", "blocked.service"]:
            self.assertFalse(entries[name]["controllable"])

    def test_service_action_fixed_arguments(self):
        detail = {"version": "current", "startup": "enabled", "controllable": True}
        with patch.object(operations, "service_info", return_value=detail), patch.object(operations, "run", return_value=(b"", "", 0)) as execute:
            result = self.call("service_action", unit="sample.service", action="restart", confirmed=True, version="current")
            self.assertTrue(result["ok"])
            self.assertEqual(execute.call_args.args[0], ["systemctl", "restart", "--", "sample.service"])

    def test_project_script_allowlist_and_fingerprint(self):
        self.manifest({"scripts": {"dev": "python3 server.py", "--unsafe": "no"}, "packageManager": "pnpm@9.0.0"})
        with patch.object(operations, "native_tool", side_effect=lambda name: "/usr/bin/" + name):
            details = self.call("project_info", path="~")
            self.assertEqual([item["name"] for item in details["scripts"]], ["dev"])
            result = self.call("project_command", path="~", action="script", name="dev", version=details["version"], confirmed=True)
            self.assertEqual(shlex.split(result["command"]), ["pnpm", "run", "dev"])
            with self.assertRaises(ValueError):
                self.call("project_command", path="~", action="script", name="--unsafe", version=details["version"], confirmed=True)
            self.manifest({"scripts": {"dev": "changed"}})
            with self.assertRaises(ValueError):
                self.call("project_command", path="~", action="script", name="dev", version=details["version"], confirmed=True)

    def test_project_requires_trust_and_linux_runtime(self):
        self.manifest({"scripts": {"test": "echo test"}})
        with patch.object(operations, "native_tool", return_value=None):
            detail = self.call("project_info", path="~")
            self.assertFalse(detail["managerAvailable"])
            with self.assertRaises(ValueError):
                self.call("project_command", path="~", action="script", name="test", version=detail["version"], confirmed=True)
        with self.assertRaises(ValueError):
            self.call("project_command", path="~", action="script", name="test", confirmed=False)

    def test_python_run_quoting_and_discovery(self):
        source = self.root / "hello ' world.py"
        source.write_text("print('ok')")
        detail = self.call("project_info", path="~")
        result = self.call("project_command", path="~", action="python", name=source.name, version=detail["version"], confirmed=True)
        self.assertEqual(shlex.split(result["command"])[1], str(source))
        self.assertTrue(self.call("projects")["projects"])
        with self.assertRaises(ValueError):
            self.call("project_command", path="~", action="python", name="../outside.py", version=detail["version"], confirmed=True)

    def test_malformed_manifest_and_symlink_refused(self):
        self.manifest({"scripts": []})
        with self.assertRaises(ValueError):
            self.call("project_info", path="~")
        (self.root / "package.json").unlink()
        (self.root / "package.json").symlink_to("/etc/hosts")
        with self.assertRaises(ValueError):
            self.call("project_info", path="~")


output = io.StringIO()
result = unittest.TextTestRunner(stream=output, verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(OperationTests))
print(json.dumps({"ok": True, "result": {"passed": result.wasSuccessful(), "tests": result.testsRun, "output": output.getvalue()}}), flush=True)
