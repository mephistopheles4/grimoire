# French worker (docs/spec/incantation/03-modules.md). Loads Kyutai's Pocket TTS with its small French model once and keeps
# it warm across turns. One JSON line in per request, one JSON line out:
#   {"text": ...}  ->  {"ok": true, "rate": n, "pcm": base64 16-bit mono, "ms": n} or {"ok": false}
#                      with "voice", the line is in that voice (french-voices.mjs), else in the default one.
#                      "ms" is what making the line took, so a page can say how fast this computer is
#   {"which": ...} ->  {"ok": true, "lang": "fr" or "en"}, the language of a line, by its own words
# Exits when stdin closes, so it ends with the listener. It never fetches: french.yaml names the files of the folder given
# as the first argument, which the installer fills from pinned files, and a voice is a name there, never a path.
#
# The voice garbles digits, so `spoken` turns every number into words first and no digit reaches the voice. The words
# come from unicode-rbnf. The shapes round them (a time, a date, a price, a phone number, a version) are here, since
# no package found covers them (GRIM-823).
#
# This module loads with nothing but the standard library, so a test can import it for `spoken` and `chunks`.
import re
import unicodedata

# ---- numbers into words ----------------------------------------------------

GAP = "[ \u00a0\u202f]"  # a plain, a no-break and a narrow no-break space: French puts one before h, % and $
MONTHS = "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split()
# What follows a number: one of it, several of it, and whether the word is feminine.
UNITS = {
    "%": ("pour cent", "pour cent", False),
    "°C": ("degré", "degrés", False), "°F": ("degré Fahrenheit", "degrés Fahrenheit", False), "°": ("degré", "degrés", False),
    "ms": ("milliseconde", "millisecondes", True), "µs": ("microseconde", "microsecondes", True),
    "min": ("minute", "minutes", True), "s": ("seconde", "secondes", True), "j": ("jour", "jours", False),
    "Ko": ("kilooctet", "kilooctets", False), "ko": ("kilooctet", "kilooctets", False), "Mo": ("mégaoctet", "mégaoctets", False),
    "Go": ("gigaoctet", "gigaoctets", False), "To": ("téraoctet", "téraoctets", False),
    "KB": ("kilooctet", "kilooctets", False), "kB": ("kilooctet", "kilooctets", False), "MB": ("mégaoctet", "mégaoctets", False),
    "GB": ("gigaoctet", "gigaoctets", False), "TB": ("téraoctet", "téraoctets", False),
    "km²": ("kilomètre carré", "kilomètres carrés", False), "m²": ("mètre carré", "mètres carrés", False),
    "m³": ("mètre cube", "mètres cubes", False), "km": ("kilomètre", "kilomètres", False), "m": ("mètre", "mètres", False), "cm": ("centimètre", "centimètres", False),
    "mm": ("millimètre", "millimètres", False), "kg": ("kilo", "kilos", False), "g": ("gramme", "grammes", False),
    "L": ("litre", "litres", False), "px": ("pixel", "pixels", False),
    "Hz": ("hertz", "hertz", False), "kHz": ("kilohertz", "kilohertz", False), "MHz": ("mégahertz", "mégahertz", False),
    "GHz": ("gigahertz", "gigahertz", False),
    "h": ("heure", "heures", True), "km/h": ("kilomètre à l'heure", "kilomètres à l'heure", False),
}
# Feminine words written whole: 1 heure is une heure, and 21 lignes vingt-et-une lignes.
WORDS = r"(?=" + GAP + r"(?:heure|minute|seconde|journée|semaine|année|foi|ligne|page|tâche|erreur)s?" + r"(?!\w))"
MONEY = {"$": ("dollar", "cent"), "€": ("euro", "centime")}
LONG = 15  # a longer run of digits is read digit by digit

_engine = None


def _rbnf():
    global _engine
    if _engine is None:
        from unicode_rbnf import RbnfEngine

        _engine = RbnfEngine.for_language("fr")
    return _engine


def count(n, feminine=False):
    """A whole number in words: 21 is vingt-et-un, or vingt-et-une before a feminine word."""
    forms = _rbnf().format_number(int(n)).text_by_ruleset
    return forms["spellout-cardinal-feminine" if feminine else "spellout-cardinal-masculine"]


def one_by_one(digits):
    return " ".join(count(d) for d in digits)


def whole(digits, feminine=False):
    """A run of digits: as a number, or digit by digit when it is very long or starts with a zero (007)."""
    if len(digits) > LONG:
        return ", ".join(one_by_one(digits[i:i + 5]) for i in range(0, len(digits), 5))
    if len(digits) > 1 and digits[0] == "0":
        return one_by_one(digits)
    return count(digits, feminine)


