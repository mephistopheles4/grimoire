# One added language on its real model: pocket-worker.py speaks lines that hold numbers, and cohere-worker.py turns each back
# into text, which must hold the same numbers and be in that language. tests/incantation-pocket-live.mts runs it for each
# language but French, which has tests/incantation-pocket-live.py. No sound is played and no mic is opened.
#   <the languages' python> -I incantation-languages-live.py <engines dir> <runtime dir> <runtime python> <id> <code> <every language, as the engine names it, in JSON>
import base64
import json
import os
import re
import subprocess
import sys
import time

import numpy as np

ENGINES, RUNTIME, PYTHON, ID, CODE, EVERY = sys.argv[1:7]
sys.dont_write_bytecode = True
sys.path.append(os.path.join(ENGINES, "pocket"))
spoken = __import__(f"spoken_{CODE}").spoken

# Six lines with numbers in each, one that ends in the character that made the voices invent words, and, but for English, four more for
# telling the language from English and from the other added ones by the words of a line.
LINES = {
    "de": ["Es sind noch 23 Tests, und um 14:45 Uhr sollte alles fertig sein.", "Das Treffen ist am 27.12.2026 um 9 Uhr.", "Das kostet 12,50 € im Monat.", "98,6 % der Tests laufen durch.", "Die erste Version kam 1998 heraus.", "Die Version 4.0.1 ist da."],
    "es": ["Quedan 23 pruebas, y todo debería estar listo a las 14:45.", "La reunión es el 27/12/2026 a las 9:00.", "Cuesta 12,50 € al mes.", "El 98,6 % de las pruebas pasa.", "La primera versión salió en 1998.", "La versión 4.0.1 ya está lista."],
    "pt": ["Faltam 23 testes, e tudo deve ficar pronto às 14h45.", "A reunião é no dia 27/12/2026, às 9h.", "Custa R$ 12,50 por mês.", "98,6 % dos testes passam.", "A primeira versão saiu em 1998.", "A versão 4.0.1 já saiu."],
    "it": ["Restano 23 test, e tutto dovrebbe essere pronto alle 14:45.", "La riunione è il 27/12/2026 alle 9:00.", "Costa 12,50 € al mese.", "Il 98,6 % dei test passa.", "La prima versione è uscita nel 1998.", "La versione 4.0.1 è pronta."],
    "nl": ["Er zijn nog 23 tests, en alles zou om 14:45 uur klaar moeten zijn.", "De vergadering is op 27-12-2026 om 9 uur.", "Het kost € 12,50 per maand.", "98,6 % van de tests slaagt.", "De eerste versie kwam uit in 1998.", "Versie 4.0.1 is klaar."],
    "en": ["There are 23 tests left, and all of it should be done at 2:45 pm.", "The meeting is on December 27, 2026 at 9:00.", "It costs $12.50 a month.", "98.6% of the tests pass.", "The first version came out in 1998.", "Version 4.0.1 is ready."],
}[CODE]
DOTS = {"de": "Ich sehe mir die Dateien an…", "es": "Voy a mirar los archivos…", "pt": "Vou olhar os arquivos…", "it": "Guardo subito i risultati…", "nl": "Ik kijk even naar de bestanden…", "en": "I'll look at the files…"}[CODE]
WHICH = {
    "de": ["Ich habe den Pull Request geöffnet.", "Der Build ist grün und läuft durch.", "Soll ich jetzt damit weitermachen?", "Achtung, das löscht den ganzen Ordner."],
    "es": ["He abierto la pull request ahora mismo.", "Dos pruebas fallan en el listener.", "¿Quieres que siga con esto ahora?", "Atención, esto borra toda la carpeta."],
    "pt": ["Eu abri a pull request agora mesmo.", "Dois testes não passam no listener.", "Você quer que eu continue agora?", "Atenção, isso apaga a pasta inteira."],
    "it": ["Ho aperto la pull request proprio adesso.", "Due test non passano nel listener.", "Vuoi che vada avanti con questo?", "Attenzione, questo cancella tutta la cartella."],
    "nl": ["Ik heb de pull request net geopend.", "Twee tests slagen niet in de listener.", "Wil je dat ik nu verder ga?", "Let op, dit verwijdert de hele map."],
}.get(CODE, [])
ENGLISH = ["I opened the pull request just now.", "Two tests fail in the listener.", "Do you want me to go on now?", "Careful, this deletes the whole folder."]
failed = False


