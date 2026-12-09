# Turns other programs' sound down while a line plays, and puts it back
# (incantation C24). One script for Windows, macOS and Linux.
#
# Started as `python -I dip-worker.py <dB>`, in the state folder. Words on stdin,
# one a line: `down <n>` and `up`. On stdout: `ready` after the first pass, then
# for each `down <n>` either `down <n> <dB>`, the dB to lift the line by, or
# `none <n>`, when this machine has no way to lower other sound.
#
# Each level is written to run/dip.json before it is changed, so the next start
# puts back what a crash left low. The file holds keyed digests and no name, and
# no name is ever printed. When stdin closes, every level goes back and the
# worker exits, so it outlives a listener that was killed and repairs after it.
# It imports the standard library only and opens no network connection.
import ctypes
import hashlib
import hmac
import json
import math
import os
import queue
import signal
import subprocess
import sys
import threading
import uuid

FILE = os.path.join("run", "dip.json")
MOST = 100  # entries kept at once
DOWN_BEAT = 0.5  # seconds between passes while down
UP_BEAT = 5.0  # and while up with a level still to put back


class Stream:
    """One thing with a level: a program's sound, or on macOS an output.
    `live` names it while it lasts, `id` is the digest of what the system
    remembers its level by, and `named` says S3's rules lower it."""

    def __init__(self, live, text, level, named):
        self.live, self.text, self.level, self.named, self.id = live, text, level, named, None


class Entry:
    def __init__(self, id, before, lowered, live=None, loaded=False):
        self.id, self.before, self.lowered, self.live, self.loaded = id, before, lowered, live, loaded


