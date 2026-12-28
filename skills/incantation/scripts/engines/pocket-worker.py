# The worker of the languages beside English, and of Pocket TTS's own English (docs/spec/incantation/03-modules.md). It loads Kyutai's Pocket TTS once, then the
# small model of each language when that language is first asked for, and keeps them warm across turns. One JSON line in per
# request, one JSON line out, {"ok": false} for one that failed:
#   {"load": "fr"}               ->  {"ok": true}, with the language ready to speak
#   {"text": ..., "lang": "fr"}  ->  {"ok": true, "rate": n, "pcm": base64 16-bit mono, "ms": n}
#                      with "voice", the line is in that voice, else in the one the language was given with.
#                      "ms" is what making the line took, so a page can say how fast this computer is
#   {"which": ...}               ->  {"ok": true, "lang": ...}, the language of a line, by its own words: English or one of these
# Exits when stdin closes, so it ends with the listener. Its arguments are the folder of the installed languages, which the
# installer fills from pinned files, and the languages as JSON: [{"id", "code", "voice"}]. It never fetches: pocket/<id>.yaml
# names the files of a language's folder, and a voice is a name there, never a path.
#
# The voices garble digits, so pocket/spoken_<code>.py turns every number into words first and no digit reaches a voice.
#
# This module loads with nothing but the standard library, so a test can import it for `chunks` and `spoken_in`.
import importlib
import os
import re
import sys

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "pocket")
KEPT = 2  # languages in memory at once: the one used longest ago makes room, but never English, which any talk comes back to: a load takes seconds


def spoken_in(code):
    """The function that writes a line as that language's voice is to say it."""
    if not re.fullmatch(r"[a-z]{2}", code):
        raise ValueError("code")
    if HERE not in sys.path:
        sys.path.append(HERE)
    return importlib.import_module(f"spoken_{code}").spoken


SEED = 823  # the same line always sounds the same
PIECE = 48  # tokens: past 50 the model skips words, and pocket-tts adds a capital and a full stop of its own
# Characters, once the numbers are words: a line of long numbers grows ten times, and making it would outlast the time limit
# in sherpa.mjs, which ends the worker for every language.
LONGEST = 2000


def chunks(text, size, limit):
    """Cuts a line into pieces of at most `limit` tokens: at the end of a sentence, else at a comma, else at a
    space, else inside a word. The voice loses its way in a longer text. `size` counts the tokens of a text."""
    pieces = [text]
    for cut, glue in ((r"(?<=[.!?…;])\s+", " "), (r"(?<=[,:])\s+", " "), (r"\s+", " "), (r"(?!^)", "")):
        done = []
        for piece in pieces:
            if size(piece) <= limit:
                done.append(piece)
                continue
            kept = ""
            for part in re.split(cut, piece):
                joined = f"{kept}{glue}{part}" if kept else part
                if kept and size(joined) > limit:
                    done.append(kept)
                    kept = part
                else:
                    kept = joined
            done.append(kept)
        pieces = done
    return [p for p in pieces if p.strip()]


class Voice:
    """One language: its model and its voices."""

    def __init__(self, folder, id, code, first):
        """`first` is the voice of a line that names none."""
        import torch
        from pocket_tts import TTSModel

        self.torch = torch
        self.spoken = spoken_in(code)
        self.folder = folder
        os.chdir(folder)  # the settings name the model's files from here
        self.model = TTSModel.load_model(config=os.path.join(HERE, f"{id}.yaml"))
        self.rate = self.model.sample_rate
        self.voices = {}
        self.first = first
        self.speak("9")  # warm: the first line pays for the number words and the model

    def voice(self, name):
        if not re.fullmatch(r"[a-z_]{1,32}", name):
            raise ValueError("voice")
        if name not in self.voices:
            self.voices[name] = self.model.get_state_for_audio_prompt(os.path.join(self.folder, "voices", f"{name}.safetensors"))
        return self.voices[name]

    def speak(self, text, name=None):
        """The line as 16-bit mono sound at `rate`; empty when it holds nothing to say."""
        voice = self.voice(name or self.first)
        text = self.spoken(text)
        if len(text) > LONGEST:
            raise ValueError("too long")
        if not any(c.isalnum() for c in text):
            return b""
        self.torch.manual_seed(SEED)
        size = lambda t: self.model.flow_lm.conditioner.tokenizer(t)[0].shape[-1]
        a = self.torch.cat([self.model.generate_audio(voice, piece) for piece in chunks(text, size, PIECE) if any(c.isalnum() for c in piece)])
        # A voice opens with 0.2 to 0.6 s of near silence: 50 ms of it stay.
        loud = (a.abs() > 0.01).nonzero()
        a = a[max(0, int(loud[0]) - self.rate // 20):] if len(loud) else a
        return (a.clamp(-1, 1) * 32767).short().numpy().astype("<i2").tobytes()


class Voices:
    """The languages in memory, the one used last at the end."""

    def __init__(self, root, languages, make=Voice):
        self.root, self.make = root, make
        self.languages = {language["code"]: language for language in languages}
        self.kept = {}

    def of(self, code):
        voice = self.kept.pop(code, None)
        if voice is None:
            asked = self.languages[code]
            while len(self.kept) >= KEPT:
                del self.kept[next(kept for kept in self.kept if kept != "en")]
            voice = self.make(os.path.join(self.root, asked["id"]), asked["id"], code, asked["voice"])
        self.kept[code] = voice
        return voice


def main():
    import base64
    import json
    import time

    sys.dont_write_bytecode = True  # nothing is written in the skill's folder
    os.environ["HF_HUB_OFFLINE"] = "1"
    import pocket_tts  # noqa: F401  the slow part of a load, done before the ready mark
    import py3langid

    languages = json.loads(sys.argv[2])
    voices = Voices(os.path.abspath(sys.argv[1]), languages)
    py3langid.set_languages(sorted({"en", *(language["code"] for language in languages)}))
    py3langid.classify("Hello.")
    out = sys.stdout
    out.write(json.dumps({"ready": True}) + "\n")
    out.flush()
    sys.stdin.reconfigure(encoding="utf-8", errors="replace")  # Windows would read it in its own code page
    for line in sys.stdin:
        try:
            asked = json.loads(line)
            if "which" in asked:
                reply = {"ok": True, "lang": str(py3langid.classify(asked["which"])[0])}
            elif "load" in asked:
                voices.of(asked["load"])
                reply = {"ok": True}
            else:
                voice = voices.of(asked["lang"])
                began = time.perf_counter()
                pcm = voice.speak(asked["text"], asked.get("voice"))
                reply = {"ok": True, "rate": voice.rate, "pcm": base64.b64encode(pcm).decode("ascii"), "ms": round((time.perf_counter() - began) * 1000)}
        except Exception:
            reply = {"ok": False}
        out.write(json.dumps(reply) + "\n")
        out.flush()


if __name__ == "__main__":
    main()
