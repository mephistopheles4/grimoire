# How french-worker.py cuts a long line, with no model and no package. Run by
# tests/incantation-french.test.mts as
#   python3 -I tests/incantation-french-worker.py <french-worker.py>
import importlib.util
import sys
import unittest

sys.dont_write_bytecode = True
WORKER = sys.argv.pop(1)
spec = importlib.util.spec_from_file_location("french_worker", WORKER)
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)

words = lambda text: len(text.split())


class Chunks(unittest.TestCase):
    def test_a_short_line_is_one_piece(self):
        self.assertEqual(w.chunks("C'est fait. Tout passe.", words, 5), ["C'est fait. Tout passe."])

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


unittest.main()