def check(what, ok):
    global failed
    print(f"{'ok' if ok else 'FAIL'}: {what}")
    failed = failed or not ok


def start(python, *args, **env):
    p = subprocess.Popen([python, "-I", *args], env={**os.environ, **env}, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
    if '"ready": true' not in p.stdout.readline():
        sys.exit(f"no ready mark from {args[0]}")
    return p


def ask(p, request):
    p.stdin.write(json.dumps(request, ensure_ascii=False) + "\n")
    p.stdin.flush()
    return json.loads(p.stdout.readline())


def pcm16k(reply):
    x = np.frombuffer(base64.b64decode(reply["pcm"]), dtype="<i2").astype(np.float64)
    n = int(len(x) * 16000 / reply["rate"])
    return np.round(np.interp(np.arange(n) * reply["rate"] / 16000, np.arange(len(x)), x)).astype("<i2").tobytes()


def words(text):
    return re.findall(r"[^\W\d_]+", text.lower())


def as_written(heard):
    """What the hearing model writes, in the shapes the number rules read: `12,50 Euro` is a price, and 14.45 a time."""
    heard = re.sub(r"(?<=\d) ?(?:euros?|Euros?)\b", " €", heard)
    heard = re.sub(r"(\d+(?:,\d+)?) ?reais\b", r"R$ \1", heard)
    return re.sub(r"(?<![\d.,$])([01]?\d|2[0-3])\.([0-5]\d)(?![\d.,]?\d)", r"\1:\2", heard)


# Every word that a number up to 2100 or a day of a month can hold, but for "and" and the words that are articles too.
NOT_COUNTED = set("uno una uma ein eine een und en y e dezember diciembre dezembro dicembre december de am a an".split())
NUMBERS = {w for n in range(2101) for w in words(spoken(str(n)))} | {w for d in range(1, 32) for w in words(spoken(f"{d}.12.2026"))}
NUMBERS -= NOT_COUNTED


def numbers(text):
    return [w for w in words(spoken(as_written(text))) if w in NUMBERS]


def is_said(line, heard):
    """The same numbers in the same order, and no sentence of the voice's own after the line."""
    return numbers(heard) == numbers(line) and abs(len(words(spoken(as_written(heard)))) - len(words(spoken(line)))) <= 2


# A proxy that is not there: were the worker to fetch anything, it would fail to start.
NOWHERE = "http://127.0.0.1:9"
voice = start(sys.executable, os.path.join(ENGINES, "pocket-worker.py"), os.path.join(RUNTIME, "pocket"), EVERY, HTTPS_PROXY=NOWHERE, HTTP_PROXY=NOWHERE, ALL_PROXY=NOWHERE)
check(f"{ID} loads", ask(voice, {"load": CODE}) == {"ok": True})
replies, speeds = [], []
for line in [*LINES, DOTS]:
    began = time.perf_counter()
    reply = ask(voice, {"text": line, "lang": CODE})
    took = time.perf_counter() - began
    if not reply.get("ok") or not reply.get("pcm"):
        sys.exit(f"no sound for {line!r}")
    speeds.append(len(base64.b64decode(reply["pcm"])) / 2 / reply["rate"] / took)
    replies.append(reply)
for lang, lines in ([(CODE, WHICH)] if WHICH else []) + [("en", ENGLISH)]:
    wrong = [line for line in lines if ask(voice, {"which": line}).get("lang") != lang]
    check(f"{len(lines)} lines are told as {lang} {wrong or ''}", not wrong)
voice.stdin.close()
voice.wait(timeout=60)
# Not judged: French has the same model size, and its test holds the speed.
print(f"speed {sorted(speeds)[len(speeds) // 2]:.1f}x real time (slowest {min(speeds):.1f}x)")

cohere = start(PYTHON, os.path.join(ENGINES, "cohere-worker.py"), os.path.join(RUNTIME, "cohere-nano"))
for line, reply in zip(LINES, replies):
    got = ask(cohere, {"pcm": base64.b64encode(pcm16k(reply)).decode("ascii")})
    check(f"{line!r} was heard as {got.get('text')!r} [{got.get('lang')}]", got.get("lang") == CODE and is_said(line, got.get("text", "")))
heard = ask(cohere, {"pcm": base64.b64encode(pcm16k(replies[-1])).decode("ascii")}).get("text", "")
check(f"{DOTS!r} was heard as {heard!r}", words(heard) == words(DOTS))
cohere.stdin.close()
cohere.wait(timeout=60)
sys.exit(1 if failed else 0)
