# How pocket-worker.py cuts a long line and which languages it keeps, with no model and no package. Run by
# tests/incantation-pocket.test.mts as
#   python3 -I tests/incantation-pocket-worker.py <pocket-worker.py>
import importlib.util
import os
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
WORKER = sys.argv.pop(1)
spec = importlib.util.spec_from_file_location("pocket_worker", WORKER)
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)

words = lambda text: len(text.split())


class Chunks(unittest.TestCase):
    def test_it_is_cut_at_a_sentence_then_a_comma_then_a_space(self):
        self.assertEqual(w.chunks("Un deux trois. Quatre cinq. Six sept huit neuf.", words, 5), ["Un deux trois. Quatre cinq.", "Six sept huit neuf."])
        self.assertEqual(w.chunks("Un deux trois, quatre cinq six, sept.", words, 4), ["Un deux trois,", "quatre cinq six, sept."])
        self.assertEqual(w.chunks("un deux trois quatre cinq", words, 2), ["un deux", "trois quatre", "cinq"])

    def test_no_word_is_lost_or_said_twice(self):
        line = ("Le premier test passe, le deuxième aussi. Et je regarde pourquoi le troisième prend autant de temps ? " * 8).strip()
        cut = w.chunks(line, words, 7)
        self.assertEqual(" ".join(cut), line)
        self.assertLessEqual(max(map(words, cut)), 7)

    def test_a_word_over_the_limit_is_cut_inside(self):
        self.assertEqual(w.chunks("a bb " + "c" * 25, len, 10), ["a bb", "c" * 10, "c" * 10, "c" * 5])


class Kept(unittest.TestCase):
    def test_the_two_languages_used_last_stay_in_memory(self):
        made = []

        def make(folder, id, code, first):
            self.assertLess(len(voices.kept), 2, "one makes room before the next loads")
            made.append(code)
            return code

        voices = w.Voices("root", [{"id": id, "code": id, "voice": "one"} for id in ("aa", "bb", "cc")], make)
        for code in ("aa", "bb", "aa", "cc", "aa", "bb"):
            self.assertEqual(voices.of(code), code)
        self.assertEqual(made, ["aa", "bb", "cc", "bb"])

    def test_english_stays_whatever_else_is_spoken(self):
        made = []
        languages = [{"id": id, "code": id, "voice": "one"} for id in ("en", "aa", "bb")]
        voices = w.Voices("root", languages, lambda folder, id, code, first: made.append(code) or code)
        for code in ("en", "aa", "bb", "aa", "en"):
            voices.of(code)
        self.assertEqual(made, ["en", "aa", "bb", "aa"])


class Words(unittest.TestCase):
    def test_each_language_has_its_own_number_words(self):
        with tempfile.TemporaryDirectory() as folder:
            w.HERE = folder
            for code in ("aa", "bb"):
                with open(os.path.join(folder, f"spoken_{code}.py"), "w", encoding="utf-8") as f:
                    f.write(f"spoken = lambda text: '{code} ' + text\n")
            self.assertEqual([w.spoken_in(code)("9") for code in ("aa", "bb")], ["aa 9", "bb 9"])

    def test_a_line_that_its_numbers_make_too_long_fails_alone(self):
        voice = w.Voice.__new__(w.Voice)
        voice.first, voice.voice, voice.spoken = "one", lambda name: name, lambda text: text * 10
        with self.assertRaisesRegex(ValueError, "too long"):
            voice.speak("9" * 800)


unittest.main()
