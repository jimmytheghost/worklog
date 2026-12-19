"""Publisher tests use disposable static directories and a local Python process in place of SSH."""

import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location("publisher", Path(__file__).parents[1] / "publish-activity.py")
pub = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pub)

FIRST = "2026-12-08T09:00:00Z"
SECOND = "2026-12-08T09:05:00.000Z"
THIRD = "2026-12-08T09:10:00.000Z"
LAST = "2026-12-08T09:30:00.000Z"
BINDING = "f" * 64
SUNO = "3" * 64
PRIVATE = "b" * 64
PUBLIC = "e" * 64


def account(observed=FIRST, tokens=100):
    return {"observedAt": observed, "lifetimeTokens": tokens, "peakDailyTokens": 40,
            "daily": [{"date": "2026-12-08", "tokens": 0}, {"date": "2026-12-09", "tokens": tokens}]}


def credit(observed, remaining):
    return dict(scope="monthly", remaining=remaining, allowance=25, observedAt=observed,
                estimatedResetDate="2026-12-11")


def project(key, name):
    return {"name": name, "key": key, "commits": 1, "pushes": 1, "activity": [
        {"kind": "commit", "date": "2026-12-07", "subject": name + " commit",
         "url": "https://github.com/" + name + "/commit/" + ("a" * 40), "privateData": "EXCLUDED"},
        {"kind": "push", "date": "2026-12-07", "gitKind": "branch_creation", "key": "c" * 64},
    ]}


def fixture(now=FIRST):
    return {"schemaVersion": 1, "publicProjectionVersion": 2, "timeZone": "UTC", "generatedAt": now,
            "coverage": {"agentsFrom": "2026-12-01", "commitsAt": FIRST, "agentsAt": now},
            "accountTokens": account(now), "months": [
                {"month": "2026-12", "tokens": 0, "agentDays": [],
                 "projects": [project(PRIVATE, "Private project " + PRIVATE[:12]), project(PUBLIC, "example/clock")]},
            ]}


