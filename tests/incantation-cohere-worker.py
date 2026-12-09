# Claim 7 of docs/spec/0054: cohere-worker.py's decode loop, with a fake decoder in place of the
# model. No numpy, no onnxruntime, no model. Run by tests/incantation-cohere.test.mjs as
#   python3 -I tests/incantation-cohere-worker.py <cohere-worker.py>
import importlib.util
import sys
import unittest

sys.dont_write_bytecode = True
WORKER = sys.argv.pop(1)
spec = importlib.util.spec_from_file_location('cohere_worker', WORKER)
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)

LANG_IDS = {'en': 20, 'fr': 21, 'de': 22}
PROMPT = [7, 1, 2, 4, 5]
V = 32


def scores_for(best, also=None):
    s = [0.0] * V
    s[best] = 5.0
    if also is not None:
        s[also] = 4.0
    return s


class FakeDecoder:
    """Answers the prompt with scores whose highest language is `heard`, then the words in `words`, then EOS.
    Its highest score at the language slot is a word, not a language, as a real decoder's can be."""

    def __init__(self, heard, words):
        self.heard, self.words, self.fed = heard, list(words), []

    def __call__(self, feed_ids):
        self.fed.append(list(feed_ids))
        if len(self.fed) == 1:
            return scores_for(9, also=LANG_IDS[self.heard])
        return scores_for(self.words.pop(0) if self.words else w.EOS)


class Decode(unittest.TestCase):
    def test_language_from_the_slot(self):
        d = FakeDecoder('fr', [10, 11])
        ids, lang = w.decode(d, PROMPT, LANG_IDS)
        self.assertEqual(lang, 'fr')
        self.assertEqual(ids, [10, 11])
        self.assertEqual(d.fed[0], PROMPT, 'the prompt goes first, up to the language slot')
        self.assertEqual(d.fed[1], [LANG_IDS['fr']], 'the language found is fed next')
        self.assertEqual(d.fed[2:], [[10], [11]])

    def test_a_fixed_language_is_fed_whatever_the_scores(self):
        d = FakeDecoder('fr', [10])
        ids, lang = w.decode(d, PROMPT, LANG_IDS, fixed_lang='de')
        self.assertEqual((ids, lang), ([10], 'de'))
        self.assertEqual(d.fed[1], [LANG_IDS['de']])

    def test_an_unknown_fixed_language_is_detected_instead(self):
        _, lang = w.decode(FakeDecoder('en', []), PROMPT, LANG_IDS, fixed_lang='xx')
        self.assertEqual(lang, 'en')

    def test_the_loop_stops_at_max_steps(self):
        ids, _ = w.decode(lambda feed: scores_for(10), PROMPT, LANG_IDS, max_steps=5)
        self.assertEqual(ids, [10] * 5)

    def test_the_real_prompt_and_languages(self):
        self.assertEqual(w.PROMPT, ('▁', '<|startofcontext|>', '<|startoftranscript|>', '<|pnc|>', '<|verbatim|>'))
        self.assertEqual(len(w.LANGS), 14)
        self.assertIn('fr', w.LANGS)

    def test_detokenize_leaves_out_special_tokens(self):
        pieces = {1: '<|fr|>', 2: '▁Bon', 3: 'jour', 4: '▁!', 5: '<|endoftext|>'}
        self.assertEqual(w.detokenize([1, 2, 3, 4, 5], pieces), 'Bonjour !')


if __name__ == '__main__':
    unittest.main(argv=['cohere-worker-test'], verbosity=1)
