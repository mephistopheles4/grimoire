# Claims 1 to 5 of incantation C24: the real passes of dip-worker.py, with made-up
# streams in place of the system. Run by tests/incantation-dip.test.mjs as
#   python3 -I tests/incantation-dip-worker.py <dip-worker.py>
# `<this file> <dip-worker.py> serve <folder>` is the worker's own loop on levels
# kept in a file, for the case that kills it.
import importlib.util
import json
import os
import queue
import subprocess
import sys
import tempfile
import threading
import unittest

sys.dont_write_bytecode = True
WORKER = sys.argv.pop(1)
spec = importlib.util.spec_from_file_location("dip_worker", WORKER)
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)


class Made:
    """The made-up part: `put`, `levels` and what went wrong, on rows the test holds."""

    def set_up(self):
        self.rows, self.refuse, self.gone, self.puts, self.folder = {}, set(), False, [], None
        return self

    def put(self, stream, level):
        if stream.live in self.refuse:
            raise OSError("refused")
        if self.folder:  # what the file said when the level was changed
            self.puts.append((stream.live, level, saved(self.folder)))
        self.rows[stream.live]["level"] = list(level)

    def levels(self, streams):
        return {s.live: list(self.rows[s.live]["level"]) for s in streams}

    def done(self):
        pass


class MadeWindows(Made, w.Windows):
    """Rows: program, kind, process, active, muted."""

    default_kind, inputs = "USB", set()

    def read(self):
        if self.gone:
            raise OSError("no answer")
        found = []
        for live, r in self.rows.items():
            text = "{0.0.0}|\\Device\\Volume3\\Apps\\" + r["program"] + "%b{0}"
            found.append((text, live, None, (r.get("kind", "USB"), w.windows_program(text), r.get("process", live), r.get("active", True), r.get("muted", False), r["level"][0])))
        return self.default_kind, found, self.inputs


class MadeLinux(Made, w.Linux):
    clients, recorders, sources = [], [], []

    def ask(self, what):
        if self.gone:
            raise subprocess.CalledProcessError(1, "tool")
        if what != "sink-inputs":
            return {"clients": self.clients, "source-outputs": self.recorders, "sources": self.sources}[what]
        return [
            {"index": int(live), "client": r.get("client"), "owner_module": r.get("owner"), "mute": r.get("muted", False), "volume": {str(i): {"value": v} for i, v in enumerate(r["level"])}, "properties": r["properties"]}
            for live, r in self.rows.items()
        ]


class MadeMac(Made, w.Mac):
    """Rows, by uid: transport, muted, level (None for no volume)."""

    used = "speakers"

    def read(self):
        if self.gone:
            raise OSError("no answer")
        return self.used, [(uid, r.get("transport", "bltn"), r.get("muted", False), r["level"] and list(r["level"])) for uid, r in self.rows.items()], {}