class Dip:
    """The passes. `system` gives the streams and sets their levels:
      streams()         every Stream there is; raises when the system does not answer
      put(stream, level), levels(streams)  set one; read back, {live: level}
      lowered(level), same(a, b), valid(level)
      default           after streams(), on macOS the live name of the output in use
      way               False when nothing can be lowered; None until that is known
      follows           False when only a `down` may lower anything (macOS)
      done()            the pass is over
    """

    def __init__(self, system, folder="."):
        self.system = system
        self.path = os.path.join(folder, FILE)
        with open(os.path.join(folder, "key"), encoding="ascii") as f:
            self.key = bytes.fromhex(f.read(256).strip())
        if len(self.key) != 32:
            raise ValueError("key")
        self.is_down = False
        self.left = set()  # streams the person moved in this dip
        self.seen = None  # the streams there were when this dip began
        self.unsaved = False
        self.entries = self.load()

    def load(self):
        try:
            with open(self.path, encoding="utf-8") as f:
                given = json.loads(f.read(1_000_000))
            if not isinstance(given, list) or len(given) > MOST:
                raise ValueError("list")
            out = []
            for e in given:
                if not isinstance(e, dict) or set(e) != {"id", "before", "lowered"} or not isinstance(e["id"], str) or len(e["id"]) != 64:
                    raise ValueError("entry")
                for level in (e["before"], e["lowered"]):
                    if not isinstance(level, list) or not 1 <= len(level) <= 64 or any(type(v) not in (int, float) or not math.isfinite(v) for v in level) or not self.system.valid(level):
                        raise ValueError("level")
                if len(e["before"]) != len(e["lowered"]):
                    raise ValueError("channels")
                out.append(Entry(e["id"], e["before"], e["lowered"], loaded=True))
            return out
        except FileNotFoundError:
            return []
        except (OSError, ValueError, RecursionError):
            try:
                os.remove(self.path)
            except OSError:
                pass
            return []

    def save(self):
        """Writes the file whole. False when it cannot be written."""
        tmp = f"{self.path}.{os.getpid()}.tmp"
        try:
            if self.entries:
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump([{"id": e.id, "before": e.before, "lowered": e.lowered} for e in self.entries], f)
                os.replace(tmp, self.path)
            elif os.path.exists(self.path):
                os.remove(self.path)
            self.unsaved = False
        except OSError:
            self.unsaved = True
            try:
                os.remove(tmp)
            except OSError:
                pass
        return not self.unsaved

    def own(self, streams):
        """{live: entry}. An entry whose own stream is here has that one alone.
        Any other goes to a stream with its id, at its lowered level, that has none."""
        owner, here = {}, {s.live: s for s in streams}
        for e in self.entries:
            s = here.get(e.live)
            if s and s.id == e.id:
                owner[s.live] = e
            else:
                e.live = None
        for e in self.entries:
            if e.live is None:
                for s in streams:
                    if s.live not in owner and s.live not in self.left and s.id == e.id and self.system.same(s.level, e.lowered):
                        e.live = s.live
                        owner[s.live] = e
                        break
        return owner

    def put(self, stream, level):
        try:
            self.system.put(stream, level)
            return True
        except (OSError, subprocess.SubprocessError):
            return False  # it closed since it was listed, or the system refused

    def one_pass(self, lower):
        streams = self.system.streams()
        for s in streams:
            s.id = hmac.new(self.key, s.text.encode("utf-8", "replace"), hashlib.sha256).hexdigest()
        owner = self.own(streams)
        before = list(self.entries)
        fresh = []
        if self.is_down and self.seen is None:
            self.seen = {s.live for s in streams}
        for s in streams:
            e = owner.get(s.live)
            if e and not self.system.same(s.level, e.lowered):
                # The person moved it: their level stays, and this dip leaves it alone.
                self.entries.remove(e)
                if self.is_down:
                    self.left.add(s.live)
            elif e and (not self.is_down or (lower and not s.named)):
                if self.put(s, e.before):
                    self.entries.remove(e)
            elif not e and self.is_down and lower and s.named and s.live not in self.left:
                fresh.append(s)
        if not self.is_down:
            # Left over from a run before: its stream is here, at a level the person chose.
            others = {s.id for s in streams if s.live not in owner}
            self.entries = [e for e in self.entries if not (e.loaded and e.live is None and e.id in others)]
        todo = []
        for s in fresh:
            while len(self.entries) >= MOST and any(e.live is None for e in self.entries):
                self.entries.remove(next(e for e in self.entries if e.live is None))
            if len(self.entries) >= MOST:
                break
            # A program that opens one more stream during a dip may get it at the
            # level the system remembers, which is the lowered one: not lowered again.
            twin = next((e for e in self.entries if s.live not in self.seen and e.id == s.id and self.system.same(s.level, e.lowered)), None)
            if twin:
                self.entries.append(Entry(s.id, twin.before, twin.lowered, s.live))
                continue
            e = Entry(s.id, s.level, self.system.lowered(s.level), s.live)
            self.entries.append(e)
            todo.append((s, e))
        if self.entries != before or self.unsaved:
            if not self.save() and todo:
                gone = [e for _, e in todo]
                self.entries = [e for e in self.entries if e not in gone]
                todo = []
        tried = [(s, e) for s, e in todo if self.put(s, e.lowered)]
        if tried:
            now = self.system.levels([s for s, _ in tried])
            rounded = False
            for s, e in tried:
                got = now.get(s.live)
                # A level that still reads as before was not taken, or not yet: the next pass tells.
                if got and got != e.lowered and not self.system.same(got, e.before):
                    e.lowered = got
                    rounded = True
            if rounded:
                self.save()

    def run(self, lower=True):
        """One pass. False when the system did not answer: the next one tries again."""
        try:
            self.one_pass(lower)
            return True
        except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.SubprocessError):
            return False
        finally:
            self.system.done()

    def down(self):
        """The dB to lift the line by, or None when nothing can be lowered here."""
        if not self.is_down:
            self.is_down, self.left, self.seen = True, set(), None
        worked = self.run()
        if not self.system.way:
            return None
        e = next((e for e in self.entries if e.live is not None and e.live == self.system.default), None)
        # Read back by the pass: 0 once the person has moved the output in use.
        return max(0.0, min(b - a for a, b in zip(e.lowered, e.before))) if worked and e else 0.0

    def up(self):
        self.is_down = False
        self.run()

    def beat(self):
        self.run(lower=self.system.follows)

    @property
    def pause(self):
        if self.is_down:
            return DOWN_BEAT
        return UP_BEAT if self.entries or self.unsaved else None


