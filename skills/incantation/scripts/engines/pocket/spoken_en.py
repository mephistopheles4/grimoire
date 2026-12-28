# English for Pocket TTS's own English voices (GRIM-823): what spoken_common.py's shapes say in it. Not used yet: English
# still speaks with Phonon.
import re

from spoken_common import GAP, Language


class English(Language):
    code = "en"
    thousands = ","
    large = {w: (w, "") for w in ("thousand", "million", "billion", "trillion")}
    parts = ("half", "and a half", "a quarter", "three quarters")
    comma, point, minus, plus, to, of = "comma", "point", "minus", "plus", "to", "of"
    by, times, number, squared, cubed, power = "times", "times", "number", "squared", "cubed", "to the power of"
    ordinals = {"th": "spellout-ordinal"}
    has_years = True
    years = r"1[1-9]\d\d|20[1-9]\d"
    months = "January February March April May June July August September October November December".split()
    units = (
        ("percent", "percent", None), ("degree", "degrees", None), ("degree Fahrenheit", "degrees Fahrenheit", None), ("degree", "degrees", None),
        *[(x, x + "s", None) for x in ("millisecond", "microsecond", "minute", "second", "hour", "day", "kilobyte", "kilobyte", "megabyte", "gigabyte", "terabyte",
                                       "square kilometer", "square meter", "cubic meter", "kilometer", "meter", "centimeter", "millimeter", "kilo", "gram", "liter", "liter", "pixel")],
        *[(x, x, None) for x in ("hertz", "kilohertz", "megahertz", "gigahertz")],
        ("kilometer per hour", "kilometers per hour", None),
    )
    money = {"$": ("dollar", "dollars", "cent", "cents"), "€": ("euro", "euros", "cent", "cents"), "£": ("pound", "pounds", "penny", "pence")}

    def time(self, hour, minute, second):
        said = self.count(hour)
        if minute or second:
            said += (" oh" if minute < 10 else "") + f" {self.count(minute)}"
        else:
            said += " o'clock" if 1 <= hour <= 12 else " hundred"
        return said + (f" and {self.count(second)} second{'s' if second != 1 else ''}" if second else "")

    def price(self, whole, several, small):
        return f"{whole} and {small}"

    def _written_date(self, m):
        # 12/27/2026 is read month first, and 27/12/2026, which can't be, day first.
        return self._date(m[3], m[1], m[4], m) if int(m[1]) <= 12 else self._date(m[1], m[3], m[4], m)

    def date(self, day, month, year, before):
        return f"{self.months[month - 1]} {self.ordinal(day, 'th')}{f', {self.year(year)}' if year else ''}"

    def _half_day(self, m):
        said = self.time(int(m[1]), int(m[2] or 0), 0).replace(" o'clock", "")
        return f"{said} {m[3].upper()}M"

    def own_rules(self, amount):
        return [
            # December 27, and December 27, 2026.
            (r"(?<=[a-z]" + GAP + r")(\d{1,2})(?![\w:/%°]|[.,-]\d)", self._day_after_month),
            (r"(?<![\w.,:])(1[0-2]|0?[1-9])(?::([0-5]\d))?" + GAP + r"?([aApP])\.?[mM]\b", self._half_day),
            (r"(?<![\w.,])([\d,]{1,7})(?:st|nd|rd|th)(?!\w)", lambda m: self.ordinal(m[1].replace(",", "") or 0, "th")),
            (r"\b[nN]o\." + GAP + r"?(?=\d)", lambda m: "number "),
        ]

    def _day_after_month(self, m):
        return self.ordinal(m[1], "th") if self._before(m).split()[-1:] and self._before(m).split()[-1].capitalize() in self.months else m[0]


spoken = English().spoken