def after_comma(digits):
    """What follows a decimal comma: 05 is zéro cinq, 25 is vingt-cinq, and more than three are read one by one."""
    rest = digits.lstrip("0")
    if len(rest) > 3:
        return one_by_one(digits)
    return " ".join(["zéro"] * (len(digits) - len(rest)) + ([count(rest)] if rest else []))


def ordinal(digits, feminine=False):
    if int(digits) == 1:
        return "première" if feminine else "premier"
    word = count(digits)
    # quatre-vingts and deux cents lose their s, quatre its e; cinq gains a u and neuf changes its f.
    if re.search(r"(?:vingts|cents|millions|milliards)$", word):
        word = word[:-1]
    if word.endswith("cinq"):
        return word + "uième"
    if word.endswith("neuf"):
        return word[:-1] + "vième"
    return (word[:-1] if word.endswith("e") else word) + "ième"


NUMBER = r"\d{1,3}(?:" + GAP + r"\d{3})+(?!\d)|\d+"
AMOUNT = r"(?P<sign>(?<![\w)])[-\u2212])?(?P<int>" + NUMBER + r")(?:(?P<sep>[.,])(?P<frac>\d+))?"


def _amount(m, feminine=False):
    """The words of an AMOUNT match, and whether the word after it is plural."""
    digits = re.sub(r"\D", "", m["int"])
    words = whole(digits, feminine)
    if m["frac"]:
        words += (" virgule " if m["sep"] == "," else " point ") + after_comma(m["frac"])
    if m["sign"]:
        words = "moins " + words
    return words, len(digits) > LONG or int(digits) >= 2


def _de(digits):
    """un million de dollars: a round million or milliard takes `de`."""
    return "de " if len(digits) <= LONG and int(digits) >= 10**6 and int(digits) % 10**6 == 0 else ""


def _money(m):
    name, small = MONEY[m["cur"]]
    frac = m["frac"]
    if frac and len(frac) > 2:
        words, plural = _amount(m)
        return f"{words} {name}{'s' if plural else ''}"
    digits = re.sub(r"\D", "", m["int"])
    cents = int(frac.ljust(2, "0")) if frac else 0
    parts = []
    if cents == 0 or digits.strip("0"):
        plural = len(digits) > LONG or int(digits) >= 2
        parts.append(f"{whole(digits)} {_de(digits)}{name}{'s' if plural else ''}")
    if cents:
        parts.append(f"{count(cents)} {small}{'s' if cents >= 2 else ''}")
    return ("moins " if m["sign"] else "") + " et ".join(parts)


def _unit(m):
    one, several, feminine = UNITS[m["unit"]]
    words, plural = _amount(m, feminine)
    de = _de(re.sub(r"\D", "", m["int"])) if not m["frac"] and m["unit"] != "%" else ""
    return f"{words} {de}{several if plural else one}"


def _time(m):
    hour, minute, second = int(m["h"]), int(m["m"] or 0), int(m["s"] or 0)
    said = {0: "minuit", 12: "midi"}.get(hour) or f"{count(hour, True)} heure{'s' if hour > 1 else ''}"
    if minute:
        said += f" {count(minute, True)}"
    if second:
        said += f"{'' if minute else ' zéro minute'} et {count(second, True)} seconde{'s' if second > 1 else ''}"
    return said


def _date(day, month, year, was):
    day, month = int(day), int(month)
    if not (1 <= day <= 31 and 1 <= month <= 12):
        return was
    return f"{'premier' if day == 1 else count(day)} {MONTHS[month - 1]} {count(year)}"


def _phone(m):
    groups = re.findall(r"\d+", m[0])
    if len(groups) == 1:
        groups = [groups[0][:3], groups[0][3:6], groups[0][6:]]
    return ", ".join(one_by_one(g) for g in groups)


def _phone_fr(m):
    digits = re.sub(r"\D", "", m[0])
    lead = "plus trente-trois, " if m[0].startswith("+") else ""
    digits = digits[2:] if lead else digits
    first, rest = (digits[0], digits[1:]) if lead else (digits[:2], digits[2:])
    pairs = [first] + [rest[i:i + 2] for i in range(0, len(rest), 2)]
    return lead + ", ".join(whole(p) for p in pairs)


def _dotted(m):
    lead = f"{m['v']} " if m["v"] else ""
    return lead + " point ".join(whole(p) for p in m["n"].split("."))


def _range(m):
    a, b = m["a"], m["b"]
    return f"{whole(a)} à {whole(b)}" if len(a) <= LONG and len(b) <= LONG and int(a) < int(b) else f"{whole(a)}, {whole(b)}"