def serve(dip, words, say):
    """Answers each word of the queue `words` until it gives None."""
    dip.up()  # puts back what a crash left low
    say("ready")
    while True:
        try:
            word = words.get(timeout=dip.pause)
        except queue.Empty:
            dip.beat()
            continue
        if word is None:
            dip.up()
            return
        parts = word.split()
        if parts == ["up"]:
            dip.up()
        elif len(parts) == 2 and parts[0] == "down" and parts[1].isdigit():
            lift = dip.down()
            say(f"none {parts[1]}" if lift is None else f"down {parts[1]} {round(lift, 2):g}")


# ---- Windows: each program's sound session ---------------------------------


def software(kind):
    return kind.upper() in ("ROOT", "SWD")


def windows_named(default, outputs, inputs):
    """S3's rule for Windows. `default` is the enumerator name of the default
    output. Each of `outputs` is (kind, program, process, active, muted, level),
    each of `inputs` is the process of an active session on an input. True for
    each output session that is lowered."""
    on_soft = {p for kind, _, p, active, _, _ in outputs if active and software(kind)}
    on_hard = {p for kind, _, p, active, _, _ in outputs if active and not software(kind)}
    named = []
    for kind, program, process, _, muted, level in outputs:
        if program.lower() in ("ffplay.exe", "powershell.exe") or muted or level <= 0 or default is None:
            named.append(False)
        elif not software(default):
            named.append(not software(kind))
        elif software(kind):
            named.append(process not in on_hard)
        else:
            named.append(process not in on_soft and process not in inputs)
    return named


def windows_program(identifier):
    """The file name in a session identifier."""
    return identifier.rsplit("\\", 1)[-1].split("%b")[0]


