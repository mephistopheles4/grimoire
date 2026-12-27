# The French worker's number rules, with the real unicode-rbnf. tests/incantation-french-live.mts runs it on Linux, macOS
# and Windows; the check script has no such package, so it does not run there.
#   <french python> -I incantation-french-words.py <french-worker.py>
import importlib.util
import re
import sys
import time

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("french_worker", sys.argv[1])
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)

SAID = {
    # Times.
    "14 h 45": "quatorze heures quarante-cinq",
    "14h45": "quatorze heures quarante-cinq",
    "14:45": "quatorze heures quarante-cinq",
    "14\u00a0h\u00a045": "quatorze heures quarante-cinq",
    "14:45:10": "quatorze heures quarante-cinq et dix secondes",
    "9 h 05": "neuf heures cinq",
    "9:00": "neuf heures",
    "1 h": "une heure",
    "21 h": "vingt-et-une heures",
    "12 h": "midi",
    "12 h 30": "midi trente",
    "48 h": "quarante-huit heures",
    "24 h 30": "vingt-quatre heures trente",
    "1,5 h": "une virgule cinq heure",
    "1 heure": "une heure",
    "0 h": "minuit",
    "00:15": "minuit quinze",
    # Dates and years.
    "1er janvier 2027": "premier janvier deux mille vingt-sept",
    "2027-01-01": "premier janvier deux mille vingt-sept",
    "27/12/2026": "vingt-sept décembre deux mille vingt-six",
    "27 décembre 2026": "vingt-sept décembre deux mille vingt-six",
    "1998": "mille neuf cent quatre-vingt-dix-huit",
    "2000": "deux mille",
    "2026": "deux mille vingt-six",
    # Prices.
    "12,50 $": "douze dollars et cinquante cents",
    "$12.50": "douze dollars et cinquante cents",
    "1 $": "un dollar",
    "0,99 $": "quatre-vingt-dix-neuf cents",
    "1,01 $": "un dollar et un cent",
    "1 250 $": "mille deux cent cinquante dollars",
    "1\u202f250\u00a0$": "mille deux cent cinquante dollars",
    "2 000 000 $": "deux millions de dollars",
    "-5 $": "moins cinq dollars",
    "3 €": "trois euros",
    "3,20 €": "trois euros et vingt centimes",
    # Percentages and decimals with a comma.
    "98,6 %": "quatre-vingt-dix-huit virgule six pour cent",
    "100%": "cent pour cent",
    "0,5 %": "zéro virgule cinq pour cent",
    "3,14": "trois virgule quatorze",
    "2,05": "deux virgule zéro cinq",
    "1,125": "un virgule cent vingt-cinq",
    "3,14159": "trois virgule un quatre un cinq neuf",
    # Phone numbers.
    "514 555-0199": "cinq un quatre, cinq cinq cinq, zéro un neuf neuf",
    "514-555-0199": "cinq un quatre, cinq cinq cinq, zéro un neuf neuf",
    "514.555.0199": "cinq un quatre, cinq cinq cinq, zéro un neuf neuf",
    "514 555 0199": "cinq un quatre, cinq cinq cinq, zéro un neuf neuf",
    "(514) 555-0199": "cinq un quatre, cinq cinq cinq, zéro un neuf neuf",
    "5145550199": "cinq un quatre, cinq cinq cinq, zéro un neuf neuf",
    "1-800-555-0199": "un, huit zéro zéro, cinq cinq cinq, zéro un neuf neuf",
    "+1 514 555-0199": "un, cinq un quatre, cinq cinq cinq, zéro un neuf neuf",
    "06 12 34 56 78": "zéro six, douze, trente-quatre, cinquante-six, soixante-dix-huit",
    "0612345678": "zéro six, douze, trente-quatre, cinquante-six, soixante-dix-huit",
    "+33 6 12 34 56 08": "plus trente-trois, six, douze, trente-quatre, cinquante-six, zéro huit",
    # Versions, ordinals, units.
    "4.0.1": "quatre point zéro point un",
    "v22.11": "v vingt-deux point onze",
    "2e": "deuxième",
    "21e": "vingt-et-unième",
    "5e": "cinquième",
    "9e": "neuvième",
    "2nd": "deuxième",
    "3èmes": "troisième",
    "80e": "quatre-vingtième",
    "1re": "première",
    "-12 °C": "moins douze degrés",
    "219 Mo": "deux cent dix-neuf mégaoctets",
    "110 ms": "cent dix millisecondes",
    "1,5 s": "une virgule cinq seconde",
    "21 min": "vingt-et-une minutes",
    "12 m²": "douze mètres carrés",
    "90 km/h": "quatre-vingt-dix kilomètres à l'heure",
    "21 tâches": "vingt-et-une tâches",
    "10-20 min": "dix à vingt minutes",
    "9-17 h": "neuf à dix-sept heures",
    "10-20 $": "dix à vingt dollars",
    "3/4 min": "trois sur quatre minutes",
    "12/21 tâches": "douze sur vingt-et-un tâches",
    "A4 pages": "A quatre pages",
    "v2.1 lignes": "v deux point un lignes",
    "10⁶": "dix puissance six",
    "10¹²": "dix puissance douze",
    "10⁻³": "dix puissance moins trois",
    "10⁻⁹ s": "dix puissance moins neuf secondes",
    "x²": "x au carré",
    "3x": "trois fois",
    "PR #1528": "PR numéro mille cinq cent vingt-huit",
    "lignes 10-20": "lignes dix à vingt",
    # The odd ones.
    "GRIM-823": "GRIM huit cent vingt-trois",
    "3/4": "trois sur quatre",
    "192.168.0.1": "cent quatre-vingt-douze point cent soixante-huit point zéro point un",
    "1e-9": "un fois dix puissance moins neuf",
    "007": "zéro zéro sept",
    "utf8": "utf huit",
    "8bits": "huit bits",
    "1,250,000": "un million deux cent cinquante mille",
    "25:99": "vingt-cinq:quatre-vingt-dix-neuf",
    "\u0661\u0662": "douze",
}
failed = 0


def check(what, ok):
    global failed
    if not ok:
        failed += 1
        print(f"FAIL: {what}")


for written, said in SAID.items():
    for before, after in (("", ""), ("Voilà : ", "."), ("(", ") et puis voilà"), ("C'est ", ", oui")):
        got = w.spoken(before + written + after)
        check(f"{before}{written}{after!r} -> {got!r}, not {said!r}", got == before + said + after)

# Whatever the line, no digit is left and the rules take under a second (incantation C155). The limit is far from the time
# they take, which is printed, and what it stops is a rule that never ends.
slowest = 0.0
for odd in ("8" * 800, "1 " * 400, "1," * 400, "1." * 400, "1-" * 400, "12:" * 266, "514 " * 200, "1 234" * 160, "$1" * 400, "-" * 799 + "1", " " * 799 + "1", "v1.2" * 200, "1e" * 400, "\u00b2\u0665" * 400, "1/2" * 266, "é1" * 400, "555-0199" * 100):
    began = time.perf_counter()
    said = w.spoken(odd)
    slowest = max(slowest, time.perf_counter() - began)
    check(f"a digit is left in {odd[:12]!r}...: {said[:80]!r}", not any(c.isdigit() for c in said))
check(f"the number rules took {slowest:.2f} s", slowest < 1)
check("800 digits are all said", len(re.findall("huit", w.spoken("8" * 800))) == 800)
print(f"{len(SAID)} shapes, {failed} failed, slowest odd line {slowest * 1000:.0f} ms")
sys.exit(1 if failed else 0)