class Checks(unittest.TestCase):
    def test_allowlist(self):
        snapshot = fixture()
        snapshot["secret"] = snapshot["coverage"]["accountId"] = "EXCLUDED"
        snapshot["months"][0]["secret"] = "EXCLUDED"
        snapshot["months"][0]["projects"][0]["activity"][0]["subject"] = "EXCLUDED"
        facts = snapshot["accountTokens"]
        facts.update(currentStreakDays=-1, longestStreakDays=False, sourceInstanceId="EXCLUDED")
        facts["daily"][0]["accountId"] = "EXCLUDED"
        facts["daily"].extend([{"date": "2026-12-09", "tokens": 8},
                               {"date": "2026-02-31", "tokens": 10}, {"date": "2026-12-04", "tokens": True},
                               {"date": "2026-01-01", "tokens": -1}, {"date": "2026-12-02", "tokens": 2**56}])
        public = pub.public_snapshot(snapshot)
        self.assertNotIn("EXCLUDED", json.dumps(public))
        self.assertEqual(public["accountTokens"], dict(account(), currentStreakDays=None, longestStreakDays=None,
                                                     daily=[{"date": "2026-12-08", "tokens": 0}]))
        self.assertNotIn("accountTokens", pub.device_activity(snapshot))
        self.assertNotIn("accountTokens", pub.public_snapshot({k:v for k,v in snapshot.items() if k != "accountTokens"}))
        self.assertIsNone(pub.public_snapshot(dict(snapshot, accountTokens=None))["accountTokens"])
        self.assertIsNone(pub.account_tokens(dict(account(), daily=None))["daily"])
        self.assertIsNone(pub.account_tokens(dict(account(), observedAt="invalid")))
        self.assertEqual(public["months"][0]["projects"][0]["activity"][1]["gitKind"], "branch_creation")
        with self.assertRaises(ValueError):
            pub.public_snapshot(dict(snapshot, publicProjectionVersion=1))

    def test_suno_alone_cannot_replace_published_history_with_an_empty_ledger(self):
        source = dict(fixture(), coverage={}, accountTokens=None,
                      sunoCredits=dict(scope="balance", remaining=70, observedAt=FIRST))
        with patch.object(sys, "argv", ["publish", "example", "/example"]), \
                patch.object(pub, "read_local", return_value=source), patch.object(pub, "publish") as send:
            with self.assertRaisesRegex(SystemExit, "No successful source"):
                pub.main()
            send.assert_not_called()

    def test_proof_and_gauge_must_match_observation(self):
        for device in (True, False):
            for proof_at in (FIRST, SECOND, None):
                def source(route, **kw):
                    if route == "/api/website":
                        return fixture()
                    if route == "/api/website/account-binding":
                        return {"observedAt": proof_at, "binding": BINDING}
                    return {}
                args = ["publish", "example", "/example"] + (["--device", "windows-pc"] if device else [])
                with patch.object(sys, "argv", args), patch.object(pub, "read_local", side_effect=source), \
                        patch.object(pub, "public_usage", return_value={"observedAt": SECOND}), \
                        patch.object(pub, "publish") as send:
                    pub.main()
                    _, snapshot, proof = send.call_args.args
                self.assertEqual(proof, BINDING if proof_at == FIRST else None)
                self.assertEqual("accountTokens" in snapshot, not device or proof is not None)
                self.assertIsNone(snapshot.get("usageRemaining"))
                self.assertNotIn(BINDING, json.dumps(snapshot))

    def send_suno(self, current, proof, device=True):
        def source(route, **kw):
            if route == "/api/website":
                return dict(fixture(SECOND), sunoCredits=current,
                            sunoHistory=[dict(credit(FIRST, 10), private="EXCLUDED")])
            if route == "/api/website/suno-binding":
                if isinstance(proof, Exception):
                    raise proof
                return proof
            return {}
        args = ["publish", "example", "/example"] + (["--device", "windows-pc"] if device else [])
        with patch.object(sys, "argv", args), patch.object(pub, "read_local", side_effect=source):
            pub.main()

    def test_suno_proof_is_separate_and_matches_the_offered_reading(self):
        with patch.object(pub, "publish") as send:
            self.send_suno(credit(SECOND, 5), dict(binding=SUNO, observedAt=SECOND, token="EXCLUDED"))
        _, snapshot, codex = send.call_args.args
        pairing = send.call_args.kwargs["suno"]
        self.assertIsNone(codex)
        self.assertNotIn(SUNO, json.dumps(snapshot))
        self.assertNotIn("EXCLUDED", json.dumps([snapshot, pairing]))
        self.assertEqual(pairing, dict(binding=SUNO, observedAt=SECOND))
        self.assertEqual(snapshot["sunoHistory"], [credit(FIRST, 10), credit(SECOND, 5)])

    def test_proof_race_retries_without_erasing_history_and_explicit_opt_out_still_works(self):
        for device in (False, True):
            with patch.object(pub, "publish") as send:
                for proof in (None, dict(binding=SUNO, observedAt=THIRD), dict(binding=SUNO, observedAt=FIRST),
                              dict(binding="bad", observedAt=SECOND), TimeoutError(), ValueError(),
                              pub.HTTPError("local", 503, "Unavailable", None, None)):
                    with self.assertRaisesRegex(SystemExit, "keeping the published data"):
                        self.send_suno(credit(SECOND, 5), proof, device)
                with self.assertRaisesRegex(SystemExit, "keeping the published data"):
                    self.send_suno(credit(THIRD, 5), dict(binding=SUNO, observedAt=THIRD), device)
                send.assert_not_called()
                self.send_suno(None, TimeoutError(), device)
                self.assertIsNone(send.call_args.args[1]["sunoCredits"])
                self.assertNotIn("sunoHistory", send.call_args.args[1])
        with patch.object(pub, "publish") as send:
            legacy = pub.HTTPError("local", 404, "Not found", None, None)
            self.send_suno(credit(SECOND, 5), legacy, False)
            self.assertEqual(send.call_args.args[1]["sunoCredits"], credit(SECOND, 5))
            self.assertIsNone(send.call_args.kwargs["suno"])
            with self.assertRaisesRegex(SystemExit, "keeping the published data"):
                self.send_suno(credit(SECOND, 5), legacy, True)
            send.assert_called_once()

    def test_transfer_reuses_blocks_and_corrects_past_dates(self):
        snapshot = pub.public_snapshot(fixture())
        snapshot["usageHistory"] = [{"observedAt": FIRST, "windows": []}] * 259
        snapshot["sunoHistory"] = [dict(scope="monthly", remaining=15, allowance=20, observedAt=FIRST)] * 259
        snapshot["months"].append({"month": "2026-11", "projects": []})
        cached = pub.available_blocks(snapshot)
        next_version = json.loads(json.dumps(snapshot))
        next_version["generatedAt"] = SECOND
        next_version["months"][1]["tokens"] = 5
        next_version["usageHistory"].append({"observedAt": SECOND, "windows": []})
        next_version["sunoHistory"][-1]["remaining"] = 14
        packet = pub.pack(next_version, cached)
        self.assertLess(len(pub.compact(packet)), len(pub.compact(snapshot)) / 10)
        self.assertEqual(pub.unpack(packet, cached), next_version)


