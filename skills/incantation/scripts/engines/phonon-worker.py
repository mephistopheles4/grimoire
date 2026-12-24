# Phonon worker (docs/spec/incantation/03-modules.md). Loads Phonon 31m English once and keeps
# it warm across turns. One JSON line in per reply ({"text": ...}, and "voice"
# for a line in another voice than the one it was started with),
# one JSON line out ({"ok": true, "rate": n, "pcm": base64 16-bit mono} or
# {"ok": false}). Exits when stdin closes, so it ends with the listener.
# Offline: the model and the voice are read from the runtime's own folder, the
# Hugging Face layout under HF_HOME, which the installer fills from pinned files.
import re


def normalize_spoken_text(text):
    """Normalize em dashes, horizontal bars, and spaced en dashes before TTS synthesis."""
    if not isinstance(text, str):
        return ""
    s = text.replace("\r\n", "\n").replace("\r", "\n")
    s = re.sub(r"[ \t]*[\u2014\u2015]+(?=[ \t]*[\"\u201d'\u2019](?:$|[\s,.;:!?]))", "", s)
    s = re.sub(r"([,.;:!?])[ \t]*[\u2014\u2015]+[ \t]*", r"\1 ", s)
    s = re.sub(r"[ \t]*[\u2014\u2015]+[ \t]*([,.;:!?])", r"\1", s)
    s = re.sub(r"^[ \t]*[\u2014\u2015]+[ \t]*", "", s, flags=re.MULTILINE)
    s = re.sub(r"[ \t]*[\u2014\u2015]+[ \t]*$", "", s, flags=re.MULTILINE)
    s = re.sub(r"^[ \t]*\u2013[ \t]*$", "", s, flags=re.MULTILINE)
    s = re.sub(r"[ \t]*[\u2014\u2015]+[ \t]*", ", ", s)
    s = re.sub(r"[ \t]+\u2013[ \t]+", ", ", s)
    return "\n".join(re.sub(r"[ \t]{2,}", " ", line).strip() for line in s.split("\n")).strip()


import onnxruntime

onnxruntime.disable_telemetry_events()

import base64, json, os, sys

os.environ["HF_HUB_OFFLINE"] = "1"
import numpy as np
import ptts

voice = sys.argv[1] if len(sys.argv) > 1 else "Everly"
tts = ptts.TTS(lang="en")
tts.synth("Okay.", voice=voice)  # warm: the first call pays the voice load
out = sys.stdout
out.write(json.dumps({"ready": True, "rate": tts.sample_rate}) + "\n")
out.flush()

for line in sys.stdin:
    try:
        asked = json.loads(line)
        text = normalize_spoken_text(asked["text"])
        if not text:
            reply = {"ok": True, "rate": tts.sample_rate, "pcm": ""}
        else:
            a = tts.synth(text, voice=asked.get("voice") or voice)
            pcm = (np.clip(a, -1.0, 1.0) * 32767).astype("<i2").tobytes()
            reply = {"ok": True, "rate": tts.sample_rate, "pcm": base64.b64encode(pcm).decode("ascii")}
    except Exception:
        reply = {"ok": False}
    out.write(json.dumps(reply) + "\n")
    out.flush()