_UNIT = "|".join(sorted(map(re.escape, UNITS), key=len, reverse=True))
END = r"(?![\w°])"
# In order: a shape that holds another comes first. A repeat inside a repeat always starts with a
# separator, so a line can be read only one way and no pattern goes back over it.
RULES = [(re.compile(p), f) for p, f in [
    # 27/12/2026 is read day first, 2026-12-27 year first.
    (r"(?<![\w/.-])(\d{4})-(\d{2})-(\d{2})(?![\w/-])", lambda m: _date(m[3], m[2], m[1], m[0])),
    (r"(?<![\w/.-])(\d{1,2})/(\d{1,2})/(\d{4})(?![\w/-])", lambda m: _date(m[1], m[2], m[3], m[0])),
    # 514 555-0199, 1-800-555-0199, +1 (514) 555-0199, then 06 12 34 56 78 and +33 6 12 34 56 78.
    (r"(?<![\w.,-])(?:\+?1[ \u00a0.-]?)?(?:\(\d{3}\)[ \u00a0]?|\d{3}[ \u00a0.-])\d{3}[ \u00a0.-]\d{4}(?![\w-]|[.,]\d)", _phone),
    (r"(?<![\w.,-])[2-9]\d{9}(?![\w-]|[.,]\d)", _phone),
    (r"(?<![\w.,+-])(?:\+33[ \u00a0]?[1-9]|0[1-9])(?:[ \u00a0.-]?\d{2}){4}(?![\w-]|[.,]\d)", _phone_fr),
    # 10-20 min, 9-17 h, 10-20 $ and 3/4 min, before the second number is read with its unit.
    (r"(?<![\w.,/-])(\d+)([-\u2013/])(?=\d+(?:[.,]\d+)?" + GAP + r"?(?:" + _UNIT + r"|[$€])" + END + r")", lambda m: f"{whole(m[1])} {'sur' if m[2] == '/' else 'à'} "),
    # 14 h 45, 14h45, 14:45, 14:45:10, 21 h. The first has an `s` that never matches, since `_time` asks for one.
    (r"(?<![\w.,:])(?P<h>[01]?\d|2[0-3])" + GAP + r"?h(?:" + GAP + r"?(?P<m>[0-5]\d)(?:" + GAP + r"?min)?(?P<s>(?!))?)?" + END, _time),
    (r"(?<![\w.,:])(?P<h>[01]?\d|2[0-3]):(?P<m>[0-5]\d)(?::(?P<s>[0-5]\d))?(?![\w:])", _time),
    # 12,50 $ and $12.50.
    (AMOUNT + GAP + r"?(?P<cur>[$€])", _money),
    (r"(?P<sign>(?<![\w)])[-\u2212])?(?P<cur>[$€])" + GAP + r"?(?P<int>" + NUMBER + r")(?:(?P<sep>[.,])(?P<frac>\d+))?", _money),
    # 98,6 %, -12 °C, 219 Mo, 110 ms, and the hours that are no time of day: 48 h.
    (AMOUNT + GAP + r"?(?P<unit>" + _UNIT + r")" + END, _unit),
    # 1e-9, before 1e is read as an ordinal.
    (r"(?<![\w.,])(\d{1,15})[eE]([+-]?)(\d{1,3})" + END, lambda m: f"{whole(m[1])} fois dix puissance {'moins ' if m[2] == '-' else ''}{whole(m[3])}"),
    # 1er, 1re, 2e, 21e, 2nd, 3ème, 3èmes.
    (r"(?<![\w.,])(\d{1,9})(?:ère|re)" + END, lambda m: ordinal(m[1], True)),
    (r"(?<![\w.,])(\d{1,9})(?:er|nde?|[èe]mes?|e)" + END, lambda m: ordinal(m[1])),
    # 4.0.1, v22.11, 192.168.0.1.
    (r"(?<!\d)(?<!\d[.,])(?:\b(?P<v>[vV]))?(?P<n>\d+(?:\.\d+){2,})(?!\d)", _dotted),
    (r"\b(?P<v>[vV])(?P<n>\d+(?:\.\d+)*)(?!\d)", _dotted),
    # 1,250,000 as an English line writes it.
    (r"(?<![\d.,])\d{1,3}(?:,\d{3}){2,}(?!,?\d)", lambda m: whole(m[0].replace(",", ""))),
    (r"(?<![\w.,/-])(?P<a>\d+)[-\u2013](?P<b>\d+)(?![\w/-]|[.,]\d)", _range),
    (r"(?<![\w.,/])(\d+)/(\d+)(?![\w/]|[.,]\d)", lambda m: f"{whole(m[1])} sur {whole(m[2])}"),
    (r"(?<![\w.,])(\d+)" + GAP + r"?[x×]" + END, lambda m: f"{whole(m[1])} fois"),
    (r"(?:#|\b[nN]°)" + GAP + r"?(?=\d)", lambda m: "numéro "),
    # The rest, number by number, with the letter or the dash that touches it kept apart from its words.
    (r"(?<=[^\W\d_])[-_]?(?=\d)", lambda m: " "),
    (AMOUNT + WORDS, lambda m: _amount(m, True)[0] + (" de" if not m["frac"] and _de(re.sub(r"\D", "", m["int"])) else "")),
    (AMOUNT + r"(?P<next>(?=[^\W\d_]))?", lambda m: _amount(m)[0] + (" " if m["next"] is not None else "")),
]]
SMALL = {"²": " au carré", "³": " au cube"}
RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹"


