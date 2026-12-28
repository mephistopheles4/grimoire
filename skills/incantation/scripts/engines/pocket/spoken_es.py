# Spanish for the voice (GRIM-823): what spoken_common.py's shapes say in it. No speaker of Spanish has checked this.
import re

from spoken_common import GAP, Language

NOT_NOUNS = set("a al ante con cuando de del desde el en entre es esta está este hasta la las le lo los más me no o para pero por que se si sin son su tras un una y ya".split())
MASCULINE_A = r"(?:d[ií]a|problema|sistema|programa|tema|mapa|idioma|diagrama|esquema)s?$"


class Spanish(Language):
    code = "es"
    comma, point, minus, plus, to, of = "coma", "punto", "menos", "más", "a", "de"
    by, times, number, squared, cubed, power = "por", "veces", "número", "al cuadrado", "al cubo", "elevado a"
    rulesets = {None: "spellout-numbering", "m": "spellout-cardinal-masculine", "f": "spellout-cardinal-feminine"}
    ordinals = {"m": "spellout-ordinal-masculine", "f": "spellout-ordinal-feminine", "er": "spellout-ordinal-masculine-adjective"}
    singles = False
    day_words = r"[Ee]l|[Dd]el|[Aa]l|[Dd]ía"
    large = {"mil": ("mil", ""), "millón": ("millón", "de "), "millones": ("millones", "de "), "mil millones": ("mil millones", "de ")}
    parts = ("media", "y medio", "un cuarto", "tres cuartos")
    months = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
    units = (  # the voice says "megabytes" as megabits, and "megabáits" right
        ("por ciento", "por ciento", None), ("grado", "grados", "m"), ("grado Fahrenheit", "grados Fahrenheit", "m"), ("grado", "grados", "m"),
        ("milisegundo", "milisegundos", "m"), ("microsegundo", "microsegundos", "m"), ("minuto", "minutos", "m"),
        ("segundo", "segundos", "m"), ("hora", "horas", "f"), ("día", "días", "m"),
        *[(x, x + "s", "m") for x in ("kilobáit", "kilobáit", "megabáit", "gigabáit", "terabáit")],
        ("kilómetro cuadrado", "kilómetros cuadrados", "m"), ("metro cuadrado", "metros cuadrados", "m"), ("metro cúbico", "metros cúbicos", "m"),
        *[(x, x + "s", "m") for x in ("kilómetro", "metro", "centímetro", "milímetro", "kilo", "gramo", "litro", "litro")],
        ("píxel", "píxeles", "m"), *[(x, x, "m") for x in ("hercio", "kilohercio", "megahercio", "gigahercio")],
        ("kilómetro por hora", "kilómetros por hora", "m"),
    )
    money = {"€": ("euro", "euros", "céntimo", "céntimos"), "$": ("dólar", "dólares", "centavo", "centavos"), "£": ("libra", "libras", "penique", "peniques")}
    # 612 345 678 and 912 34 56 78.
    phones = (r"(?<![\w.,-])[6-9]\d{2}(?:[ \u00a0]\d{3}){2}(?![\w-]|[ \u00a0.,]\d)", r"(?<![\w.,-])[6-9]\d{2}(?:[ \u00a0]\d{2}){3}(?![\w-]|[ \u00a0.,]\d)")

    def round(self, digits):
        return "de "

    def time(self, hour, minute, second):
        said = self.count(hour, "f")
        if minute or second:
            said += (f" {self.count(0)}" if minute < 10 else "") + f" {self.count(minute)}"
        else:
            said += " en punto"
        return said + (f" y {self.count(second, 'm')} segundo{'s' if second != 1 else ''}" if second else "")

    def price(self, whole, several, small):
        return f"{whole} con {small}"

    def date(self, day, month, year, before):
        return f"{'primero' if day == 1 else self.count(day)} de {self.months[month - 1]}{f' de {self.year(year)}' if year else ''}"

    def own_rules(self, amount):
        return [
            (r"(?<![\w.,/-])0?1(?=" + GAP + r"de" + GAP + r"(?:" + "|".join(self.months) + r")\b)", lambda m: "primero"),
            (r"\b[nN]\.?[º°]" + GAP + r"?(?=\d)", lambda m: "número "),
            (r"(?<![\w.,])(\d{1,3})(?:\.?(?P<f>ª)|\.?º|(?P<er>\.?er))(?!\w)", lambda m: self.ordinal(m[1], "f" if m["f"] else "er" if m["er"] else "m")),
        ]

    def gender_before(self, word):
        word = word.lower()
        if word in NOT_NOUNS or len(word) < 3:
            return None
        return "f" if re.search(r"(?:as?|ión|iones|dad|dades)$", word) and not re.match(MASCULINE_A, word) else "m"


spoken = Spanish().spoken