class Windows:
    follows = True
    default = None
    way = None

    def __init__(self, dB):
        self.factor = 10 ** (-dB / 20)
        self.held = []
        self.com = None

    def lowered(self, level):
        return [v * self.factor for v in level]

    def same(self, a, b):
        return len(a) == len(b) and all(abs(x - y) <= 0.002 for x, y in zip(a, b))

    def valid(self, level):
        return len(level) == 1 and 0 <= level[0] <= 1

    # COM through ctypes: a method is called by its place in the object's table, so
    # each number below belongs to one interface. On every one, 0 is QueryInterface
    # and 2 is Release.
    #   IMMDeviceEnumerator      3 EnumAudioEndpoints, 4 GetDefaultAudioEndpoint
    #   IMMDeviceCollection      3 GetCount, 4 Item
    #   IMMDevice                3 Activate, 4 OpenPropertyStore
    #   IPropertyStore           5 GetValue
    #   IAudioSessionManager2    5 GetSessionEnumerator
    #   IAudioSessionEnumerator  3 GetCount, 4 GetSession
    #   IAudioSessionControl2    3 GetState, 12 GetSessionIdentifier,
    #                            13 GetSessionInstanceIdentifier, 14 GetProcessId
    #   ISimpleAudioVolume       3 SetMasterVolume, 4 GetMasterVolume, 6 GetMute
    @staticmethod
    def guid(text):
        return (ctypes.c_ubyte * 16).from_buffer_copy(uuid.UUID(text).bytes_le)

    @staticmethod
    def call(obj, place, *args):
        """Method `place` of `obj`, with (type, value) pairs. An error raises OSError."""
        table = ctypes.cast(ctypes.cast(obj, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
        result = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, *[t for t, _ in args])(table[place])(obj, *[v for _, v in args])
        if result < 0:
            raise OSError("COM")

    def get(self, obj, place, *args, kind=ctypes.c_void_p):
        value = kind()
        self.call(obj, place, *args, (ctypes.c_void_p, ctypes.addressof(value)))
        return value

    def hold(self, obj):
        """Released when the pass is over."""
        self.held.append(obj)
        return obj

    def query(self, obj, iid):
        g = self.guid(iid)
        return self.hold(self.get(obj, 0, (ctypes.c_void_p, ctypes.addressof(g))))

    def text(self, obj, place):
        value = self.get(obj, place)
        try:
            return ctypes.wstring_at(value.value)
        finally:
            self.ole.CoTaskMemFree(value)

    def start(self):
        self.ole = ctypes.OleDLL("ole32")
        self.ole.CoTaskMemFree.argtypes = [ctypes.c_void_p]
        self.ole.CoTaskMemFree.restype = None
        try:
            self.ole.CoInitializeEx(None, 0)
        except OSError:
            pass  # already set up on this thread
        com = ctypes.c_void_p()
        a, b = self.guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), self.guid("A95664D2-9614-4F35-A746-DE8DB63617E6")  # MMDeviceEnumerator and its interface
        self.ole.CoCreateInstance(a, None, 23, b, ctypes.byref(com))
        self.com = com

    def enumerator(self, device):
        """What the device hangs on: USB, HDAUDIO, ROOT and so on."""

        class Key(ctypes.Structure):
            _fields_ = [("id", ctypes.c_ubyte * 16), ("pid", ctypes.c_ulong)]

        class Value(ctypes.Structure):
            _fields_ = [("type", ctypes.c_ushort), ("pad", ctypes.c_ushort * 3), ("p", ctypes.c_void_p), ("q", ctypes.c_void_p)]

        store = self.hold(self.get(device, 4, (ctypes.c_ulong, 0)))
        key, value = Key(self.guid("a45c254e-df1c-4efd-8020-67d146a850e0"), 24), Value()  # PKEY_Device_EnumeratorName
        self.call(store, 5, (ctypes.c_void_p, ctypes.addressof(key)), (ctypes.c_void_p, ctypes.addressof(value)))
        try:
            return ctypes.wstring_at(value.p) if value.type == 31 and value.p else ""
        finally:
            self.ole.PropVariantClear(ctypes.byref(value))

    def sessions(self, flow):
        """(device, session) for every session on every output (0) or input (1)."""
        devices = self.hold(self.get(self.com, 3, (ctypes.c_int, flow), (ctypes.c_ulong, 1)))
        for i in range(self.get(devices, 3, kind=ctypes.c_uint).value):
            try:
                device = self.hold(self.get(devices, 4, (ctypes.c_uint, i)))
                g = self.guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F")  # IAudioSessionManager2
                manager = self.hold(self.get(device, 3, (ctypes.c_void_p, ctypes.addressof(g)), (ctypes.c_ulong, 23), (ctypes.c_void_p, None)))
                every = self.hold(self.get(manager, 5))
                count = self.get(every, 3, kind=ctypes.c_int).value
            except OSError:
                continue  # the device went away
            for j in range(count):
                try:
                    yield device, self.query(self.hold(self.get(every, 4, (ctypes.c_int, j))), "bfb7ff88-7239-4fc9-8fa2-07c950be9c6d")  # IAudioSessionControl2
                except OSError:
                    continue

    def read(self):
        """(the default output's kind, [(text, live, volume, row)], the inputs' processes)"""
        if self.com is None:
            self.start()
        try:
            default = self.enumerator(self.hold(self.get(self.com, 4, (ctypes.c_int, 0), (ctypes.c_int, 0))))
        except OSError:
            default = None  # no output at all: nothing is lowered, and what was can still go back
        kinds, found = {}, []
        for device, session in self.sessions(0):
            try:
                if device.value not in kinds:
                    kinds[device.value] = self.enumerator(device)
                text = self.text(session, 12)
                live = self.text(session, 13)
                process = self.get(session, 14, kind=ctypes.c_ulong).value
                active = self.get(session, 3, kind=ctypes.c_int).value == 1
                volume = self.query(session, "87CE5498-68D6-44E5-9215-6DA47EF883D8")  # ISimpleAudioVolume
                level = self.get(volume, 4, kind=ctypes.c_float).value
                muted = bool(self.get(volume, 6, kind=ctypes.c_int).value)
            except OSError:
                continue  # it closed while it was read
            found.append((text, live, volume, (kinds[device.value], windows_program(text), process, active, muted, level)))
        inputs = set()
        if default is not None and software(default):
            for _, session in self.sessions(1):
                try:
                    if self.get(session, 3, kind=ctypes.c_int).value == 1:
                        inputs.add(self.get(session, 14, kind=ctypes.c_ulong).value)
                except OSError:
                    continue
        return default, found, inputs

    def streams(self):
        default, found, inputs = self.read()
        self.way = True
        out = []
        for (text, live, volume, row), named in zip(found, windows_named(default, [f[3] for f in found], inputs)):
            s = Stream(live, text, [row[5]], named)
            s.volume = volume
            out.append(s)
        return out

    def put(self, stream, level):
        nobody = self.guid("00000000-0000-0000-0000-000000000000")
        self.call(stream.volume, 3, (ctypes.c_float, level[0]), (ctypes.c_void_p, ctypes.addressof(nobody)))

    def levels(self, streams):
        out = {}
        for s in streams:
            try:
                out[s.live] = [self.get(s.volume, 4, kind=ctypes.c_float).value]
            except OSError:
                pass
        return out

    def done(self):
        while self.held:
            obj = self.held.pop()
            if obj.value:
                try:
                    self.call(obj, 2)
                except OSError:
                    pass