def _power(m):
    return m[0] if m[0] in SMALL else f" puissance {'moins ' if m[1] else ''}{''.join(str(unicodedata.digit(c)) for c in m[2])}{' ' if m[3] else ''}"


def _plain(text):
    """Digits of other scripts become 0 to 9, 10⁶ becomes 10 puissance 6, and a dash a pause."""
    text = re.sub(rf"(?<=[0-9])(⁻?)([{RAISED}]+)(?=(\w?))", _power, text)
    out = []
    for c in text:
        out.append(str(unicodedata.digit(c)) if c.isdigit() and not c.isascii() and c not in SMALL else c)
    return re.sub(GAP + r"*[\u2014\u2015]" + GAP + r"*|" + GAP + r"\u2013" + GAP, ", ", "".join(out))


def spoken(text):
    """The line as the voice is to say it: every number in French words, and no digit left."""
    text = _plain(text)
    for pattern, said in RULES:
        text = pattern.sub(said, text)
    for small, said in SMALL.items():
        text = text.replace(small, said)
    # Nothing above leaves a digit; if one is ever left, it is said alone and never handed to the voice.
    return re.sub(r"\d", lambda m: f" {count(m[0])} ", text)


# ---- the voice -------------------------------------------------------------

SEED = 823  # the same line always sounds the same
PIECE = 48  # tokens: past 50 the model skips words, and pocket-tts adds a capital and a full stop of its own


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
    def __init__(self, folder, first):
        """`first` is the voice of a line that names none."""
        import os

        os.environ["HF_HUB_OFFLINE"] = "1"
        import torch
        from pocket_tts import TTSModel

        self.torch = torch
        settings = os.path.join(os.path.dirname(os.path.abspath(__file__)), "french.yaml")
        os.chdir(folder)  # the settings name the model's files from here
        self.model = TTSModel.load_model(config=settings)
        self.rate = self.model.sample_rate
        self.voices = {}
        self.first = first

    def voice(self, name):
        if not re.fullmatch(r"[a-z_]{1,32}", name):
            raise ValueError("voice")
        if name not in self.voices:
            self.voices[name] = self.model.get_state_for_audio_prompt(f"voices/{name}.safetensors")
        return self.voices[name]

    def speak(self, text, name=None):
        """The line as 16-bit mono sound at `rate`; empty when it holds nothing to say."""
        voice = self.voice(name or self.first)
        text = spoken(text)
        if not any(c.isalnum() for c in text):
            return b""
        self.torch.manual_seed(SEED)
        size = lambda t: self.model.flow_lm.conditioner.tokenizer(t)[0].shape[-1]
        a = self.torch.cat([self.model.generate_audio(voice, piece) for piece in chunks(text, size, PIECE) if any(c.isalnum() for c in piece)])
        # A voice opens with 0.2 to 0.6 s of near silence: 50 ms of it stay.
        loud = (a.abs() > 0.01).nonzero()
        a = a[max(0, int(loud[0]) - self.rate // 20):] if len(loud) else a
        return (a.clamp(-1, 1) * 32767).short().numpy().astype("<i2").tobytes()


def main():
    import base64
    import json
    import sys
    import time

    import py3langid

    py3langid.set_languages(["fr", "en"])
    py3langid.classify("Bonjour.")
    voice = Voice(*sys.argv[1:3])
    voice.speak("Bonjour, il est 9 h.")  # warm: the first line pays for the number words and the models
    out = sys.stdout
    out.write(json.dumps({"ready": True, "rate": voice.rate}) + "\n")
    out.flush()
    sys.stdin.reconfigure(encoding="utf-8", errors="replace")  # Windows would read it in its own code page
    for line in sys.stdin:
        try:
            asked = json.loads(line)
            if "which" in asked:
                reply = {"ok": True, "lang": str(py3langid.classify(asked["which"])[0])}
            else:
                began = time.perf_counter()
                pcm = voice.speak(asked["text"], asked.get("voice"))
                reply = {"ok": True, "rate": voice.rate, "pcm": base64.b64encode(pcm).decode("ascii"), "ms": round((time.perf_counter() - began) * 1000)}
        except Exception:
            reply = {"ok": False}
        out.write(json.dumps(reply) + "\n")
        out.flush()


if __name__ == "__main__":
    main()
