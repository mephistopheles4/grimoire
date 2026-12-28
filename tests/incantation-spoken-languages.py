# The number rules of German, Spanish, Portuguese, Italian, Dutch and English, with the real unicode-rbnf (GRIM-823). The
# live test runs it on Linux, macOS and Windows; the check script has no such package, so it does not run there.
#   <pocket python> -I incantation-spoken-languages.py <engines/pocket folder>
import re
import sys
import time

sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])

SAID = {
    "de": {
        # What a review found (GRIM-823), and the last unit of the list, which shows that none is missing.
        "1,299.99 $": "eintausendzweihundertneunundneunzig Dollar neunundneunzig", "5 Mio. €": "fünf Millionen Euro", "US$ 12,50": "zwölf Dollar fünfzig", "am 3.1. um neun": "am dritten Januar um neun", "9-17 Uhr": "neun bis siebzehn Uhr", "9:00-17:30": "neun Uhr bis siebzehn Uhr dreißig", "24:00": "vierundzwanzig Uhr", "2½": "zwei einhalb", "90 km/h": "neunzig Kilometer pro Stunde", "#1528": "Nummer fünfzehnhundertachtundzwanzig",
        "14:45": "vierzehn Uhr fünfundvierzig", "14:45 Uhr": "vierzehn Uhr fünfundvierzig", "14.45 Uhr": "vierzehn Uhr fünfundvierzig",
        "9 Uhr": "neun Uhr", "1 Uhr": "ein Uhr", "9 Uhr 30": "neun Uhr dreißig", "48 h": "achtundvierzig Stunden",
        "14:45:10": "vierzehn Uhr fünfundvierzig und zehn Sekunden",
        "am 27.12.2026": "am siebenundzwanzigsten Dezember zweitausendsechsundzwanzig", "am 27. Dezember": "am siebenundzwanzigsten Dezember",
        "der 1. Januar 2027": "der erste Januar zweitausendsiebenundzwanzig", "2027-01-01": "erster Januar zweitausendsiebenundzwanzig",
        "1998": "neunzehnhundertachtundneunzig", "1905": "neunzehnhundertfünf", "2026": "zweitausendsechsundzwanzig",
        "1998-2004": "neunzehnhundertachtundneunzig bis zweitausendvier",
        "12,50 €": "zwölf Euro fünfzig", "€ 12,50": "zwölf Euro fünfzig", "1 €": "ein Euro", "0,99 €": "neunundneunzig Cent",
        "1.250 $": "eintausendzweihundertfünfzig Dollar", "2.000.000 €": "zwei Millionen Euro", "-5 €": "minus fünf Euro",
        "98,6 %": "achtundneunzig Komma sechs Prozent", "3,14": "drei Komma eins vier", "3.14": "drei Punkt eins vier", "2,05": "zwei Komma null fünf",
        "1.250.000": "eine Million zweihundertfünfzigtausend",
        "030 1234567": "null drei null, eins zwei drei, vier fünf sechs sieben", "+49 171 2345678": "plus vier neun, eins sieben eins, zwei drei vier, fünf sechs sieben acht",
        "514 555-0199": "fünf eins vier, fünf fünf fünf, null eins neun neun",
        "4.0.1": "vier Punkt null Punkt eins", "v22.11": "v zweiundzwanzig Punkt elf", "192.168.0.1": "einhundertzweiundneunzig Punkt einhundertachtundsechzig Punkt null Punkt eins",
        "-12 °C": "minus zwölf Grad", "219 MB": "zweihundertneunzehn Megabeit", "110 ms": "einhundertzehn Millisekunden", "1 min": "eine Minute",
        "10-20 min": "zehn bis zwanzig Minuten", "12 m²": "zwölf Quadratmeter", "1 Zeile": "eine Zeile", "1 Test": "ein Test",
        "im 3. Versuch": "im dritten Versuch", "die 2. Runde": "die zweite Runde", "in der 3. Zeile": "in der dritten Zeile",
        "GRIM-823": "GRIM achthundertdreiundzwanzig", "007": "null null sieben", "1e-9": "eins mal zehn hoch minus neun", "10⁶": "zehn hoch sechs", "3/4": "drei von vier",
    },
    "es": {
        # What a review found (GRIM-823), and the last unit of the list, which shows that none is missing.
        "$1,299.99": "mil doscientos noventa y nueve dólares con noventa y nueve centavos", "$5 millones": "cinco millones de dólares", "US$ 12,50": "doce dólares con cincuenta centavos", "el 3/1": "el tres de enero", "9:00-17:30": "nueve en punto a diecisiete treinta", "2½": "dos y medio", "90 km/h": "noventa kilómetros por hora", "#1528": "número mil quinientos veintiocho",
        "14:45": "catorce cuarenta y cinco", "9:00": "nueve en punto", "9:05": "nueve cero cinco", "48 h": "cuarenta y ocho horas",
        "27/12/2026": "veintisiete de diciembre de dos mil veintiséis", "2027-01-01": "primero de enero de dos mil veintisiete",
        "1 de enero de 2027": "primero de enero de dos mil veintisiete", "27 de diciembre": "veintisiete de diciembre", "1998": "mil novecientos noventa y ocho",
        "1998-2004": "mil novecientos noventa y ocho a dos mil cuatro",
        "12,50 €": "doce euros con cincuenta céntimos", "$12.50": "doce dólares con cincuenta centavos", "1 €": "un euro", "0,99 €": "noventa y nueve céntimos",
        "1.250 $": "mil doscientos cincuenta dólares", "2.000.000 $": "dos millones de dólares", "-5 €": "menos cinco euros",
        "98,6 %": "noventa y ocho coma seis por ciento", "3,14": "tres coma catorce", "3.14": "tres punto catorce", "2,05": "dos coma cero cinco",
        "1.250.000": "un millón doscientos cincuenta mil",
        "612 345 678": "seis uno dos, tres cuatro cinco, seis siete ocho", "+34 612 345 678": "más tres cuatro, seis uno dos, tres cuatro cinco, seis siete ocho",
        "912 34 56 78": "nueve uno dos, tres cuatro, cinco seis, siete ocho", "514 555-0199": "cinco uno cuatro, cinco cinco cinco, cero uno nueve nueve",
        "4.0.1": "cuatro punto cero punto uno", "v22.11": "v veintidós punto once", "192.168.0.1": "ciento noventa y dos punto ciento sesenta y ocho punto cero punto uno",
        "-12 °C": "menos doce grados", "110 ms": "ciento diez milisegundos", "1 min": "un minuto", "21 min": "veintiún minutos",
        "10-20 min": "diez a veinte minutos", "12 m²": "doce metros cuadrados", "1 línea": "una línea", "21 pruebas": "veintiuna pruebas", "200 líneas": "doscientas líneas",
        "21 archivos": "veintiún archivos", "1.er intento": "primer intento", "2.ª versión": "segunda versión", "n.º 5": "número cinco",
        "GRIM-823": "GRIM ochocientos veintitrés", "007": "cero cero siete", "1e-9": "uno por diez elevado a menos nueve", "10⁶": "diez elevado a seis", "3/4": "tres de cuatro",
    },
    "pt": {
        # What a review found (GRIM-823), and the last unit of the list, which shows that none is missing.
        "R$ 3 milhões": "três milhões de reais", "R$ 5 mil": "cinco mil reais", "US$ 12,50": "doze dólares e cinquenta centavos", "dia 3/1": "dia três de janeiro", "2½": "dois e meio", "90 km/h": "noventa quilômetros por hora", "#1528": "número mil quinhentos e vinte e oito",
        "14:45": "catorze e quarenta e cinco", "14h45": "catorze e quarenta e cinco", "9h": "nove horas", "9:00": "nove horas", "1:00": "uma hora",
        "27/12/2026": "vinte e sete de dezembro de dois mil e vinte e seis", "2027-01-01": "primeiro de janeiro de dois mil e vinte e sete",
        "1º de janeiro": "primeiro de janeiro", "1998": "mil novecentos e noventa e oito",
        "R$ 12,50": "doze reais e cinquenta centavos", "R$ 1": "um real", "$12.50": "doze dólares e cinquenta centavos", "0,99 €": "noventa e nove centavos",
        "1.250 $": "mil duzentos e cinquenta dólares", "2.000.000 $": "dois milhões de dólares", "-5 €": "menos cinco euros",
        "98,6 %": "noventa e oito vírgula seis por cento", "3,14": "três vírgula catorze", "3.14": "três ponto catorze", "2,05": "dois vírgula zero cinco",
        "(11) 91234-5678": "onze, nove um dois, três quatro, cinco seis sete oito", "514 555-0199": "cinco um quatro, cinco cinco cinco, zero um nove nove",
        "4.0.1": "quatro ponto zero ponto um", "v22.11": "v vinte e dois ponto onze", "192.168.0.1": "cento e noventa e dois ponto cento e sessenta e oito ponto zero ponto um",
        "-12 °C": "menos doze graus", "110 ms": "cento e dez milissegundos", "1 min": "um minuto",
        "10-20 min": "dez a vinte minutos", "12 m²": "doze metros quadrados", "1 linha": "uma linha", "2 linhas": "duas linhas", "200 linhas": "duzentas linhas", "21 testes": "vinte e um testes",
        "2ª versão": "segunda versão", "nº 5": "número cinco",
        "GRIM-823": "GRIM oitocentos e vinte e três", "007": "zero zero sete", "1e-9": "um vezes dez elevado a menos nove", "10⁶": "dez elevado a seis", "3/4": "três de quatro",
    },
    "it": {
        # What a review found (GRIM-823), and the last unit of the list, which shows that none is missing.
        "5 mln €": "cinque milioni di euro", "il 3/1": "il tre gennaio", "da 10-20 min": "da dieci a venti minuti", "dal 2019-2024": "dal duemiladiciannove a duemilaventiquattro", "2½": "due e mezzo", "90 km/h": "novanta chilometri all'ora", "#1528": "numero millecinquecentoventotto",
        "14:45": "quattordici e quarantacinque", "alle 14.45": "alle quattordici e quarantacinque", "alle 9:00": "alle nove", "48 h": "quarantotto ore",
        "27/12/2026": "ventisette dicembre duemilaventisei", "2027-01-01": "primo gennaio duemilaventisette", "1° gennaio 2027": "primo gennaio duemilaventisette",
        "1 gennaio": "primo gennaio", "27 dicembre": "ventisette dicembre", "1998": "millenovecentonovantotto", "1998-2004": "da millenovecentonovantotto a duemilaquattro",
        "12,50 €": "dodici euro e cinquanta", "$12.50": "dodici dollari e cinquanta", "1 €": "un euro", "0,99 €": "novantanove centesimi",
        "1.250 $": "milleduecentocinquanta dollari", "2.000.000 €": "due milioni di euro", "-5 €": "meno cinque euro",
        "98,6 %": "novantotto virgola sei per cento", "3,14": "tre virgola quattordici", "3.14": "tre punto quattordici", "2,05": "due virgola zero cinque",
        "333 1234567": "tre tre tre, uno due tre, quattro cinque sei sette", "02 1234 5678": "zero due, uno due tre quattro, cinque sei sette otto",
        "514 555-0199": "cinque uno quattro, cinque cinque cinque, zero uno nove nove",
        "4.0.1": "quattro punto zero punto uno", "v22.11": "v ventidue punto undici", "192.168.0.1": "centonovantadue punto centosessantotto punto zero punto uno",
        "-12 °C": "meno dodici gradi", "219 MB": "duecentodiciannove megabait", "110 ms": "centodieci millisecondi", "1 min": "un minuto", "21 min": "ventuno minuti",
        "10-20 min": "da dieci a venti minuti", "12 m²": "dodici metri quadrati", "1 riga": "una riga", "1 test": "un test", "1 script": "uno script", "21 righe": "ventuno righe",
        "2ª riga": "seconda riga", "3° tentativo": "terzo tentativo", "n. 5": "numero cinque",
        "GRIM-823": "GRIM ottocentoventitré", "007": "zero zero sette", "1e-9": "uno per dieci alla meno nove", "10⁶": "dieci alla sei", "3/4": "tre su quattro",
    },
    "nl": {
        # What a review found (GRIM-823), and the last unit of the list, which shows that none is missing.
        "€ 3 mln": "drie miljoen euro", "op 3-1": "op drie januari", "9-17 uur": "negen tot zeventien uur", "2½": "twee en een half", "90 km/h": "negentig kilometer per uur", "#1528": "nummer vijftienhonderdachtentwintig",
        "14:45": "veertien uur en vijfenveertig minuten", "14:45 uur": "veertien uur en vijfenveertig minuten", "14.45 uur": "veertien uur en vijfenveertig minuten", "9:01": "negen uur en een minuut", "14:45:10": "veertien uur, vijfenveertig minuten en tien seconden", "9 uur": "negen uur", "48 h": "achtenveertig uur",
        "27-12-2026": "zevenentwintig december tweeduizendzesentwintig", "2027-01-01": "een januari tweeduizendzevenentwintig", "27 december": "zevenentwintig december",
        "1998": "negentienhonderdachtennegentig", "1905": "negentienhonderdvijf", "1900": "negentienhonderd", "2026": "tweeduizendzesentwintig",
        "€ 12,50": "twaalf euro vijftig", "12,50 €": "twaalf euro vijftig", "1 €": "een euro", "0,99 €": "negenennegentig cent",
        "1.250 $": "duizendtweehonderdvijftig dollar", "2.000.000 €": "twee miljoen euro", "-5 €": "min vijf euro",
        "98,6 %": "achtennegentig komma zes procent", "3,14": "drie komma veertien", "3.14": "drie punt veertien", "2,05": "twee komma nul vijf",
        "06-12345678": "nul zes, een twee drie, vier vijf zes, zeven acht", "020 123 4567": "nul twee nul, een twee drie, vier vijf zes zeven",
        "514 555-0199": "vijf een vier, vijf vijf vijf, nul een negen negen",
        "4.0.1": "vier punt nul punt een", "v22.11": "v tweeëntwintig punt elf", "192.168.0.1": "honderdtweeënnegentig punt honderdachtenzestig punt nul punt een",
        "-12 °C": "min twaalf graden", "219 MB": "tweehonderdnegentien megabait", "110 ms": "honderdtien milliseconden", "1 min": "een minuut",
        "10-20 min": "tien tot twintig minuten", "12 m²": "twaalf vierkante meter", "21 regels": "eenentwintig regels", "2e poging": "tweede poging", "21ste": "eenentwintigste", "nr. 5": "nummer vijf",
        "GRIM-823": "GRIM achthonderddrieëntwintig", "007": "nul nul zeven", "1e-9": "een maal tien tot de macht min negen", "10⁶": "tien tot de macht zes", "3/4": "drie van de vier",
    },
    "en": {
        # What a review found (GRIM-823), and the last unit of the list, which shows that none is missing.
        "$5 million": "five million dollars", "US$12.50": "twelve dollars and fifty cents", "3½": "three and a half", "90 km/h": "ninety kilometers per hour", "#1528": "number fifteen twenty-eight",
        "14:45": "fourteen forty-five", "2:45 pm": "two forty-five PM", "9 am": "nine AM", "9:00": "nine o'clock", "9:05": "nine oh five",
        "December 27, 2026": "December twenty-seventh, twenty twenty-six", "December 27": "December twenty-seventh", "12/27/2026": "December twenty-seventh, twenty twenty-six",
        "2027-01-01": "January first, twenty twenty-seven", "1998": "nineteen ninety-eight", "2026": "twenty twenty-six",
        "$12.50": "twelve dollars and fifty cents", "$1": "one dollar", "$0.99": "ninety-nine cents", "$1,250": "one thousand two hundred fifty dollars", "-$5": "minus five dollars",
        "98.6%": "ninety-eight point six percent", "3.14": "three point one four", "2.05": "two point zero five", "1,250,000": "one million two hundred fifty thousand",
        "514 555-0199": "five one four, five five five, zero one nine nine",
        "4.0.1": "four point zero point one", "v22.11": "v twenty-two point eleven", "192.168.0.1": "one hundred ninety-two point one hundred sixty-eight point zero point one",
        "-12 °C": "minus twelve degrees", "219 MB": "two hundred nineteen megabytes", "110 ms": "one hundred ten milliseconds", "1 min": "one minute",
        "10-20 min": "ten to twenty minutes", "21st": "twenty-first", "3x": "three times",
        "GRIM-823": "GRIM eight hundred twenty-three", "007": "zero zero seven", "1e-9": "one times ten to the power of minus nine", "10⁶": "ten to the power of six", "3/4": "three of four",
    },
}
ODD = ("8" * 800, "1 " * 400, "1," * 400, "1." * 400, "1-" * 400, "12:" * 266, "514 " * 200, "1 234" * 160, "1.234" * 160, "$1" * 400, "-" * 799 + "1", " " * 799 + "1",
       "v1.2" * 200, "1e" * 400, "²♥" * 400, "1/2" * 266, "é1" * 400, "555-0199" * 100, "+1 " * 266, "01 " * 266, "0123-" * 160, "1. " * 266, "a " * 399 + "1", "\u0661\u0662", "٣,٥ €", "25:99", "99/99/9999", "2026-13-45")
