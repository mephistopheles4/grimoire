# German for the voice (GRIM-823): what spoken_common.py's shapes say in it. No speaker of German has checked this.
import re

from spoken_common import GAP, Language

MASCULINE = "versuch|schritt|test|punkt|platz|tag|teil|stock|fehler|commit|lauf|monat"
FEMININE = "zeile|woche|runde|version|seite|stunde|minute|sekunde|datei|aufgabe|stelle|änderung|frage|phase"
NEUTER = "mal|kapitel|jahr|quartal|ergebnis"


class German(Language):
    code = "de"
    comma, point, minus, plus, to, of = "Komma", "Punkt", "minus", "plus", "bis", "von"
    by, times, number, squared, cubed, power = "mal", "mal", "Nummer", "hoch zwei", "hoch drei", "hoch"
    rulesets = {None: "spellout-numbering", "m": "spellout-cardinal-masculine", "n": "spellout-cardinal-neuter", "f": "spellout-cardinal-feminine"}
    ordinals = {"e": "spellout-ordinal", "en": "spellout-ordinal-n", "er": "spellout-ordinal-r", "es": "spellout-ordinal-s"}
    has_years = True
    clock_words = "Uhr|h"
    large = {"Tausend": ("tausend", ""), "tausend": ("tausend", ""), "Million": ("Million", ""), "Millionen": ("Millionen", ""), "Mio": ("Millionen", ""), "Mio.": ("Millionen", ""), "Milliarde": ("Milliarde", ""), "Milliarden": ("Milliarden", ""), "Mrd": ("Milliarden", ""), "Mrd.": ("Milliarden", "")}
    parts = ("eine halbe", "einhalb", "ein Viertel", "drei Viertel")
    months = "Januar Februar März April Mai Juni Juli August September Oktober November Dezember".split()
    units = (
        ("Prozent", "Prozent", "n"), ("Grad", "Grad", "m"), ("Grad Fahrenheit", "Grad Fahrenheit", "m"), ("Grad", "Grad", "m"),
        ("Millisekunde", "Millisekunden", "f"), ("Mikrosekunde", "Mikrosekunden", "f"), ("Minute", "Minuten", "f"),
        ("Sekunde", "Sekunden", "f"), ("Stunde", "Stunden", "f"), ("Tag", "Tage", "m"),
        # "Megabyte" can come out as Megabit; the spelling "Megabeit" is said right.
        *[(x, x, "n") for x in ("Kilobeit", "Kilobeit", "Megabeit", "Gigabeit", "Terabeit")],
        *[(x, x, "m") for x in ("Quadratkilometer", "Quadratmeter", "Kubikmeter", "Kilometer", "Meter", "Zentimeter", "Millimeter")],
        ("Kilo", "Kilo", "n"), ("Gramm", "Gramm", "n"), ("Liter", "Liter", "m"), ("Liter", "Liter", "m"), ("Pixel", "Pixel", "n"),
        *[(x, x, "n") for x in ("Hertz", "Kilohertz", "Megahertz", "Gigahertz")],
        ("Kilometer pro Stunde", "Kilometer pro Stunde", "m"),
    )
    money = {"€": ("Euro", "Euro", "Cent", "Cent"), "$": ("Dollar", "Dollar", "Cent", "Cent"), "£": ("Pfund", "Pfund", "Penny", "Pence")}

    def time(self, hour, minute, second):
        said = f"{self.count(hour, 'n')} Uhr" + (f" {self.count(minute)}" if minute else "")
        return said + (f" und {self.count(second, 'f')} Sekunde{'n' if second != 1 else ''}" if second else "")

    def price(self, whole, several, small):
        return f"{whole} {several}"  # zwölf Euro fünfzig

    def ending(self, before, gender="m"):
        """How an ordinal ends after the words before it: am dritten, der dritte, dritter."""
        words = before.split()
        last = words[-1] if words else ""
        if last in ("am", "im", "zum", "vom", "beim", "zur", "den", "dem", "des", "einen", "einem", "bis", "ab", "seit"):
            return "en"
        if last == "der" and (gender == "f" or words[0] in ("in", "von", "zu", "bei", "mit", "auf", "aus", "nach", "vor")) and len(words) == 2 and words[0] in ("in", "von", "zu", "bei", "mit", "auf", "aus", "nach", "vor"):
            return "en"
        if last in ("der", "die", "das", "eine"):
            return "e"
        return {"m": "er", "f": "e", "n": "es"}[gender]

    def date(self, day, month, year, before):
        return f"{self.ordinal(day, self.ending(before))} {self.months[month - 1]}{f' {self.year(year)}' if year else ''}"

    def _nth(self, m):
        word = m["word"].lower()
        gender = "f" if re.match(FEMININE, word) else "n" if re.match(NEUTER, word) else "m"
        return self.ordinal(m["n"], self.ending(self._before(m), gender))

    def own_rules(self, amount):
        nouns = "|".join([*self.months, *(w.capitalize() for w in f"{MASCULINE}|{FEMININE}|{NEUTER}".split("|"))])
        return [
            # 27. Dezember and 3. Versuch. A full stop before any other word may end the sentence.
            (r"(?<![\w.,/-])(?P<n>\d{1,3})\.(?=" + GAP + r"?(?P<word>" + nouns + r"))", self._nth),
            # am 3.1.: only after such a word, since 3.1 may be a version.
            (r"\b([Aa]m|[Vv]om|[Zz]um|[Bb]is|[Aa]b|[Ss]eit|[Dd]e[rnm]|[Bb]eim)" + GAP + r"(\d{1,2})\.(\d{1,2})\.(?!\w)(?P<end>$)?", lambda m: self._short_date(m) + ("." if m["end"] is not None and int(m[3]) <= 12 else "")),
            # 14 Uhr, 14.45 Uhr, 9 Uhr 30.
            (r"(?<![\w.,:])([01]?\d|2[0-4])(?:\.([0-5]\d))?" + GAP + r"?Uhr\b", lambda m: self.time(int(m[1]), int(m[2] or 0), 0)),
            (r"\bNr\." + GAP + r"?(?=\d)", lambda m: "Nummer "),
        ]

    def gender_before(self, word):
        word = word.lower()
        if re.match(FEMININE, word):
            return "f"
        if re.match(f"{MASCULINE}|{NEUTER}", word):
            return "n"  # "ein" is the same for both
        return None


spoken = German().spoken