# ---- Linux: each program's stream, through the sound server's own tool ------

TOOL = "/usr/bin/pactl"


def linux_streams(inputs, clients, recorders, sources):
    """S3's rule for Linux, on the four lists the tool gives: the Streams."""

    def properties(item):
        return item.get("properties") or {}

    def owner(item):
        module = str(item.get("owner_module"))
        return None if module in ("None", "", "n/a", "4294967295") else module

    binary = {str(c.get("index")): properties(c).get("application.process.binary") for c in clients}
    # PulseAudio gives a program's stream the module its client came in through. A
    # stream with any other module was made by that module, a loopback for one.
    came_by = {str(c.get("index")): owner(c) for c in clients}

    def program(item):
        return properties(item).get("application.process.binary") or binary.get(str(item.get("client")))

    monitors = {str(s.get("index")) for s in sources if str(s.get("name", "")).endswith(".monitor")}
    mixers = {program(r) for r in recorders if str(r.get("source")) in monitors}
    out = []
    for item in inputs:
        level = [v["value"] for v in (item.get("volume") or {}).values()]
        if not level:
            continue  # it has no level to set
        who = program(item)
        server = owner(item) not in (None, came_by.get(str(item.get("client")))) or bool(properties(item).get("node.link-group"))
        named = not server and bool(who) and who not in ("ffplay", "pacat", "aplay") and who not in mixers and not item.get("mute") and max(level) > 0
        text = properties(item).get("module-stream-restore.id") or f"{properties(item).get('application.name')}\n{who}"
        out.append(Stream(str(item["index"]), text, level, named))
    return out


