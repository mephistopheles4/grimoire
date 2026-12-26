# Speaks every line of lines.json with Phonon, on this machine, and writes one
# WAV a line and voice.js: each line's length and its loudness, frame by frame,
# for the creature and the meters. make.mts runs it with Incantation's own
# Python runtime, offline: the model and Everly come from that runtime, and
# the other voices from the files make.mts fetched and checked.
#
#   python voices.py <lines.json> <out folder> <voice folder>
import onnxruntime

onnxruntime.disable_telemetry_events()

import json, os, sys, wave

os.environ["HF_HUB_OFFLINE"] = "1"
import numpy as np
import ptts

FPS = 30
SEED = 7  # a line of lines.json may name its own, when this one gives a take that is hard to follow
SPEECH = 0.141  # how loud every line's speech is made, as RMS: about -18 LUFS
CEILING = 0.85  # no sample above -1.4 dBFS

lines_path, out_dir, voice_dir = sys.argv[1:4]
script = json.load(open(lines_path, encoding="utf-8"))
cloud_roles = set((script.get("cloud") or {}).get("roles", {}))
cloud_index = os.path.join(os.path.dirname(voice_dir), "cloud", "index.json")
cloud_files = json.load(open(cloud_index, encoding="utf-8")) if cloud_roles else {}
tts = ptts.TTS(lang="en")
known = set(tts.voices)
for who, name in sorted(script["voices"].items()):
    if who in cloud_roles or name in known or name == "Everly":
        continue
    path = os.path.join(voice_dir, name + ".safetensors")
    tts.add_voice(name, path)

rate = tts.sample_rate


def read_cloud(path):
    # The WAV make.mts kept from OpenRouter: 16-bit mono. Brought to Phonon's rate, so every line
    # is mixed and measured the same way.
    with wave.open(path, "rb") as w:
        assert w.getnchannels() == 1 and w.getsampwidth() == 2, path
        src = w.getframerate()
        a = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768
    if src != rate:
        n = int(round(len(a) * rate / src))
        a = np.interp(np.linspace(0, len(a) - 1, n), np.arange(len(a)), a).astype(np.float32)
    return a


def leveled(a):
    # The voices come at levels up to 14 dB apart. Each line is brought to one level, measured where it
    # speaks and not in its pauses, and the few peaks above the ceiling are bent under it, not cut.
    step = rate // FPS
    frames = np.array([np.sqrt(np.mean(a[i : i + step] ** 2)) for i in range(0, len(a), step)])
    spoken = frames[frames > 0.1 * frames.max()]
    a = a * (SPEECH / np.sqrt(np.mean(spoken**2)))
    knee = 0.65
    over = np.abs(a) > knee
    room = CEILING - knee
    a[over] = np.sign(a[over]) * (knee + room * np.tanh((np.abs(a[over]) - knee) / room))
    return a.astype(np.float32)


report = {}
for line in script["lines"]:
    voice = script["voices"][line["who"]]
    if line["who"] in cloud_roles:
        a = read_cloud(cloud_files[line["id"]])
    else:
        a = np.asarray(tts.synth(line["text"], voice=voice, seed=line.get("seed", SEED)), dtype=np.float32)
    # Trim the silence the model leaves at each end, then keep 60 ms of air.
    loud = np.nonzero(np.abs(a) > 0.01)[0]
    if loud.size:
        pad = int(0.06 * rate)
        a = a[max(0, loud[0] - pad) : loud[-1] + pad]
    a = leveled(a)
    pcm = (np.clip(a, -1.0, 1.0) * 32767).astype("<i2")
    with wave.open(os.path.join(out_dir, line["id"] + ".wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    step = rate // FPS
    frames = [float(np.sqrt(np.mean(a[i : i + step] ** 2))) for i in range(0, len(a), step)]
    top = max(frames) or 1.0
    report[line["id"]] = {
        "who": line["who"],
        "seconds": round(len(a) / rate, 3),
        "levels": [round(min(1.0, f / top * 1.15), 3) for f in frames],
    }
    print(f'{line["id"]} {voice:8} {len(a) / rate:5.2f}s  {line["text"]}', flush=True)

with open(os.path.join(out_dir, "voice.js"), "w", encoding="utf-8") as f:
    f.write("// Written by make.mts voices: each line's length and its loudness at %d frames a second.\n" % FPS)
    f.write("window.VOICE = " + json.dumps({"fps": FPS, "lines": report}) + ";\n")
