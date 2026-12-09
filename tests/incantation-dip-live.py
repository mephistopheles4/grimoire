# Claim 10 of incantation C24: the real dip-worker.py against the runner's own sound,
# in check.yml. It changes levels, so it runs nowhere else.
#   python -I incantation-dip-live.py <dip-worker.py>
# Linux: a PulseAudio server with a null sink must run. The stream is pacat under
# another name, since the worker never lowers pacat itself. macOS: the volume of
# the runner's default output.
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

if os.environ.get("GITHUB_ACTIONS") != "true":
    sys.exit("this test changes sound levels: it runs on a CI runner only")

sys.dont_write_bytecode = True
WORKER = os.path.abspath(sys.argv[1])
MAC = sys.platform == "darwin"
folder = tempfile.mkdtemp()
os.mkdir(os.path.join(folder, "run"))
with open(os.path.join(folder, "key"), "w", encoding="ascii") as f:
    f.write("ab" * 32)

if MAC:
    spec = importlib.util.spec_from_file_location("dip_worker", WORKER)
    w = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(w)
    mac = w.Mac(6.0)

    def output():
        return next(s for s in mac.streams() if s.live == mac.default)

    def level():
        return output().level[0]

    def move(value):
        mac.put(output(), [value] * len(output().level))

    START, MOVED, LOW, LIFT, NEAR = -4.0, -20.0, -10.0, 6.0, 0.3
    move(START)
else:
    other = os.path.join(folder, "other")
    shutil.copy(shutil.which("pacat"), other)
    program = subprocess.Popen([other, "--playback", "--raw", "/dev/zero"])
    time.sleep(1)

    def stream():
        got = subprocess.run(["pactl", "--format=json", "list", "sink-inputs"], capture_output=True, check=True)
        return next(s for s in json.loads(got.stdout) if s["properties"].get("application.process.binary") == "other")

    def level():
        values = {v["value"] for v in stream()["volume"].values()}
        assert len(values) == 1, values
        return values.pop()

    def move(value):
        subprocess.run(["pactl", "set-sink-input-volume", str(stream()["index"]), str(value)], check=True)

    START, MOVED, LOW, LIFT, NEAR = 65536, 30000, 52057, 0, 64


def is_at(want, what):
    """The level gets there within two seconds."""
    end = time.monotonic() + 2
    while abs(level() - want) > NEAR and time.monotonic() < end:
        time.sleep(0.05)
    assert abs(level() - want) <= NEAR, f"{what}: {level()}, not {want}"
    print(f"{what}: {level()}")


class Worker:
    def __init__(self):
        self.child = subprocess.Popen([sys.executable, "-I", WORKER, "6"], cwd=folder, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)
        assert self.child.stdout.readline() == "ready\n"
        self.n = 0

    def down(self):
        self.n += 1
        t = time.monotonic()
        self.child.stdin.write(f"down {self.n}\n")
        word, n, dB = self.child.stdout.readline().split()
        print(f"answered {word} {n} {dB} in {(time.monotonic() - t) * 1000:.0f} ms")
        assert (word, n) == ("down", str(self.n)) and abs(float(dB) - LIFT) <= NEAR, (word, n, dB)

    def up(self):
        self.child.stdin.write("up\n")


is_at(START, "at the start")
first = Worker()
first.down()
is_at(LOW, "down")
first.up()
is_at(START, "up")
first.down()
is_at(LOW, "down again")
first.child.kill()
first.child.wait()
is_at(LOW, "the worker was killed")
second = Worker()
is_at(START, "and started again")
second.down()
is_at(LOW, "down")
move(MOVED)
time.sleep(0.7)
second.up()
second.down()  # its answer comes after the `up` was done, and it lowers from the moved level
second.up()
time.sleep(0.5)
is_at(MOVED, "moved while down, then up")
move(START)
second.child.terminate()  # ignored: only stdin closing ends it
second.down()
second.child.stdin.close()
assert second.child.wait(timeout=5) == 0
is_at(START, "stdin closed while down")
assert not os.path.exists(os.path.join(folder, "run", "dip.json"))
if not MAC:
    program.kill()
shutil.rmtree(folder)
