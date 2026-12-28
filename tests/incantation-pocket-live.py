# The French voice on its real model: pocket-worker.py speaks, and cohere-worker.py turns each line back into text, which
# must hold the same numbers. tests/incantation-pocket-live.mts runs it on Linux, macOS and Windows.
#   <the languages' python> -I incantation-pocket-live.py <engines dir> <runtime dir> <runtime python> <default voice>
# It prints the speed, the loading time, and the memory with a second language, the English voice and the hearing loaded too.
# That second language is French again under another code: what counts here is the size of its model. No sound is played and no mic is opened.
import base64
import json
import os
import re
import subprocess
import sys
import threading
import time

import numpy as np

ENGINES, RUNTIME, PYTHON, FIRST = sys.argv[1:5]
POCKET, COHERE, PHONON = (os.path.join(ENGINES, f"{name}-worker.py") for name in ("pocket", "cohere", "phonon"))
sys.dont_write_bytecode = True
sys.path.append(os.path.join(ENGINES, "pocket"))
import spoken_fr as w  # noqa: E402

LINES = [
    "Il reste 23 tests, et tout devrait être fini vers 14 h 45.",
    "La réunion est le 27 décembre 2026, à 9 h.",
    "On se revoit le 1er janvier 2027.",
    "Ça coûte 12,50 $ par mois.",
    "Le forfait est à 1 250 $ par année.",
    "98,6 % des tests passent.",
    "La première version est sortie en 1998.",
    "Il fait -12 °C dehors ce matin.",
    "Le fichier fait 219 Mo.",
    "La réponse arrive en 110 ms.",
    "J'ai presque fini, il reste un test…",
]
# Spoken for its time and its end, never judged by a machine: the hearing model adds a digit to it (GRIM-823).
PHONE = "Appelle le 514 555-0199."
LONG = ("Le premier test passe, le deuxième aussi, et je regarde maintenant pourquoi le troisième prend autant de temps. " * 9)[:800]
WHICH = {
    "fr": ["J'ai ouvert la pull request.", "Le build est au vert.", "Tu veux que je continue ?", "Deux tests échouent dans le listener.", "Attention, ça efface le dossier.", "Le commit est push sur origin main."],
    "en": ["I opened the pull request.", "The build is green.", "Shall I merge the main branch?", "Two tests fail in the listener.", "Careful, this deletes the folder.", "The commit is pushed to origin main."],
}
NUMBER_WORDS = set("un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize vingt trente quarante cinquante soixante cent mille virgule midi minuit premier".split())
# Loads French twice, with a line in each: a longer one is cut into pieces of this size, through the worker's own code.
TWICE = """
import importlib.util, json, os, sys
sys.dont_write_bytecode = True
os.environ["HF_HUB_OFFLINE"] = "1"
spec = importlib.util.spec_from_file_location("pocket_worker", os.path.join(sys.argv[1], "pocket-worker.py"))
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)
voices = w.Voices(sys.argv[2], [{"id": "french", "code": code, "voice": sys.argv[3]} for code in ("fr", "xx")], lambda folder, id, code, first: w.Voice(folder, id, "fr", first))
for code in ("fr", "xx", "fr"):
    voices.of(code).speak("Le premier test passe, et je regarde maintenant pourquoi le deuxième prend autant de temps.")
assert len(voices.kept) == 2
print(json.dumps({"ready": True}), flush=True)
sys.stdin.read()
"""
failed = False


def check(what, ok):
    global failed
    print(f"{'ok' if ok else 'FAIL'}: {what}")
    failed = failed or not ok


class Worker:
    def __init__(self, python, *args, **env):
        self.began = time.perf_counter()
        self.most = 0.0
        self.p = subprocess.Popen([python, "-I", *args], env={**os.environ, **env}, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
        if sys.platform == "darwin":
            threading.Thread(target=self.watch, daemon=True).start()
        ready = self.p.stdout.readline()
        if '"ready": true' not in ready:
            sys.exit(f"no ready mark: {ready!r}")
        self.loading = time.perf_counter() - self.began

    def ask(self, request):
        self.p.stdin.write(json.dumps(request, ensure_ascii=False) + "\n")
        self.p.stdin.flush()
        return json.loads(self.p.stdout.readline())

    def watch(self):
        """macOS tells no peak of another process, so the memory held is read four times a second and the most is kept."""
        while self.p.poll() is None:
            self.look()
            time.sleep(0.25)

    def look(self):
        held = subprocess.run(["ps", "-o", "rss=", "-p", str(self.p.pid)], capture_output=True, text=True, timeout=60).stdout
        self.most = max(self.most, int(held or 0) * 1024 / 1e6)

    def end(self):
        self.p.stdin.close()
        self.p.wait(timeout=60)


def peak_mb(worker):
    """The most memory the worker has held, read while it runs."""
    p = worker.p
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        class Counters(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD)] + [
                (n, ctypes.c_size_t)
                for n in ("Peak", "Now", "PeakPaged", "Paged", "PeakNonPaged", "NonPaged", "Pagefile", "PeakPagefile")
            ]

        # A venv's python.exe on Windows starts the real one: ask for the biggest of the two.
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.OpenProcess.restype = wintypes.HANDLE
        k.K32GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD]
        out = subprocess.run(
            ["powershell", "-NoProfile", "-Command", f"(Get-CimInstance Win32_Process -Filter 'ParentProcessId={p.pid}').ProcessId"],
            capture_output=True, text=True, timeout=60,
        ).stdout.split()
        most = 0
        for pid in [p.pid, *map(int, out)]:
            h = k.OpenProcess(0x1000, False, pid)
            c = Counters(cb=ctypes.sizeof(Counters))
            if h and k.K32GetProcessMemoryInfo(h, ctypes.byref(c), c.cb):
                most = max(most, c.Peak)
        return most / 1e6
    if sys.platform == "linux":
        with open(f"/proc/{p.pid}/status") as f:
            return int(re.search(r"VmHWM:\s+(\d+)", f.read())[1]) * 1024 / 1e6
    worker.look()
    return worker.most