@unittest.skipIf(os.name == "nt", "The SSH destination uses POSIX file locking")
class Host(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        env = patch.dict(os.environ, HOME=str(home))
        env.start()
        self.addCleanup(env.stop)
        self.root = home / "public"
        self.root.mkdir()
        (self.root / "index.html").write_text("fixture")
        self.public = self.root / "activity.json"
        self.devices = self.root / "codex-devices.json"
        self.secret = home / ".worklog-account-binding"
        self.suno_secret = home / ".worklog-suno-binding"
        self.script = [sys.executable, "-B", "-c", pub.remote_source(), str(self.root)]

    def install(self, snapshot, proof=BINDING, device="", guard="", suno=None):
        pub.exchange(self.script + [device, guard], snapshot, proof, suno)

    def share(self, generated, current, history, device="", digest=SUNO, proof_at=None):
        snapshot = (pub.device_activity if device else pub.public_snapshot)(fixture(generated))
        snapshot.update(sunoCredits=current, sunoHistory=history)
        proof = dict(binding=digest, observedAt=proof_at or current["observedAt"]) if current else None
        self.install(snapshot, None if device else BINDING, device=device, suno=proof)
        return json.loads(self.public.read_text())

    def test_verified_suno_devices_merge_once_and_can_withdraw_independently(self):
        first, second, third = credit(FIRST, 20), credit(SECOND, 10), credit(THIRD, 0)
        self.share(FIRST, first, [first])
        self.assertEqual(self.suno_secret.stat().st_mode & 0o777, 0o600)
        duplicate = credit("2026-12-08T09:00:00.000Z", 8)
        actual = self.share(THIRD, dict(third, plan="EXCLUDED"),
                            [duplicate, dict(second, renewsAt=LAST), third], "windows-pc")
        self.assertEqual(actual["generatedAt"], FIRST)
        self.assertEqual(actual["sunoCredits"], third)
        self.assertEqual(actual["sunoHistory"], [first, second, third])
        self.assertEqual(actual["accountTokens"], account())
        self.assertNotIn("suno", self.devices.read_text().lower())
        self.assertNotIn(SUNO, self.public.read_text() + self.devices.read_text())
        self.assertNotIn("EXCLUDED", self.public.read_text() + self.suno_secret.read_text())
        # Primary publication clock is independent of the newer device reading.
        again = self.share(SECOND, second, [first, second])
        self.assertEqual(again["generatedAt"], SECOND)
        self.assertEqual(json.loads(self.suno_secret.read_text())["reports"][""]["generatedAt"], SECOND)
        self.assertEqual(again["sunoCredits"], third)
        self.assertEqual(again["sunoHistory"], [first, second, third])
        self.assertEqual(self.share(SECOND, second, [second], "windows-pc"), again)
        withdrawn = self.share(LAST, None, [], "windows-pc")
        self.assertEqual(withdrawn["sunoCredits"], second)
        self.assertEqual(withdrawn["sunoHistory"], [first, second])
        self.assertNotIn("windows-pc", self.suno_secret.read_text())

    def test_unavailable_primary_preserves_balance_and_pairing_as_other_collectors_advance(self):
        first, third = credit(FIRST, 20), credit(THIRD, 10)
        self.share(FIRST, first, [first])
        self.install(dict(pub.public_snapshot(fixture(SECOND)), sunoUnavailable=True))
        actual = json.loads(self.public.read_text())
        self.assertEqual(actual["generatedAt"], SECOND)
        self.assertEqual(actual["sunoCredits"], first)
        self.assertNotIn("sunoUnavailable", actual)
        self.assertEqual(self.share(THIRD, third, [third], "windows-pc")["sunoHistory"], [first, third])

    def test_secondary_cannot_reactivate_suno_or_cross_an_account_change(self):
        first, second, third = credit(FIRST, 20), credit(SECOND, 10), credit(THIRD, 0)
        initial = self.share(FIRST, first, [first])
        self.assertEqual(self.share(SECOND, second, [second], "windows-pc", proof_at=FIRST), initial)
        self.assertEqual(self.share(THIRD, third, [third], "windows-pc", digest=BINDING), initial)
        replacement = self.share(SECOND, second, [second], digest="5" * 64)
        self.assertEqual(replacement["sunoHistory"], [second])
        self.assertEqual(self.share(LAST, third, [third], "windows-pc"), replacement)
        hidden = self.share(THIRD, None, [])
        self.assertNotIn("sunoCredits", hidden)
        self.assertNotIn("sunoHistory", hidden)
        self.assertFalse(self.suno_secret.exists())
        self.assertEqual(self.share(LAST, third, [third], "laptop", digest="5" * 64), hidden)
        self.assertFalse(self.suno_secret.exists())

    def test_legacy_primary_withdrawal_invalidates_pairing(self):
        self.share(FIRST, credit(FIRST, 10), [])
        removed = pub.public_snapshot(fixture(SECOND))
        self.public.write_text(json.dumps(removed))
        self.assertEqual(self.share(THIRD, credit(THIRD, 5), [], "laptop"), removed)
        self.assertFalse(self.suno_secret.exists())

    def test_unpaired_suno_is_primary_only_and_independent_of_codex_pairing(self):
        expected = dict(scope="monthly", remaining=0, allowance=2500, observedAt=FIRST, resetsAt=LAST)
        private = dict(expected, plan="EXCLUDED", email="EXCLUDED", downloadRemaining=20,
                       totalRemaining=50, user_id="EXCLUDED", access_token="EXCLUDED")
        source = dict(fixture(), sunoCredits=private)
        self.assertEqual(pub.public_snapshot(source)["sunoCredits"], expected)
        self.assertNotIn("sunoCredits", pub.device_activity(source))
        self.install(dict(pub.public_snapshot(source), sunoCredits=private))
        self.assertEqual(json.loads(self.public.read_text())["sunoCredits"], expected)
        self.install(dict(pub.device_activity(fixture(SECOND)), sunoCredits=dict(private, remaining=99),
                          accountTokens=account(SECOND)), BINDING, "windows-pc")
        self.assertNotIn("sunoCredits", self.devices.read_text())
        self.assertEqual(json.loads(self.public.read_text())["sunoCredits"], expected)
        self.install(dict(pub.public_snapshot(fixture(THIRD)), sunoCredits=None))
        self.assertNotIn("sunoCredits", self.public.read_text())
        for extra in (dict(remaining=True), dict(remaining=-1), dict(remaining=2501),
                      dict(observedAt=SECOND), dict(scope="private"), dict(allowance=None)):
            self.assertIsNone(pub.suno_credits(dict(private, **extra), pub.instant(FIRST)))
        balance = pub.suno_credits(dict(private, scope="balance"), pub.instant(FIRST))
        self.assertEqual(balance, dict(scope="balance", remaining=0, observedAt=FIRST))

    def test_suno_history_is_allowlisted_at_both_boundaries_and_clears_on_unshare(self):
        first = dict(scope="monthly", remaining=20, allowance=25, observedAt=FIRST, estimatedResetDate="2026-12-11")
        current = dict(first, remaining=0, observedAt=THIRD)
        raw = [dict(first, observedAt=THIRD), dict(first, observedAt=LAST), None,
               dict(first, scope="balance", observedAt=SECOND), dict(first, observedAt=SECOND, remaining=True),
               first, dict(first, downloadRemaining=12, plan="EXCLUDED", renewsAt=LAST)]
        source = dict(fixture(THIRD), sunoCredits=current, sunoHistory=raw)
        projected = pub.public_snapshot(source)
        self.assertEqual(projected["sunoHistory"], [first, current])
        self.assertNotIn("sunoHistory", pub.device_activity(source))
        for missing in (None, dict(current, allowance=0)):
            self.assertNotIn("sunoHistory", pub.public_snapshot(dict(source, sunoCredits=missing)))
        self.install(dict(projected, sunoHistory=raw))
        self.assertEqual(json.loads(self.public.read_text())["sunoHistory"], [first, current])
        self.install(dict(pub.device_activity(fixture(LAST)), sunoHistory=raw, sunoCredits=current),
                     BINDING, "windows-pc")
        self.assertNotIn("sunoHistory", self.devices.read_text())
        self.assertEqual(json.loads(self.public.read_text())["sunoHistory"], [first, current])
        self.install(dict(pub.public_snapshot(fixture(LAST)), sunoHistory=raw, sunoCredits=None))
        self.assertNotIn("sunoHistory", self.public.read_text())

    def test_suno_estimate_is_a_date_and_yields_to_a_reported_reset(self):
        expected = dict(scope="monthly", remaining=0, allowance=2500, observedAt=FIRST,
                        estimatedResetDate="2026-12-11")
        private = dict(expected, renewsAt="2027-07-11T00:00:00Z", plan="EXCLUDED")
        local = pub.public_snapshot(dict(fixture(), sunoCredits=private))
        self.assertEqual(local["sunoCredits"], expected)
        self.install(dict(local, sunoCredits=private))
        self.assertEqual(json.loads(self.public.read_text())["sunoCredits"], expected)
        for extra in (dict(resetsAt=LAST), dict(scope="balance"), dict(estimatedResetDate=LAST),
                      dict(estimatedResetDate="2026-11-31"), dict(estimatedResetDate="2027-07-11"),
                      dict(estimatedResetDate="2026-10-11"), dict(estimatedResetDate=True)):
            result = pub.suno_credits(dict(private, **extra), pub.instant(FIRST))
            self.assertNotIn("estimatedResetDate", result)
            self.assertNotIn("renewsAt", result)

    def test_cross_device(self):
        self.install(pub.public_snapshot(fixture()))
        self.assertEqual(self.secret.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.secret.read_text(), BINDING)
        device = pub.device_activity(fixture(SECOND))
        device["accountTokens"] = account(SECOND, 140)
        self.install(device, "1" * 64, "windows-pc")
        self.assertEqual(json.loads(self.public.read_text())["accountTokens"], account())
        device["generatedAt"] = THIRD
        device["accountTokens"] = account(THIRD, 180)
        device["usageRemaining"] = {"observedAt": THIRD, "windows": [
            {"durationMinutes": 300, "remainingPercent": 61, "resetsAt": LAST}
        ]}
        self.install(device, BINDING, "windows-pc")
        installed = json.loads(self.public.read_text())
        self.assertEqual(installed["accountTokens"], device["accountTokens"])
        self.assertEqual(installed["usageRemaining"], device["usageRemaining"])
        self.assertEqual(installed["generatedAt"], FIRST)
        self.assertNotIn(BINDING, self.public.read_text() + self.devices.read_text())
        self.assertNotIn("accountTokens", self.devices.read_text())
        self.assertNotIn("usageRemaining", self.devices.read_text())
        self.install(pub.public_snapshot(fixture(SECOND)))
        self.assertEqual(json.loads(self.public.read_text())["accountTokens"], device["accountTokens"])
        self.install(pub.public_snapshot(fixture(LAST)), None)
        self.assertFalse(self.secret.exists())
        self.install(pub.public_snapshot(fixture(FIRST)))
        self.assertEqual(json.loads(self.public.read_text())["generatedAt"], LAST)
        self.assertFalse(self.secret.exists())

    def test_new_account_clears_the_previous_device_pairing(self):
        self.install(pub.public_snapshot(fixture()))
        replacement = pub.public_snapshot(fixture(SECOND))
        replacement["usageRemaining"] = {"observedAt": FIRST, "windows": [
            {"durationMinutes": 300, "remainingPercent": 47, "resetsAt": LAST}
        ]}
        self.install(replacement, "0" * 64)
        device = pub.device_activity(fixture(THIRD))
        device["accountTokens"] = account(THIRD, 180)
        self.install(device, BINDING, "windows-pc")
        updated = json.loads(self.public.read_text())
        self.assertIsNone(updated["usageRemaining"])
        self.assertEqual(updated["accountTokens"], replacement["accountTokens"])
        self.assertEqual(self.secret.read_text(), "0" * 64)

    def test_guard_scrub_legacy_and_rollback(self):
        device = pub.device_activity(fixture())
        legacy = project(PRIVATE, "example/EXCLUDED")
        device["git"]["months"][0]["projects"][0] = legacy
        device["git"]["months"][0]["projects"].append(project("9" * 64, "unknown/EXCLUDED"))
        device["months"][0]["projectDays"] = [
            {"localDate": "2026-12-07", "name": "example/EXCLUDED", "agents": 1, "subagents": 0,
             "tokens": 12, "tokensKnowledge": "complete"}
        ]
        device["privateData"] = "EXCLUDED"
        self.devices.write_text(json.dumps({"schemaVersion": 1, "timeZone": "UTC", "devices": {"windows-pc": device}}))
        self.install(pub.public_snapshot(fixture(SECOND)), guard="guard")
        self.assertEqual(os.readlink(self.devices), "codex-devices-v2.json")
        self.assertNotIn("EXCLUDED", self.devices.read_text())
        sanitized = json.loads(self.devices.read_text())["devices"]["windows-pc"]
        projects = sanitized["git"]["months"][0]["projects"]
        self.assertEqual(len(projects), 3)
        self.assertEqual(projects[0]["activity"][0]["key"], pub.github_digest(PRIVATE + ":" + "a" * 40))
        self.assertNotIn("url", projects[0]["activity"][0])
        self.assertEqual(projects[1]["name"], "example/clock")
        self.assertIsNone(sanitized["months"][0]["projectDays"][0]["name"])
        self.assertEqual(sanitized["months"][0]["projectDays"][0]["tokens"], 12)
        self.install(pub.device_activity(fixture(THIRD)), None, "windows-pc")
        self.install(pub.device_activity(fixture(FIRST)), None, "windows-pc")
        self.install(pub.public_snapshot(fixture(SECOND)), guard="unguard")
        self.assertFalse(self.devices.is_symlink())
        self.assertFalse((self.root / "codex-devices-v2.json").exists())
        self.assertEqual(json.loads(self.devices.read_text())["devices"]["windows-pc"]["generatedAt"], THIRD)

    def test_refuse_unexpected_link(self):
        self.devices.symlink_to("index.html")
        proc = subprocess.run(self.script + ["", "guard"], input=b"", capture_output=True)
        self.assertNotEqual(proc.returncode, 0)
        self.assertEqual((self.root / "index.html").read_text(), "fixture")
        self.assertFalse(self.public.exists())


if __name__ == "__main__":
    unittest.main()
