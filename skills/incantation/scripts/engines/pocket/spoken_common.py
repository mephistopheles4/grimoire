# The number rules that German, Spanish, Portuguese, Italian, Dutch and English share (GRIM-823): every number of a line
# becomes words before the voice gets it, since the voice garbles digits. The words come from unicode-rbnf. The shapes
# round them (a time, a date, a price, a phone number, a version) are here, since no package found covers them; what a
# language says in them is its own spoken_<code>.py. French has rules of its own, in spoken_fr.py.
#
# This module loads with the standard library alone: unicode-rbnf comes in with the first number.
import re
import unicodedata

GAP = "[ \u00a0\u202f]"  # a plain, a no-break and a narrow no-break space
END = r"(?![\w°])"
LONG = 15  # a longer run of digits is read digit by digit
RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹"
UNITS = ("%", "°C", "°F", "°", "ms", "µs", "min", "s", "h", "d", "KB", "kB", "MB", "GB", "TB", "km²", "m²", "m³", "km", "m", "cm", "mm",
         "kg", "g", "L", "l", "px", "Hz", "kHz", "MHz", "GHz", "km/h")


class Language:
    """What one language says. A subclass fills these in; a gender is `m`, `f`, `n` or None for a number that counts nothing."""

    code = ""
    thousands = "."  # what stands between them
    comma = point = minus = plus = to = of = by = times = number = squared = cubed = power = ""
    units = ()  # in the order of UNITS: (one, several, gender)
    money = {}  # sign: (one, several, small one, small several)
    months = ()
    day_words = ""  # the words after which 3/1 is a date and no fraction
    large = {}  # a word for a million or so after a price's number: (as it is said, what follows it before the coin)
    parts = ("", "", "", "")  # ½ alone, what 2½ has after its 2, ¼ and ¾
    singles = True  # what follows the comma is read digit by digit; False reads up to three as one number
    rulesets = {None: "spellout-numbering"}
    ordinals = {}
    has_years = False  # 1998 is said in hundreds
    phones = ()  # more shapes of a phone number
    clock_words = r"h"  # what may stand after 14:45 and is left out, since the time says it

    def __init__(self):
        self._engine = None
        self.money = {**self.money, "US$": self.money["$"]}
        self.rules = [(re.compile(p), f) for p, f in self._rules()]

    # ---- plain numbers ----

    def _format(self, n, ruleset=None, purpose=None):
        from unicode_rbnf import FormatPurpose, RbnfEngine

        if self._engine is None:
            self._engine = RbnfEngine.for_language(self.code)
        got = self._engine.format_number(int(n), purpose=FormatPurpose[purpose or "CARDINAL"])
        said = got.text_by_ruleset.get(ruleset, got.text) if ruleset else got.text
        return said.replace("\u00ad", "")

    def count(self, n, gender=None):
        return self._format(n, self.rulesets.get(gender, self.rulesets[None]))

    def year(self, n):
        return self._format(n, purpose="YEAR") if self.has_years else self.count(n)

    def ordinal(self, n, form):
        return self._format(n, self.ordinals[form], "ORDINAL")

    def one_by_one(self, digits):
        return " ".join(self.count(d) for d in digits)

    def whole(self, digits, gender=None):
        """A run of digits: as a number, or digit by digit when it is very long or starts with a zero (007)."""
        if len(digits) > LONG:
            return ", ".join(self.one_by_one(digits[i:i + 5]) for i in range(0, len(digits), 5))
        if len(digits) > 1 and digits[0] == "0":
            return self.one_by_one(digits)
        return self.count(digits, gender)

    def bare(self, digits):
        """A number with nothing beside it: four digits from 1100 on may be a year."""
        return self.year(digits) if self.has_years and re.fullmatch(self.years, digits) else self.whole(digits)

    years = r"1[1-9]\d\d"

    def fraction(self, digits):
        rest = digits.lstrip("0")
        if self.singles or len(rest) > 3:
            return self.one_by_one(digits)
        return " ".join([self.count(0)] * (len(digits) - len(rest)) + ([self.count(rest)] if rest else []))

    def amount(self, m, gender=None):
        """The words of an amount, and whether what it counts is several."""
        digits = re.sub(r"\D", "", m["int"])
        words = self.whole(digits, None if m["frac"] else gender)
        if m["frac"]:
            words += f" {self.comma if m['sep'] == ',' else self.point} {self.fraction(m['frac'])}"
        if m["sign"]:
            words = f"{self.minus} {words}"
        return words, bool(m["frac"]) or digits != "1"

    # ---- what a language may say its own way ----

    def round(self, digits):
        """What stands between a round million and what it counts: dos millones de dólares."""
        return ""

    def gender_before(self, word):
        """The gender of a word written whole after a number, or None when it is no such word."""
        return None

    def time(self, hour, minute, second):
        raise NotImplementedError

    def date(self, day, month, year, before):
        """A date from its numbers. `before` is the word it follows."""
        raise NotImplementedError

    def price(self, whole, several, small):
        """`whole` and `small` are said with their coin already, or None."""
        raise NotImplementedError

    def range(self, a, b):
        return f"{a} {self.to} {b}"

    def own_rules(self, amount):
        """The rules only this language has. They run after the dates and phone numbers."""
        return []

    # ---- the shapes ----

    def _round(self, digits):
        return self.round(digits) if len(digits) <= LONG and int(digits) >= 10**6 and int(digits) % 10**6 == 0 else ""

    def _money(self, m):
        one, several, small_one, small_several = self.money[m["cur"]]
        frac, digits = m["frac"], re.sub(r"\D", "", m["int"])
        minus = f"{self.minus} " if m["sign"] else ""
        if frac and len(frac) > 2:
            return f"{self.amount(m)[0]} {several}"
        cents = int(frac.ljust(2, "0")) if frac else 0
        whole = None
        if cents == 0 or digits.strip("0"):
            whole = f"{self.whole(digits, 'm')} {self._round(digits)}{one if digits == '1' else several}"
        small = f"{self.count(cents, 'm')} {small_one if cents == 1 else small_several}" if cents else None
        return minus + (self.price(whole, self.count(cents, None), small) if whole and small else whole or small)

    def _large_sum(self, m):
        """R$ 3 milhões: the coin comes after the word."""
        word, between = self.large[m["large"]]
        return f"{self.amount(m, 'f' if self.code == 'de' else 'm')[0]} {word} {between}{self.money[m['cur']][1]}"

    def _unit(self, m):
        one, several, gender = self.units[UNITS.index(m["unit"])]
        words, plural = self.amount(m, gender)
        between = "" if m["frac"] or m["unit"] == "%" else self._round(re.sub(r"\D", "", m["int"]))
        return f"{words} {between}{several if plural else one}"

    def _date(self, day, month, year, m):
        day, month = int(day), int(month)
        if not (1 <= day <= 31 and 1 <= month <= 12):
            return m[0]
        return self.date(day, month, year, self._before(m))

    def _short_date(self, m):
        day, month = int(m[2]), int(m[3])
        return f"{m[1]} {self.date(day, month, None, m[1].lower())}" if 1 <= day <= 31 and 1 <= month <= 12 else m[0]

    @staticmethod
    def _before(m):
        return " ".join(re.findall(r"[^\W\d_]+", m.string[max(0, m.start() - 24):m.start()])[-2:]).lower()

    def _phone(self, m):
        groups = re.findall(r"\d+", m[0])
        if not 8 <= len("".join(groups)) <= LONG:
            return m[0]
        if len(groups) == 1 and len(groups[0]) == 10:
            groups = [groups[0][:3], groups[0][3:6], groups[0][6:]]
        # A long group is said in threes, or the voice loses its place in it.
        cut = [g[i:i + 3] if len(g) - i != 4 else g[i:] for g in groups for i in range(0, len(g) if len(g) < 4 or len(g) % 3 != 1 else len(g) - 1, 3)]
        return (f"{self.plus} " if m[0][0] == "+" else "") + ", ".join(self.one_by_one(g) for g in cut)

    def _dotted(self, m):
        parts = m["n"].split(".")
        if not m["v"] and self.thousands == "." and parts[0][0] != "0" and len(parts[0]) <= 3 and len(parts) != 4 and all(len(p) == 3 for p in parts[1:]):
            return m[0]  # 1.250.000 is one number
        return (f"{m['v']} " if m["v"] else "") + f" {self.point} ".join(self.whole(p) for p in parts)

    def _range(self, m):
        a, b = m["a"], m["b"]
        rises = len(a) <= LONG and len(b) <= LONG and int(a) < int(b)
        return self.range(self.bare(a), self.bare(b)) if rises else f"{self.bare(a)}, {self.bare(b)}"

    def _noun(self, m):
        return self.amount(m, self.gender_before(m["word"]))[0] + (f" {self._round(re.sub(r'[^0-9]', '', m['int']))}".rstrip() if not m["frac"] else "")

    def _rules(self):
        dot = re.escape(self.thousands)
        number = r"(?:[1-9]\d{0,2}(?:(?:" + GAP + "|" + dot + r")\d{3})+(?!\d)|\d+)"
        amount = r"(?P<sign>(?<![\w)])[-\u2212])?(?P<int>" + number + r")(?:(?P<sep>[.,])(?P<frac>\d+))?"
        unit = "|".join(sorted(map(re.escape, UNITS), key=len, reverse=True))
        coin = "|".join(sorted(map(re.escape, self.money), key=len, reverse=True))
        clock = r"(?:" + GAP + r"?(?:" + self.clock_words + r")\b)?"
        large = "|".join(sorted(map(re.escape, self.large), key=len, reverse=True))
        # In order: a shape that holds another comes first. A repeat inside a repeat always starts with a separator, so a
        # line can be read only one way and no pattern goes back over it.
        return [
            # 2026-12-27 is read year first; 27/12/2026, 27.12.2026 and 27-12-2026 in the language's own order.
            (r"(?<![\w/.-])(\d{4})-(\d{2})-(\d{2})(?![\w/-])", lambda m: self._date(m[3], m[2], m[1], m)),
            (r"(?<![\w/.-])(\d{1,2})([/.-])(\d{1,2})\2(\d{4})(?![\w/-])", self._written_date),
            # 514 555-0199, 1-800-555-0199, +49 30 1234567, 030 1234567, 06-12345678.
            (r"(?<![\w.,-])(?:\+?1[ \u00a0.-]?)?(?:\(\d{3}\)[ \u00a0]?|\d{3}[ \u00a0.-])\d{3}[ \u00a0.-]\d{4}(?![\w-]|[.,]\d)", self._phone),
            (r"(?<![\w.,-])[2-9]\d{9}(?![\w-]|[.,]\d)", self._phone),
            (r"(?<![\w.,+-])\+\d{1,3}(?:[ \u00a0./-]?(?:\(\d{1,5}\)|\d{1,8})){1,6}(?![\w-]|[.,]\d)", self._phone),
            (r"(?<![\w.,+-])(?:\(0\d{1,4}\)|0\d{1,4})(?:[ \u00a0/-]\d{2,8}){1,4}(?![\w-]|[.,]\d)", self._phone),
            *[(p, self._phone) for p in self.phones],
            # el 3/1: only after such a word, since 3/4 alone is three of four.
            *([(r"\b(" + self.day_words + r")" + GAP + r"(\d{1,2})[/-](\d{1,2})(?![\w/%-]|[.,]\d|" + GAP + r"d[aeio]?[aeilos]*\b|" + GAP + r"van\b)", self._short_date)] if self.day_words else []),
            # 1,299.99 in a language that writes 1.299,99: its number as that language writes it.
            *([(r"(?<![\d.,])([1-9]\d{0,2}(?:,\d{3})+)\.(\d{1,2})(?![\d]|[.,]\d)", lambda m: f"{m[1].replace(',', '')},{m[2]}")] if self.thousands == "." else []),
            # 9:00-17:30 and 9-17 Uhr.
            (r"(?<=:\d\d)" + GAP + r"?[-\u2013]" + GAP + r"?(?=(?:[01]?\d|2[0-4]):[0-5]\d(?!\d))", lambda m: f" {self.to} "),
            (r"(?<![\w.,:/-])(\d{1,2})[-\u2013](?=\d{1,2}" + GAP + r"?(?:" + self.clock_words + r")\b)", lambda m: f"{self.whole(m[1])} {self.to} "),
            *self.own_rules(amount),
            # 10-20 min, 10-20 $ and 3/4 min, before the second number is read with its unit.
            (r"(?<![\w.,/-])(?P<a>\d+)(?P<by>[-\u2013/])(?=(?P<b>\d+)(?:[.,]\d+)?" + GAP + r"?(?:(?:" + unit + r")" + END + r"|" + coin + r"))", self._range_of_units),
            # 14:45, 14:45:10.
            (r"(?<![\w.,:])([01]?\d|2[0-3]|24(?=:00)):([0-5]\d)(?::([0-5]\d))?" + clock + r"(?![\w:])", lambda m: self.time(int(m[1]), int(m[2]), int(m[3] or 0))),
            # $5 million, 5 Mio. €.
            (r"(?P<cur>" + coin + r")" + GAP + r"?" + amount + GAP + r"?(?P<large>" + large.replace(r"\.", "") + r")(?!\w)", self._large_sum),
            (amount + GAP + r"?(?P<large>" + large + r")" + GAP + r"?(?:d[ei]" + GAP + r")?(?P<cur>" + coin + r")(?!\w)", self._large_sum),
            # 12,50 € and $12.50.
            (amount + GAP + r"?(?P<cur>" + coin + r")(?!\w)", self._money),
            (r"(?P<sign>(?<![\w)])[-\u2212])?(?P<cur>" + coin + r")" + GAP + r"?(?P<int>" + number + r")(?:(?P<sep>[.,])(?P<frac>\d+))?", self._money),
            (amount + GAP + r"?(?P<unit>" + unit + r")" + END, self._unit),
            # 1e-9.
            (r"(?<![\w.,])(\d{1,15})[eE]([+-]?)(\d{1,3})" + END, lambda m: f"{self.whole(m[1])} {self.by} {self.count(10)} {self.power} {self.minus + ' ' if m[2] == '-' else ''}{self.whole(m[3])}"),
            # 4.0.1, v22.11, 192.168.0.1.
            (r"(?<!\d)(?<!\d[.,])(?:\b(?P<v>[vV]))?(?P<n>\d+(?:\.\d+){2,})(?!\d)", self._dotted),
            (r"\b(?P<v>[vV])(?P<n>\d+(?:\.\d+)*)(?!\d)", self._dotted),
            # 1,250,000 as an English line writes it.
            (r"(?<![\d.,])[1-9]\d{0,2}(?:,\d{3}){2,}(?!,?\d)", lambda m: self.whole(m[0].replace(",", ""))),
            (r"(?<![\w.,/-])(?P<a>\d+)[-\u2013](?P<b>\d+)(?![\w/-]|[.,]\d)", self._range),
            (r"(?<![\w.,/])(\d+)/(\d+)(?![\w/]|[.,]\d)", lambda m: f"{self.whole(m[1])} {self.of} {self.whole(m[2])}"),
            (r"(?<![\w.,])(\d+)" + GAP + r"?[x×]" + END, lambda m: f"{self.whole(m[1], 'f')} {self.times}"),
            (r"#" + GAP + r"?(?=\d)", lambda m: f"{self.number} "),
            # The rest, number by number, with the letter or the dash that touches it kept apart from its words.
            (r"(?<=[^\W\d_])[-_]?(?=\d)", lambda m: " "),
            (r"(?<![\w.,/:-])(" + self.years + r")(?![\w/:]|[.,-]\d)", lambda m: self.year(m[1]) if self.has_years else m[0]),
            (amount + r"(?=" + GAP + r"(?P<word>[^\W\d_]+))", self._noun),
            (amount + r"(?P<next>(?=[^\W\d_]))?", lambda m: self.amount(m)[0] + (" " if m["next"] is not None else "")),
        ]

    def _written_date(self, m):
        return self._date(m[1], m[3], m[4], m)

    def _range_of_units(self, m):
        """10-20 min: the first number and what joins it to the second, which is read with its unit."""
        a = self.whole(m["a"])
        return f"{a} {self.of} " if m["by"] == "/" else self.range(a, "")

    def _power(self, m):
        if m[0] == "²":
            return f" {self.squared}"
        if m[0] == "³":
            return f" {self.cubed}"
        return f" {self.power} {self.minus + ' ' if m[1] else ''}{''.join(str(unicodedata.digit(c)) for c in m[2])}{' ' if m[3] else ''}"

    def _dots(self, m):
        """After the one character "…" the voice goes on with words of its own: it becomes a comma inside a sentence, else a stop."""
        gap, after = m[1], m[2]
        if m.start() == 0 or (after and after in "?!,;:"):
            return ""
        if not after or after.isupper() or not (after.isalnum()):
            return "."
        return "," if gap else ", "

    def _part(self, m):
        half, more, quarter, three = self.parts
        alone = {"½": half, "¼": quarter, "¾": three}[m[2]]
        joint = more.split(" ")[0] if " " in more else ""
        after = more if m[2] == "½" else f"{joint} {alone}".strip()
        return (f"{m[1].strip()} {after}" if m[1] else alone) + (" " if m[3] else "")

    @staticmethod
    def _plain(c):
        """A digit or a numeral of another shape as plain ones: ٣, ⑩, Ⅻ, ⅔."""
        if c.isascii() or c in "²³" or not c.isnumeric():
            return c
        if c.isdecimal():
            return str(unicodedata.digit(c))
        plain = unicodedata.normalize("NFKC", c).replace("\u2044", "/")
        return f" {plain} " if plain != c else c

    def spoken(self, text):
        """The line as the voice is to say it: every number in words, and no digit left."""
        text = re.sub(r"[ \u00a0]*…[….]*(?=(\s*)(\S?))", self._dots, text)
        # Digits of other scripts become 0 to 9, 10⁶ becomes 10 to the power of 6, and a dash a pause.
        text = re.sub(rf"(?<=[0-9])(⁻?)([{RAISED}]+)(?=(\w?))", self._power, text)
        text = re.sub(r"(\d" + GAP + r"?)?([½¼¾])(?=(\w))?", self._part, text)
        text = "".join(self._plain(c) for c in text)
        text = re.sub(GAP + r"*[\u2014\u2015]" + GAP + r"*|" + GAP + r"\u2013" + GAP, ", ", text)
        for pattern, said in self.rules:
            text = pattern.sub(said, text)
        text = text.replace("²", f" {self.squared}").replace("³", f" {self.cubed}")
        # Nothing above leaves a digit; if one is ever left, it is said alone and never handed to the voice.
        return re.sub(r"\d", lambda m: f" {self.count(m[0])} ", text)