def pcm16k(reply):
    x = np.frombuffer(base64.b64decode(reply["pcm"]), dtype="<i2").astype(np.float64)
    n = int(len(x) * 16000 / reply["rate"])
    return np.round(np.interp(np.arange(n) * reply["rate"] / 16000, np.arange(len(x)), x)).astype("<i2").tobytes()


def numbers(text):
    """The number words of a line, in order, whichever way it writes its numbers."""
    words = re.findall(r"[^\W\d_]+", w.spoken(text).lower())
    return [n for n in (re.sub(r"(?<=vingt|.cent)s$", "", x).replace("une", "un") if x != "cents" else x for x in words) if n in NUMBER_WORDS]


# A proxy that is not there: were the worker to fetch anything, it would fail to start.
NOWHERE = "http://127.0.0.1:9"
began = time.perf_counter()
french = Worker(sys.executable, POCKET, os.path.join(RUNTIME, "pocket"), json.dumps([{"id": "french", "code": "fr", "voice": FIRST}]), HTTPS_PROXY=NOWHERE, HTTP_PROXY=NOWHERE, ALL_PROXY=NOWHERE)
check("French loads", french.ask({"load": "fr"}) == {"ok": True})
loading = time.perf_counter() - began
replies, speeds, slowest = [], [], 0.0
for line in [*LINES, PHONE]:
    began = time.perf_counter()
    reply = french.ask({"text": line, "lang": "fr"})
    took = time.perf_counter() - began
    if not reply.get("ok") or not reply.get("pcm"):
        sys.exit(f"no sound for {line!r}")
    seconds = len(base64.b64decode(reply["pcm"])) / 2 / reply["rate"]
    slowest = max(slowest, took)
    speeds.append(seconds / took)
    replies.append(reply)
speed = sorted(speeds)[len(speeds) // 2]
long = french.ask({"text": LONG, "lang": "fr"})
long_seconds = len(base64.b64decode(long.get("pcm", ""))) / 2 / long.get("rate", 1)
word = french.ask({"text": "a" * 150, "lang": "fr"})  # one word with no place to cut it
memory = peak_mb(french)
print(f"loading {loading:.1f} s, speed {speed:.1f}x real time (slowest {min(speeds):.1f}x), slowest line {slowest:.1f} s, memory {memory:.0f} MB")
check("French is faster than real time", speed > 1)
check("the French process stays under 1300 MB", 0 < memory < 1300)
# 800 characters are about 50 s of speech: a line cut short would be far under half of it.
check(f"a line of {len(LONG)} characters is read to its end ({long_seconds:.0f} s of sound)", long.get("ok") and long_seconds > 25)
check("a word of 150 letters is read", word.get("ok") and word.get("pcm"))
check("a line with nothing to say gives no sound", french.ask({"text": " ... ", "lang": "fr"}).get("pcm") == "")
check("a voice that is not there fails alone", french.ask({"text": "Oui.", "lang": "fr", "voice": "../voices/estelle"}) == {"ok": False})
check("a language that is not there fails alone", french.ask({"load": "zz"}) == {"ok": False})
check("a request that is no line fails alone", french.ask({"text": 5, "lang": "fr"}) == {"ok": False} and french.ask({"text": "Oui.", "lang": "fr"}).get("ok"))
for lang, lines in WHICH.items():
    wrong = [line for line in lines if french.ask({"which": line}).get("lang") != lang]
    check(f"{len(lines)} lines are told as {lang} {wrong or ''}", not wrong)
french.end()
check("the worker ends with its stdin", french.p.returncode == 0)

cohere = Worker(PYTHON, COHERE, os.path.join(RUNTIME, "cohere-nano"))
english = Worker(PYTHON, PHONON, HF_HOME=os.path.join(RUNTIME, "hf"), HF_HUB_OFFLINE="1")
english.ask({"text": "The tests pass, and the build is green again."})
for line, reply in zip(LINES, replies):
    heard = cohere.ask({"pcm": base64.b64encode(pcm16k(reply)).decode("ascii")}).get("text", "")
    check(f"{line!r} was heard as {heard!r}", numbers(heard) == numbers(line))
    if line.endswith(" ms."):  # clipped, it was heard as "millions", with the number right
        check("the unit is heard as milliseconds", re.search(r"milli\W?seconde", w.spoken(heard).lower()) is not None)
    if line.endswith("…"):  # the voices of four other languages went on after such a line with words of their own
        check("the voice says nothing after the dots", re.search(r"tests?\W*$", heard) is not None)
# Two languages in one process, as a talk that goes from one to the other has them.
both = Worker(sys.executable, "-c", TWICE, ENGINES, os.path.join(RUNTIME, "pocket"), FIRST)
two = peak_mb(both)
both.end()
held = [two, peak_mb(english), peak_mb(cohere)]
print(f"memory with one language {memory:.0f} MB; with two, English and the hearing: {' + '.join(f'{m:.0f}' for m in held)} = {sum(held):.0f} MB")
# So that a computer with 8 GB keeps more than half of it for everything else.
check("all of it stays under 3000 MB", min(held) > 0 and sum(held) < 3000)
english.end()
cohere.end()
sys.exit(1 if failed else 0)
