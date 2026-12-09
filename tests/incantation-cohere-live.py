# Claims 6 and 7 of docs/spec/0054 on the real model: cohere-worker.py, loaded
# from the installed runtime, hears one line in each language and names it. It
# runs in check.yml, on Linux and macOS, after `runtime install cohere`.
#   <runtime python> -I incantation-cohere-live.py <cohere-worker.py> <model dir> <code>=<wav> ...
# Each wav is 16-bit mono at any rate; it is brought to 16 kHz here.
import base64
import json
import subprocess
import sys
import wave

import numpy as np

WORKER, MODEL = sys.argv[1], sys.argv[2]
LINES = [a.split("=", 1) for a in sys.argv[3:]]
if not LINES:
    sys.exit("name at least one <code>=<wav>")


def pcm16k(path):
    with wave.open(path) as w:
        if w.getnchannels() != 1 or w.getsampwidth() != 2:
            sys.exit(f"{path}: 16-bit mono only")
        rate = w.getframerate()
        x = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float64)
    if rate != 16000:
        n = int(len(x) * 16000 / rate)
        x = np.interp(np.arange(n) * rate / 16000, np.arange(len(x)), x)
    return np.round(x).astype("<i2").tobytes()


p = subprocess.Popen(
    [sys.executable, "-I", WORKER, MODEL],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8",
)
ready = p.stdout.readline().strip()
if json.loads(ready or "{}").get("ready") is not True:
    sys.exit(f"no ready mark: {ready!r}")

failed = False
for code, path in LINES:
    p.stdin.write(json.dumps({"pcm": base64.b64encode(pcm16k(path)).decode()}) + "\n")
    p.stdin.flush()
    reply = json.loads(p.stdout.readline())
    print(f"{code} {path}: {json.dumps(reply, ensure_ascii=False)}")
    if not reply.get("ok") or not reply.get("text", "").strip() or reply.get("lang") != code:
        print(f"FAIL: expected language {code} and some text")
        failed = True

p.stdin.close()
p.wait(timeout=30)
sys.exit(1 if failed else 0)
