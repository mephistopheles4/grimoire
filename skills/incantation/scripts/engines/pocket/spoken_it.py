# Italian for the voice (GRIM-823): what spoken_common.py's shapes say in it. No speaker of Italian has checked this.
import re

from spoken_common import GAP, Language

NOT_NOUNS = set("a ad al alla alle che chi con da dal dei del della delle di e ed fa gli ha i il in la le lo ma nel nella non o per più se sei si solo sono su sul tra un una è".split())
MASCULINE_A = r"(?:problema|sistema|programma|tema|diagramma|schema)$"


class Italian(Language):
    code = "it"
    comma, point, minus, plus, to, of = "virgola", "punto", "meno", "più", "a", "su"
    by, times, number, squared, cubed, power = "per", "volte", "numero", "al quadrato", "al cubo", "alla"
    rulesets = {None: "spellout-numbering", "m": "spellout-cardinal-masculine", "f": "spellout-cardinal-feminine"}
    ordinals = {"m": "spellout-ordinal-masculine", "f": "spellout-ordinal-feminine"}
    singles = False
    months = "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split()
    units = (
        ("per cento", "per cento", None), ("grado", "gradi", "m"), ("grado Fahrenheit", "gradi Fahrenheit", "m"), ("grado", "gradi", "m"),
        ("millisecondo", "millisecondi", "m"), ("microsecondo", "microsecondi", "m"), ("minuto", "minuti", "m"),
        ("secondo", "secondi", "m"), ("ora", "ore", "f"), ("giorno", "giorni", "m"),
        # The voice says "megabyte" as megabit, and "megabait" right.
        *[(x, x, "m") for x in ("kilobait", "kilobait", "megabait", "gigabait", "terabait")],
        ("chilometro quadrato", "chilometri quadrati", "m"), ("metro quadrato", "metri quadrati", "m"), ("metro cubo", "metri cubi", "m"),
        ("chilometro", "chilometri", "m"), ("metro", "metri", "m"), ("centimetro", "centimetri", "m"), ("millimetro", "millimetri", "m"),
        ("chilo", "chili", "m"), ("grammo", "grammi", "m"), ("litro", "litri", "m"), ("litro", "litri", "m"), ("pixel", "pixel", "m"),
        *[(x, x, "m") for x in ("hertz", "kilohertz", "megahertz", "gigahertz")],
        ("chilometro all'ora", "chilometri all'ora", "m"),
    )
    money = {"€": ("euro", "euro", "centesimo", "centesimi"), "$": ("dollaro", "dollari", "centesimo", "centesimi"), "£": ("sterlina", "sterline", "penny", "penny")}
    day_words = r"[Ii]l|[Dd]al|[Aa]l|[Dd]el"
    large = {"mila": ("mila", ""), "milione": ("milione", "di "), "milioni": ("milioni", "di "), "miliardo": ("miliardo", "di "), "miliardi": ("miliardi", "di "), "mln": ("milioni", "di "), "mld": ("miliardi", "di ")}
    parts = ("mezza", "e mezzo", "un quarto", "tre quarti")
    # 333 1234567.
    phones = (r"(?<![\w.,-])3\d{2}[ \u00a0-]\d{6,7}(?![\w-]|[.,]\d)",)

    def count(self, n, gender=None):
        return super().count(n, gender if int(n) == 1 else None)  # un test, but ventuno test

    def round(self, digits):
        return "di "

    def range(self, a, b):
        return f"da {a} a {b}"

    def _once(self, m, said):
        """da 10-20 min has its "da" already."""
        return said.removeprefix("da ") if re.search(r"\bda(?:l|i|lle)?$", self._before(m)) else said

    def _range(self, m):
        return self._once(m, super()._range(m))

    def _range_of_units(self, m):
        return self._once(m, super()._range_of_units(m))

    def time(self, hour, minute, second):
        said = "una" if hour == 1 else self.count(hour)
        if minute or second:
            said += f" e {self.count(minute)}"
        return said + (f" e {self.count(second, 'm')} second{'i' if second != 1 else 'o'}" if second else "")

    def price(self, whole, several, small):
        return f"{whole} e {several}"

    def date(self, day, month, year, before):
        return f"{'primo' if day == 1 else self.count(day)} {self.months[month - 1]}{f' {self.year(year)}' if year else ''}"

    def own_rules(self, amount):
        return [
            (r"(?<![\w.,/-])0?1[°º]?(?=" + GAP + r"(?:" + "|".join(self.months) + r")\b)", lambda m: "primo"),
            (r"\b[nN]\.?[º°]?" + GAP + r"?(?=\d)", lambda m: "numero "),
            # 2ª riga, and 2° tentativo: a degree sign before a word is the ordinal's.
            (r"(?<![\w.,])(\d{1,3})(?:(?P<f>ª)|º|°(?=" + GAP + r"[a-zàèéìòù]))(?!\w)", lambda m: self.ordinal(m[1], "f" if m["f"] else "m")),
            # ore 14.45, alle 14.45.
            (r"(?<=(?:ore|lle)" + GAP + r")([01]?\d|2[0-3])\.([0-5]\d)(?![\w.,]\d|\w)", lambda m: self.time(int(m[1]), int(m[2]), 0)),
        ]

    def gender_before(self, word):
        word = word.lower()
        if word in NOT_NOUNS or len(word) < 3 or re.match(r"s[^aeiou]|z|gn|ps|x|y", word) and not word.endswith("a"):
            return None  # uno script
        return "f" if re.search(r"(?:a|zione|sione|tà)$", word) and not re.match(MASCULINE_A, word) else "m"


spoken = Italian().spoken