# "…" as the voice gets it: a line that kept it went on with words that nobody wrote.
DOTS = {"Ja…": "Ja.", "Ja … ok": "Ja, ok", "Ja…ok": "Ja, ok", "Ja… Ok": "Ja. Ok", "Ja…?": "Ja?", "(Ja…)": "(Ja.)", "…ok": "ok", "Ja....": "Ja....", "Ja……": "Ja."}
failed = 0


def check(what, ok):
    global failed
    if not ok:
        failed += 1
        print(f"FAIL: {what}")


for code, shapes in SAID.items():
    spoken = __import__(f"spoken_{code}").spoken
    for written, said in shapes.items():
        for before, after in (("", ""), ("OK: ", "."), ("(", ") OK"), ("OK, ", ", OK")):
            got = spoken(before + written + after)
            check(f"{code} {before}{written}{after} -> {got!r}, not {said!r}", got == before + said + after)
    for written, said in DOTS.items():
        check(f"{code} {written} -> {spoken(written)!r}, not {said!r}", spoken(written) == said)
    slowest = 0.0
    for odd in ODD:
        began = time.process_time()
        said = spoken(odd)
        slowest = max(slowest, time.process_time() - began)
        check(f"{code}: a digit is left in {odd[:12]!r}...: {said[:80]!r}", not any(c.isdigit() for c in said))
    # Whatever the line, the rules take under a second of processor time (incantation C155), so a busy computer fails none. What this stops is a rule that never ends.
    check(f"{code}: the number rules took {slowest:.2f} s", slowest < 1)
    eight = spoken("8").strip()
    check(f"{code}: 800 digits are all said", len(re.findall(eight, spoken("8" * 800))) == 800)
    print(f"{code}: {len(shapes)} shapes, slowest odd line {slowest * 1000:.0f} ms")
print(f"{failed} failed")
sys.exit(1 if failed else 0)
