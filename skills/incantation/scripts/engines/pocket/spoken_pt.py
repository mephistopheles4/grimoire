# Portuguese for the voice (GRIM-823), as it is said in Brazil: what spoken_common.py's shapes say in it. No speaker of
# Portuguese has checked this.
import re

from spoken_common import GAP, Language

NOT_NOUNS = set("a ao aos as às até com como da das de desde do dos e é em entre era está mais mas na nas no nos o os ou para pela pelo por que se sem são sob sua um uma".split())
MASCULINE_A = r"(?:dia|problema|sistema|programa|tema|mapa|idioma|diagrama|esquema)s?$"


class Portuguese(Language):
    code = "pt"
    comma, point, minus, plus, to, of = "vírgula", "ponto", "menos", "mais", "a", "de"
    by, times, number, squared, cubed, power = "vezes", "vezes", "número", "ao quadrado", "ao cubo", "elevado a"
    rulesets = {None: "spellout-numbering", "m": "spellout-cardinal-masculine", "f": "spellout-cardinal-feminine"}
    ordinals = {"m": "spellout-ordinal-masculine", "f": "spellout-ordinal-feminine"}
    singles = False
    day_words = r"[Dd]ia"
    large = {"mil": ("mil", ""), **{w: (w, "de ") for w in ("milhão", "milhões", "bilhão", "bilhões", "trilhão", "trilhões")}}
    parts = ("meia", "e meio", "um quarto", "três quartos")
    months = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split()
    units = (
        ("por cento", "por cento", None), ("grau", "graus", "m"), ("grau Fahrenheit", "graus Fahrenheit", "m"), ("grau", "graus", "m"),
        ("milissegundo", "milissegundos", "m"), ("microssegundo", "microssegundos", "m"), ("minuto", "minutos", "m"),
        ("segundo", "segundos", "m"), ("hora", "horas", "f"), ("dia", "dias", "m"),
        # The voice says "megabytes" as megabits, and "megabaites" right.
        *[(x, x + "s", "m") for x in ("kilobaite", "kilobaite", "megabaite", "gigabaite", "terabaite")],
        ("quilômetro quadrado", "quilômetros quadrados", "m"), ("metro quadrado", "metros quadrados", "m"), ("metro cúbico", "metros cúbicos", "m"),
        *[(x, x + "s", "m") for x in ("quilômetro", "metro", "centímetro", "milímetro", "quilo", "grama", "litro", "litro")],
        ("pixel", "pixels", "m"), *[(x, x, "m") for x in ("hertz", "quilohertz", "megahertz", "gigahertz")],
        ("quilômetro por hora", "quilômetros por hora", "m"),
    )
    money = {"R$": ("real", "reais", "centavo", "centavos"), "€": ("euro", "euros", "centavo", "centavos"), "$": ("dólar", "dólares", "centavo", "centavos"), "£": ("libra", "libras", "pêni", "pence")}
    def round(self, digits):
        return "de "

    def time(self, hour, minute, second):
        said = self.count(hour, "f")
        said += f" e {self.count(minute)}" if minute else f" hora{'s' if hour > 1 else ''}"
        return said + (f" e {self.count(second, 'm')} segundo{'s' if second != 1 else ''}" if second else "")

    def price(self, whole, several, small):
        return f"{whole} e {small}"

    def date(self, day, month, year, before):
        return f"{'primeiro' if day == 1 else self.count(day)} de {self.months[month - 1]}{f' de {self.year(year)}' if year else ''}"

    def own_rules(self, amount):
        return [
            # (11) 91234-5678: the area code is said as a number.
            (r"(?<![\w.,-])(?:\(([1-9]\d)\)|([1-9]\d))[ \u00a0](\d{4,5})-(\d{4})(?![\w-]|[.,]\d)", lambda m: f"{self.count(m[1] or m[2])}, {self._digits(m[3])}, {self.one_by_one(m[4])}"),
            (r"(?<![\w.,/-])0?1(?=" + GAP + r"de" + GAP + r"(?:" + "|".join(self.months) + r")\b)", lambda m: "primeiro"),
            (r"\b[nN]\.?[º°]" + GAP + r"?(?=\d)", lambda m: "número "),
            (r"(?<![\w.,])(\d{1,3})\.?(?:(?P<f>ª)|º)(?!\w)", lambda m: self.ordinal(m[1], "f" if m["f"] else "m")),
            # 14h45, 9h.
            (r"(?<![\w.,:])([01]?\d|2[0-3])" + GAP + r"?h" + GAP + r"?([0-5]\d)(?:min)?(?!\w)", lambda m: self.time(int(m[1]), int(m[2]), 0)),
        ]

    def _digits(self, group):
        return self.one_by_one(group) if len(group) == 4 else f"{self.one_by_one(group[:3])}, {self.one_by_one(group[3:])}"

    def gender_before(self, word):
        word = word.lower()
        if word in NOT_NOUNS or len(word) < 3:
            return None
        return "f" if re.search(r"(?:as?|[çs]ão|[çs]ões|dades?|gem|gens)$", word) and not re.match(MASCULINE_A, word) else "m"


spoken = Portuguese().spoken
