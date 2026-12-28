# Dutch for the voice (GRIM-823): what spoken_common.py's shapes say in it. No speaker of Dutch has checked this.
from spoken_common import GAP, Language


class Dutch(Language):
    code = "nl"
    comma, point, minus, plus, to, of = "komma", "punt", "min", "plus", "tot", "van de"
    by, times, number, squared, cubed, power = "maal", "keer", "nummer", "kwadraat", "tot de derde", "tot de macht"
    ordinals = {"e": "spellout-ordinal"}
    singles = False
    has_years = True
    clock_words = "uur|u|h"
    months = "januari februari maart april mei juni juli augustus september oktober november december".split()
    units = (
        ("procent", "procent", None), ("graad", "graden", None), ("graad Fahrenheit", "graden Fahrenheit", None), ("graad", "graden", None),
        ("milliseconde", "milliseconden", None), ("microseconde", "microseconden", None), ("minuut", "minuten", None),
        ("seconde", "seconden", None), ("uur", "uur", None), ("dag", "dagen", None),
        # "gigabyte" can come out as gigabit; the spelling "gigabait" is said right.
        *[(x, x, None) for x in ("kilobait", "kilobait", "megabait", "gigabait", "terabait", "vierkante kilometer", "vierkante meter", "kubieke meter",
                                 "kilometer", "meter", "centimeter", "millimeter", "kilo", "gram", "liter", "liter")],
        ("pixel", "pixels", None), *[(x, x, None) for x in ("hertz", "kilohertz", "megahertz", "gigahertz", "kilometer per uur")],
    )
    money = {"€": ("euro", "euro", "cent", "cent"), "$": ("dollar", "dollar", "cent", "cent"), "£": ("pond", "pond", "penny", "pence")}

    def year(self, n):
        """1998 is negentienhonderdachtennegentig; the package leaves the honderd out."""
        hundreds, rest = divmod(int(n), 100)
        return f"{self.count(hundreds)}honderd{self.count(rest) if rest else ''}" if 11 <= hundreds <= 19 else self.count(n)

    day_words = r"[Oo]p"
    large = {"duizend": ("duizend", ""), "miljoen": ("miljoen", ""), "miljard": ("miljard", ""), "mln": ("miljoen", ""), "mln.": ("miljoen", ""), "mld": ("miljard", ""), "mld.": ("miljard", "")}
    parts = ("een half", "en een half", "een kwart", "drie kwart")

    def time(self, hour, minute, second):
        # Minutes with no word of their own were often said twice: "veertien uur vijfenveertig uur vijfenveertig".
        said = [f"{self.count(hour)} uur"]
        if minute:
            said.append(f"{self.count(minute)} minu{'ten' if minute != 1 else 'ut'}")
        if second:
            said.append(f"{self.count(second)} seconde{'n' if second != 1 else ''}")
        return " en ".join([", ".join(said[:-1]), said[-1]] if len(said) > 1 else said)

    def price(self, whole, several, small):
        return f"{whole} {several}"  # twaalf euro vijftig

    def date(self, day, month, year, before):
        return f"{self.count(day)} {self.months[month - 1]}{f' {self.year(year)}' if year else ''}"

    def own_rules(self, amount):
        return [
            # 14 uur, 14.45 uur.
            (r"(?<![\w.,:])([01]?\d|2[0-4])(?:\.([0-5]\d))?" + GAP + r"?uur\b", lambda m: self.time(int(m[1]), int(m[2] or 0), 0)),
            (r"\b[nN]r\." + GAP + r"?(?=\d)", lambda m: "nummer "),
            (r"(?<![\w.,])(\d{1,3})(?:ste|de|e)(?![\w-])", lambda m: self.ordinal(m[1], "e")),
        ]


spoken = Dutch().spoken