def saved(folder):
    try:
        with open(os.path.join(folder, "run", "dip.json"), encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return []


class Case(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder = self.tmp.name
        os.mkdir(os.path.join(self.folder, "run"))
        with open(os.path.join(self.folder, "key"), "w", encoding="ascii") as f:
            f.write("ab" * 32 + "\n")

    def make(self, kind, rows, **more):
        system = kind(6.0).set_up()
        system.rows = rows
        for k, v in more.items():
            setattr(system, k, v)
        return system, w.Dip(system, self.folder)

    def near(self, system, want):
        for live, level in want.items():
            got = system.rows[live]["level"]
            self.assertEqual(len(got), len(level), live)
            for a, b in zip(got, level):
                self.assertAlmostEqual(a, b, 3, live)


def app(name, **more):
    return {"properties": {"application.process.binary": name, "application.name": name, "module-stream-restore.id": "sink-input-by-application-name:" + name}, "level": [65536, 65536], **more}


LOW = 52057  # 65536, 6 dB lower on the cubic scale


class Claim1(Case):
    def test_lowers_once_and_puts_back_exactly(self):
        for kind, rows, low in (
            (MadeWindows, {"a": {"program": "music.exe", "level": [0.8]}, "b": {"program": "video.exe", "level": [1.0]}}, {"a": [0.401], "b": [0.501]}),
            (MadeLinux, {"1": app("music", level=[65536, 40000]), "2": app("video")}, {"1": [LOW, 31773], "2": [LOW, LOW]}),
            (MadeMac, {"speakers": {"level": [-10.0]}, "usb": {"level": [-3.0, -5.0], "transport": "usb "}}, {"speakers": [-16.0], "usb": [-9.0, -11.0]}),
        ):
            with self.subTest(kind.__name__):
                was = {k: list(r["level"]) for k, r in rows.items()}
                system, dip = self.make(kind, rows)
                lift = dip.down()
                self.assertAlmostEqual(lift, 6.0 if kind is MadeMac else 0.0)
                self.near(system, low)
                self.assertAlmostEqual(dip.down(), lift)
                dip.beat()
                self.near(system, low)
                dip.up()
                self.assertEqual({k: r["level"] for k, r in rows.items()}, was)
                self.assertEqual(saved(self.folder), [])


    def test_a_level_the_system_rounds_is_not_taken_for_the_persons(self):
        system, dip = self.make(MadeMac, {"speakers": {"level": [-10.5]}})
        system.put = lambda stream, level: Made.put(system, stream, [round(v) + 0.5 for v in level])
        system.dB = 6.2
        dip.down()
        low = system.rows["speakers"]["level"][0]
        self.assertGreater(abs(low - -16.7), 0.05, "it was rounded")
        dip.beat()
        dip.up()
        self.near(system, {"speakers": [-9.5]})


class Claim2(Case):
    def test_a_level_moved_in_a_dip_is_kept_and_lowered_from_there_in_the_next(self):
        system, dip = self.make(MadeLinux, {"1": app("music"), "2": app("music")})
        dip.down()
        system.rows["1"]["level"] = [30000, 30000]
        dip.beat()
        dip.down()
        self.near(system, {"1": [30000, 30000], "2": [LOW, LOW]})
        dip.up()
        self.near(system, {"1": [30000, 30000], "2": [65536, 65536]})
        dip.down()
        self.near(system, {"1": [23830, 23830]})
        dip.up()
        self.near(system, {"1": [30000, 30000]})

    def test_a_level_moved_with_no_pass_before_the_up_is_kept(self):
        system, dip = self.make(MadeWindows, {"a": {"program": "music.exe", "level": [1.0]}})
        dip.down()
        system.rows["a"]["level"] = [0.7]
        dip.up()
        self.near(system, {"a": [0.7]})

    def test_macos_answers_for_the_output_in_use_now(self):
        system, dip = self.make(MadeMac, {"speakers": {"level": [-10.0]}, "usb": {"level": [-3.0], "transport": "usb "}})
        self.assertAlmostEqual(dip.down(), 6.0)
        system.rows["speakers"]["level"] = [-8.0]
        self.assertEqual(dip.down(), 0.0)
        system.used = "usb"
        self.assertAlmostEqual(dip.down(), 6.0)
        dip.up()
        self.near(system, {"speakers": [-8.0], "usb": [-3.0]})


class Claim3(Case):
    def test_the_file_names_a_level_before_it_is_changed(self):
        system, dip = self.make(MadeWindows, {"a": {"program": "music.exe", "level": [0.8]}}, folder=self.folder)
        dip.down()
        (_, level, then) = system.puts[0]
        self.assertEqual([(e["before"], e["lowered"]) for e in then], [([0.8], level)])

    def test_with_no_file_to_write_nothing_is_lowered(self):
        system, dip = self.make(MadeWindows, {"a": {"program": "music.exe", "level": [0.8]}})
        os.rmdir(os.path.join(self.folder, "run"))
        self.assertEqual(dip.down(), 0.0)
        self.near(system, {"a": [0.8]})
        os.mkdir(os.path.join(self.folder, "run"))
        dip.beat()
        self.near(system, {"a": [0.401]})

    def test_a_worker_killed_while_down_puts_every_level_back_at_the_next_start(self):
        levels = os.path.join(self.folder, "levels.json")

        def write(rows):
            with open(levels, "w", encoding="utf-8") as f:
                json.dump(rows, f)

        def read():
            with open(levels, encoding="utf-8") as f:
                return {k: r["level"] for k, r in json.load(f).items()}

        def start():
            return subprocess.Popen([sys.executable, "-I", __file__, WORKER, "serve", self.folder], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)

        write({"a": {"program": "music.exe", "level": [0.8]}, "b": {"program": "video.exe", "level": [1.0]}})
        first = start()
        self.assertEqual(first.stdout.readline(), "ready\n")
        first.stdin.write("down 1\n")
        self.assertEqual(first.stdout.readline(), "down 1 0\n")
        low = read()
        self.assertAlmostEqual(low["a"][0], 0.401, 3)
        first.kill()
        first.communicate()
        self.assertEqual(read(), low)
        # The person moves one before the next start.
        write({"a": {"program": "music.exe", "level": [0.6]}, "b": {"program": "video.exe", "level": low["b"]}})
        second = start()
        self.assertEqual(second.stdout.readline(), "ready\n")
        self.assertEqual(read(), {"a": [0.6], "b": [1.0]})
        self.assertEqual(saved(self.folder), [])
        # And stdin closing in the middle of a dip is enough for the levels to come back.
        second.stdin.write("down 1\n")
        self.assertEqual(second.stdout.readline(), "down 1 0\n")
        self.assertAlmostEqual(read()["b"][0], 0.501, 3)
        second.communicate(timeout=10)
        self.assertEqual(read(), {"a": [0.6], "b": [1.0]})


class Claim4(Case):
    def test_a_stream_gone_at_up_is_put_back_when_it_returns(self):
        system, dip = self.make(MadeLinux, {"1": app("music")})
        dip.down()
        music = system.rows.pop("1")
        dip.up()
        self.assertEqual(dip.pause, 5.0, "it goes on looking")
        system.rows["9"] = music
        dip.beat()
        self.near(system, {"9": [65536, 65536]})
        self.assertIsNone(dip.pause)

    def test_two_streams_with_one_id_each_get_their_own_back(self):
        system, dip = self.make(MadeLinux, {"1": app("music"), "2": app("music", level=[40000, 40000])})
        dip.down()
        first = system.rows.pop("1")
        dip.beat()
        system.rows["7"] = first  # it closed, and is back later
        dip.up()
        self.near(system, {"7": [65536, 65536], "2": [40000, 40000]})
        # Both closed, and back in the other order: only the level tells them apart.
        dip.down()
        first, second = system.rows.pop("7"), system.rows.pop("2")
        dip.beat()
        system.rows.update({"8": first, "9": second})
        dip.up()
        self.near(system, {"8": [65536, 65536], "9": [40000, 40000]})

    def test_a_second_stream_the_system_opens_at_the_lowered_level_is_not_lowered_twice(self):
        system, dip = self.make(MadeLinux, {"1": app("browser")})
        dip.down()
        system.rows["2"] = app("browser", level=list(system.rows["1"]["level"]))
        dip.beat()
        self.near(system, {"2": [LOW, LOW]})
        dip.up()
        self.near(system, {"1": [65536, 65536], "2": [65536, 65536]})

    def test_a_stream_that_fails_stops_neither_the_others_nor_the_next_word(self):
        system, dip = self.make(MadeWindows, {"a": {"program": "bad.exe", "level": [1.0]}, "b": {"program": "music.exe", "level": [1.0]}}, refuse={"a"})
        dip.down()
        self.near(system, {"a": [1.0], "b": [0.501]})
        words, said = queue.Queue(), []
        for word in ("down 1", "up", "down 2", None):
            words.put(word)
        w.serve(dip, words, said.append)
        self.assertEqual(said, ["ready", "down 1 0", "down 2 0"])
        self.near(system, {"a": [1.0], "b": [1.0]})

    def test_a_stream_that_cannot_be_put_back_is_tried_again(self):
        system, dip = self.make(MadeWindows, {"a": {"program": "music.exe", "level": [1.0]}})
        dip.down()
        system.refuse = {"a"}
        dip.up()
        self.near(system, {"a": [0.501]})
        system.refuse = set()
        dip.beat()
        self.near(system, {"a": [1.0]})

    def test_a_system_that_stops_answering_is_tried_again(self):
        system, dip = self.make(MadeLinux, {"1": app("music")})
        dip.down()
        system.gone = True
        dip.up()
        self.near(system, {"1": [LOW, LOW]})
        system.gone = False
        dip.beat()
        self.near(system, {"1": [65536, 65536]})

    def test_a_broken_file_is_removed_and_changes_nothing(self):
        path = os.path.join(self.folder, "run", "dip.json")
        good = {"id": "0" * 64, "before": [1.0], "lowered": [0.5]}
        broken = ["{", "{}", "[1]", '[{"id": "%s", "before": [NaN], "lowered": [0.5]}]' % ("0" * 64)]
        broken += [json.dumps([{**good, **more}]) for more in ({"before": [9.0]}, {"before": [1.0, 1.0]}, {"name": "x"})]
        for text in [*broken, json.dumps([good] * 101)]:
            with self.subTest(text[:60]):
                with open(path, "w", encoding="utf-8") as f:
                    f.write(text)
                system, dip = self.make(MadeWindows, {"a": {"program": "music.exe", "level": [0.5]}})
                self.assertEqual(dip.entries, [])
                dip.up()
                self.near(system, {"a": [0.5]})
                self.assertFalse(os.path.exists(path))

    def test_the_file_holds_no_name(self):
        _, dip = self.make(MadeLinux, {"1": app("secretplayer")})
        dip.down()
        with open(os.path.join(self.folder, "run", "dip.json"), encoding="utf-8") as f:
            text = f.read()
        self.assertNotIn("secretplayer", text)
        self.assertEqual([set(e) for e in json.loads(text)], [{"id", "before", "lowered"}])


class Claim5(Case):
    """S3: what is lowered."""

    def lowered(self, system, dip):
        """The names that are lower after two `down`s, each by one dip and no more."""
        was = {k: list(r["level"]) for k, r in system.rows.items() if r["level"]}
        dip.down()
        once = {k: list(system.rows[k]["level"]) for k in was}
        dip.down()
        self.assertEqual({k: system.rows[k]["level"] for k in was}, once)
        self.near(system, {k: was[k] if once[k] == was[k] else system.lowered(was[k]) for k in was})
        low = {k for k in was if once[k] != was[k]}
        self.assertEqual(len(dip.entries), len(low), "nothing else has an entry, as one at level 0 would")
        return low

    def windows(self, rows, **more):
        return self.make(MadeWindows, {k: {"program": k + ".exe", "level": [1.0], **r} for k, r in rows.items()}, **more)

    def test_windows_hardware_default(self):
        rows = {
            "music": {}, "call": {"kind": "BTHHFENUM"}, "game": {"kind": "ROOT"}, "mixer": {"process": 7}, "mixer-in": {"kind": "SWD", "process": 7},
            "ffplay": {}, "FFPLAY": {}, "powershell": {}, "muted": {"muted": True}, "silent": {"level": [0.0]},
        }
        self.assertEqual(self.lowered(*self.windows(rows, inputs={7})), {"music", "call", "mixer"}, "a program on a software output is heard through the mixer")

    def test_windows_software_default(self):
        rows = {
            "game": {"kind": "ROOT"}, "direct": {}, "idle": {"process": 8, "active": False}, "idle-soft": {"kind": "ROOT", "process": 8},
            "mixer": {"process": 7}, "mixer-in": {"kind": "ROOT", "process": 7}, "broadcast": {"process": 9}, "ffplay": {"kind": "ROOT"},
        }
        self.assertEqual(self.lowered(*self.windows(rows, default_kind="ROOT", inputs={9})), {"game", "direct", "idle-soft"})

    def test_windows_with_no_output_lowers_nothing_and_still_puts_back(self):
        system, dip = self.windows({"music": {}})
        dip.down()
        system.default_kind = None
        dip.up()
        self.near(system, {"music": [1.0]})
        self.assertEqual(self.lowered(system, dip), set())

    def test_a_mixer_that_becomes_active_is_put_back(self):
        system, dip = self.windows({"game": {"kind": "ROOT"}, "mixer": {"process": 7}, "mixer-in": {"kind": "ROOT", "process": 7, "active": False}}, default_kind="ROOT")
        dip.down()
        self.near(system, {"game": [0.501], "mixer": [0.501]})
        system.rows["mixer-in"]["active"] = True
        dip.beat()
        self.near(system, {"game": [0.501], "mixer": [1.0], "mixer-in": [1.0]})

    def test_a_default_that_turns_software_lowers_each_program_once(self):
        system, dip = self.windows({"game": {"kind": "ROOT"}, "direct": {}, "mixer": {"process": 7}, "mixer-in": {"kind": "ROOT", "process": 7}})
        dip.down()
        self.near(system, {"game": [1.0], "direct": [0.501], "mixer": [0.501]})
        system.default_kind = "ROOT"
        dip.down()
        self.near(system, {"game": [0.501], "direct": [0.501], "mixer": [1.0]})
        dip.up()
        self.near(system, {"game": [1.0], "direct": [1.0], "mixer": [1.0]})

    def test_linux(self):
        bare = lambda **p: {"properties": p, "level": [65536, 65536]}
        named = lambda index, binary: {"index": index, "properties": {"application.process.binary": binary}}
        rows = {
            "1": app("music"), "2": app("video"), "3": app("ffplay"), "4": app("pacat"), "5": app("music", muted=True), "6": app("music", level=[0, 0]),
            "7": {**bare(**{"node.name": "pw-play"}), "client": "63"},  # named only on its client
            "8": {**bare(**{"node.name": "alsa"}), "client": "80"},  # aplay, on its client
            "9": app("loop", owner="536870915"), "10": bare(**{"node.link-group": "loopback-1", "application.process.binary": "pw-loopback"}),
            "11": bare(**{"node.name": "nobody"}), "12": app("easyeffects"), "13": app("recorder"), "14": app("unowned", owner="4294967295"),
            "15": app("pulse", owner="7", client="95"), "16": app("pulse-loop", owner="8", client="95"),  # as PulseAudio lists them
        }
        made = self.make(
            MadeLinux, rows, clients=[named(63, "pw-cat"), named(80, "aplay"), named(90, "easyeffects"), {**named(95, "pulse"), "owner_module": "7"}],
            recorders=[{"client": "90", "source": 45, "properties": {}}, {"client": None, "source": 46, "properties": {"application.process.binary": "recorder"}}],
            sources=[{"index": 45, "name": "sink.monitor"}, {"index": 46, "name": "mic"}],
        )
        self.assertEqual(self.lowered(*made), {"1", "2", "7", "13", "14", "15"}, "12 records what plays, 13 records a mic")

    def outputs(self):
        return {
            "speakers": {"level": [-10.0]}, "usb": {"level": [-3.0], "transport": "usb "}, "blackhole": {"level": [0.0], "transport": "virt"},
            "both": {"level": [0.0], "transport": "grup"}, "hdmi": {"level": None, "transport": "hdmi"}, "off": {"level": [-5.0], "muted": True},
        }

    def test_macos(self):
        self.assertEqual(self.lowered(*self.make(MadeMac, self.outputs())), {"speakers", "usb"})
        self.setUp()
        self.assertEqual(self.lowered(*self.make(MadeMac, self.outputs(), used="blackhole")), {"blackhole"})

    def test_macos_default_with_no_volume_is_no_way(self):
        system, dip = self.make(MadeMac, self.outputs(), used="hdmi")
        self.assertIsNone(dip.down())
        self.near(system, {"speakers": [-10.0], "usb": [-3.0]})

    def test_macos_default_that_turns_software(self):
        system, dip = self.make(MadeMac, self.outputs())
        dip.down()
        system.used = "blackhole"
        self.assertAlmostEqual(dip.down(), 6.0)
        self.near(system, {"speakers": [-10.0], "usb": [-3.0], "blackhole": [-6.0]})

    def test_a_program_that_starts_during_a_line(self):
        system, dip = self.windows({"music": {}})
        pauses, words = [], ["down 1", queue.Empty, None]

        class Words:
            """Nothing is said for one pause, and the program starts in it."""

            def get(self, timeout):
                pauses.append(timeout)
                word = words.pop(0)
                if word is queue.Empty:
                    system.rows["late"] = {"program": "late.exe", "level": [1.0]}
                    raise queue.Empty
                if word is None:
                    test.near(system, {"late": [0.501]})
                return word

        test = self
        w.serve(dip, Words(), lambda text: None)
        self.assertEqual(pauses, [None, 0.5, 0.5])
        self.near(system, {"late": [1.0]})

    def test_a_mac_output_that_appears_during_a_line_waits_for_the_next(self):
        system, dip = self.make(MadeMac, {"speakers": {"level": [-10.0]}})
        dip.down()
        system.rows["late"] = {"level": [-10.0], "transport": "usb "}
        dip.beat()
        self.near(system, {"late": [-10.0]})
        dip.down()
        self.near(system, {"late": [-16.0]})

    def test_with_no_way_the_answer_is_none(self):
        _, dip = self.make(MadeLinux, {}, gone=True)
        words, said = queue.Queue(), []
        for word in ("down 4", None):
            words.put(word)
        w.serve(dip, words, said.append)
        self.assertEqual(said, ["ready", "none 4"])


class Filed(MadeWindows):
    """Levels in a file, so they outlive a killed worker."""

    def read(self):
        with open(os.path.join(sys.argv[2], "levels.json"), encoding="utf-8") as f:
            self.rows = json.load(f)
        return super().read()

    def put(self, stream, level):
        super().put(stream, level)
        with open(os.path.join(sys.argv[2], "levels.json"), "w", encoding="utf-8") as f:
            json.dump(self.rows, f)


if __name__ == "__main__":
    if sys.argv[1:2] == ["serve"]:
        words = queue.Queue()
        threading.Thread(target=lambda: [words.put(line) for line in sys.stdin] + [words.put(None)], daemon=True).start()
        w.serve(w.Dip(Filed(6.0).set_up(), sys.argv[2]), words, w.say)
    else:
        unittest.main(verbosity=2)