class Linux:
    follows = True
    default = None
    way = None

    def __init__(self, dB):
        self.factor = 10 ** (-dB / 60)  # the scale is cubic
        os.environ["LC_ALL"] = "C"  # in some other locales the tool writes numbers that are not JSON

    def lowered(self, level):
        return [round(v * self.factor) for v in level]

    def same(self, a, b):
        return len(a) == len(b) and all(abs(x - y) <= 64 for x, y in zip(a, b))

    def valid(self, level):
        return all(type(v) is int and 0 <= v <= 0x7FFFFFFF for v in level)

    def tool(self, *args):
        got = subprocess.run([TOOL, *args], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=2, check=True)
        return got.stdout.decode("utf-8", "replace")

    def ask(self, what):
        return json.loads(self.tool("--format=json", "list", what))

    def streams(self):
        lists = [self.ask(what) for what in ("sink-inputs", "clients", "source-outputs", "sources")]
        self.way = True
        return linux_streams(*lists)

    def put(self, stream, level):
        self.tool("set-sink-input-volume", stream.live, *[str(v) for v in level])

    def levels(self, streams):
        here = {s.live for s in streams}
        return {s.live: s.level for s in linux_streams(self.ask("sink-inputs"), [], [], []) if s.live in here}

    def done(self):
        pass


# ---- macOS: the volume of each output --------------------------------------


def mac_named(default, outputs):
    """S3's rule for macOS. Each of `outputs` is (uid, transport, muted, level), its
    level None when it has no volume. The uids that are lowered, or None when the
    default has no volume: then there is no way."""
    here = next((o for o in outputs if o[0] == default), None)
    if here is None or here[3] is None:
        return None
    soft = ("virt", "grup")
    return {uid for uid, transport, muted, level in outputs if level is not None and not muted and (uid == default or (here[1] not in soft and transport not in soft))}


class Mac:
    follows = False
    default = None
    way = None

    def __init__(self, dB):
        self.dB = dB
        self.audio = None

    def lowered(self, level):
        return [v - self.dB for v in level]

    def same(self, a, b):
        return len(a) == len(b) and all(abs(x - y) <= 0.05 for x, y in zip(a, b))

    def valid(self, level):
        return len(level) <= 2 and all(-300 <= v <= 100 for v in level)

    def start(self):
        audio = ctypes.CDLL("/System/Library/Frameworks/CoreAudio.framework/CoreAudio")
        self.text_lib = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        u32, ptr = ctypes.c_uint32, ctypes.c_void_p
        audio.AudioObjectGetPropertyData.argtypes = [u32, ptr, u32, ptr, ptr, ptr]
        audio.AudioObjectSetPropertyData.argtypes = [u32, ptr, u32, ptr, u32, ptr]
        audio.AudioObjectGetPropertyDataSize.argtypes = [u32, ptr, u32, ptr, ptr]
        audio.AudioObjectIsPropertySettable.argtypes = [u32, ptr, ptr]
        self.text_lib.CFStringGetCString.argtypes = [ptr, ptr, ctypes.c_long, u32]
        self.text_lib.CFStringGetCString.restype = ctypes.c_ubyte
        self.text_lib.CFRelease.argtypes = [ptr]
        self.text_lib.CFRelease.restype = None
        self.audio = audio
        # This process has no run loop, so CoreAudio must use a thread of its own.
        no_loop = ctypes.c_void_p(None)
        audio.AudioObjectSetPropertyData(1, self.address("rnlp"), 0, None, ctypes.sizeof(no_loop), ctypes.byref(no_loop))

    @staticmethod
    def address(selector, scope="glob", element=0):
        return (ctypes.c_uint32 * 3)(int.from_bytes(selector.encode(), "big"), int.from_bytes(scope.encode(), "big"), element)

    def get(self, obj, where, kind):
        value, size = kind(), ctypes.c_uint32(ctypes.sizeof(kind))
        if self.audio.AudioObjectGetPropertyData(obj, where, 0, None, ctypes.byref(size), ctypes.byref(value)):
            return None
        return value

    def uid(self, device):
        ref = self.get(device, self.address("uid "), ctypes.c_void_p)
        if ref is None or not ref.value:
            return None
        text = ctypes.create_string_buffer(1024)
        ok = self.text_lib.CFStringGetCString(ref, text, len(text), 0x08000100)
        self.text_lib.CFRelease(ref)
        return text.value.decode("utf-8", "replace") if ok else None

    def volume(self, device):
        """(the elements its volume is set on, its level in dB), or (None, None)."""
        for elements in ((0,), (1, 2)):
            level = []
            for element in elements:
                where, can = self.address("vold", "outp", element), ctypes.c_ubyte(0)
                if self.audio.AudioObjectIsPropertySettable(device, where, ctypes.byref(can)) or not can.value:
                    break
                value = self.get(device, where, ctypes.c_float)
                if value is None or not math.isfinite(value.value):
                    break
                level.append(value.value)
            if len(level) == len(elements):
                return elements, level
        return None, None

    def read(self):
        """(the default output's uid, [(uid, transport, muted, level)], {uid: (device, elements)})"""
        if self.audio is None:
            self.start()
        size = ctypes.c_uint32(0)
        if self.audio.AudioObjectGetPropertyDataSize(1, self.address("dev#"), 0, None, ctypes.byref(size)):
            raise OSError("CoreAudio")
        ids = (ctypes.c_uint32 * (size.value // 4))()
        if self.audio.AudioObjectGetPropertyData(1, self.address("dev#"), 0, None, ctypes.byref(size), ids):
            raise OSError("CoreAudio")
        used = self.get(1, self.address("dOut"), ctypes.c_uint32)
        if used is None:
            raise OSError("CoreAudio")
        default, outputs, places = None, [], {}
        for device in list(ids)[: size.value // 4]:
            uid = self.uid(device)
            if uid is None:
                continue
            elements, level = self.volume(device)
            if device == used.value:
                default = uid
            transport = self.get(device, self.address("tran"), ctypes.c_uint32)
            muted = self.get(device, self.address("mute", "outp"), ctypes.c_uint32)
            outputs.append((uid, transport.value.to_bytes(4, "big").decode("latin-1") if transport else "", bool(muted and muted.value), level))
            places[uid] = (device, elements)
        return default, outputs, places

    def streams(self):
        self.default, outputs, self.places = self.read()
        named = mac_named(self.default, outputs)
        self.way = named is not None
        return [Stream(uid, uid, level, uid in (named or ())) for uid, _, _, level in outputs if level is not None]

    def put(self, stream, level):
        device, elements = self.places[stream.live]
        for element, v in zip(elements, level):
            value = ctypes.c_float(v)
            if self.audio.AudioObjectSetPropertyData(device, self.address("vold", "outp", element), 0, None, 4, ctypes.byref(value)):
                raise OSError("CoreAudio")

    def levels(self, streams):
        return {s.live: self.volume(self.places[s.live][0])[1] for s in streams}

    def done(self):
        pass


# ---- the process -----------------------------------------------------------


def say(text):
    try:
        sys.stdout.write(text + "\n")
        sys.stdout.flush()
    except (OSError, ValueError):
        pass  # the listener is gone: stdin has closed too, and the levels go back


def main():
    # Ctrl-C and a closing terminal reach this process too. It ends only once
    # stdin closes and the levels are back.
    for number in (signal.SIGINT, signal.SIGTERM, signal.SIGBREAK if sys.platform == "win32" else signal.SIGHUP):
        signal.signal(number, signal.SIG_IGN)
    words = queue.Queue()

    def read():
        # A thread: select does not work on a Windows pipe.
        try:
            for line in sys.stdin:
                words.put(line)
        except (OSError, ValueError):
            pass
        words.put(None)

    threading.Thread(target=read, daemon=True).start()
    system = {"win32": Windows, "darwin": Mac}.get(sys.platform, Linux)
    serve(Dip(system(float(sys.argv[1]))), words, say)
    os._exit(0)


if __name__ == "__main__":
    main()
