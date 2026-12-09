# Cohere Transcribe 2.0 nano worker (docs/spec/0054, S4 and S5). Loads the q4 ONNX encoder and
# decoder once and keeps them warm. One JSON line in per turn ({"pcm": base64 16-bit mono 16 kHz}),
# one JSON line out ({"ok": true, "text": ..., "lang": ...} or {"ok": false}); {"ready": true} after
# its warm-up. The language of each turn is read from the decoder's scores at the prompt's language
# slot, over the model's 14 languages, unless argv[2] names one.
# Exits when stdin closes, so it ends with the listener. Nothing is written anywhere.
#
#   python -I cohere-worker.py <model folder> [<language>]
#
# numpy, onnxruntime and the model load only in main(), so a test drives decode() from a plain Python.
import base64
import json
import sys

LANGS = ('ar', 'de', 'el', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'vi', 'zh')
# The chat template's prompt up to the language slot; the language token comes next.
PROMPT = ('▁', '<|startofcontext|>', '<|startoftranscript|>', '<|pnc|>', '<|verbatim|>')
EOS = 3
MAX_STEPS = 400


def decode(step, prompt_ids, lang_ids, fixed_lang=None, eos=EOS, argmax=None, max_steps=MAX_STEPS):
    """The decode loop. `step(feed_ids)` runs the decoder on the ids fed (its cache is its own) and
    returns the scores at the last position. The first step is the prompt: its scores at the language
    slot pick the language among `lang_ids` ({code: token id}), unless `fixed_lang` is one of them.
    Then that language's token is fed and the words are decoded greedily to `eos`.
    Returns (token ids, language)."""
    argmax = argmax or (lambda s: max(range(len(s)), key=s.__getitem__))
    scores = step(list(prompt_ids))
    lang = fixed_lang if fixed_lang in lang_ids else max(sorted(lang_ids), key=lambda code: scores[lang_ids[code]])
    out = []
    scores = step([lang_ids[lang]])
    for _ in range(max_steps):
        nxt = int(argmax(scores))
        if nxt == eos:
            break
        out.append(nxt)
        scores = step([nxt])
    return out, lang


def detokenize(ids, id2piece):
    """The words of the ids: special tokens ('<|...|>') left out, '▁' read as a space."""
    return ''.join(p for p in (id2piece[i] for i in ids) if not p.startswith('<|')).replace('▁', ' ').strip()


def main():
    import onnxruntime as ort

    ort.disable_telemetry_events()
    import numpy as np

    model_dir = sys.argv[1]
    fixed_lang = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] in LANGS else None

    def hz_to_mel(f):
        f = np.asarray(f, dtype=np.float64)
        return np.where(f >= 1000.0, 15.0 + np.log(np.maximum(f, 1e-10) / 1000.0) / (np.log(6.4) / 27.0), f / (200.0 / 3))

    def mel_to_hz(m):
        m = np.asarray(m, dtype=np.float64)
        return np.where(m >= 15.0, 1000.0 * np.exp((np.log(6.4) / 27.0) * (m - 15.0)), m * (200.0 / 3))

    def mel_filters(sr=16000, n_fft=512, n_mels=128):
        fft_freqs = np.linspace(0, sr / 2, n_fft // 2 + 1)
        pts = mel_to_hz(np.linspace(hz_to_mel(0), hz_to_mel(sr / 2), n_mels + 2))
        fdiff = np.diff(pts)
        ramps = pts[:, None] - fft_freqs[None, :]
        w = np.maximum(0, np.minimum(-ramps[:-2] / fdiff[:-1, None], ramps[2:] / fdiff[1:, None]))
        w *= (2.0 / (pts[2:n_mels + 2] - pts[:n_mels]))[:, None]
        return w.astype(np.float32)

    fb = mel_filters()
    win = np.zeros(512, dtype=np.float32)
    win[56:456] = np.hanning(400).astype(np.float32)

    # 16 kHz, pre-emphasis 0.97, n_fft 512 with a 400-wide Hann window, hop 160, 128 mel bands,
    # log, then each band to zero mean and unit spread: the model's preprocessor_config.json.
    def features(x):
        x = np.concatenate([x[:1], x[1:] - 0.97 * x[:-1]])
        xp = np.pad(x, (256, 256))
        n = 1 + (len(xp) - 512) // 160
        frames = np.lib.stride_tricks.as_strided(xp, shape=(n, 512), strides=(xp.strides[0] * 160, xp.strides[0]))
        logmel = np.log((np.abs(np.fft.rfft(frames * win, axis=1)) ** 2) @ fb.T + 2.0 ** -24)
        m = logmel[:max(2, len(x) // 160)]
        return ((logmel - m.mean(axis=0, keepdims=True)) / (m.std(axis=0, ddof=1, keepdims=True) + 1e-5)).astype(np.float32)

    with open(f'{model_dir}/tokenizer.json', encoding='utf-8') as f:
        tok = json.load(f)
    vocab = tok['model']['vocab']
    id2piece = {i: p[0] for i, p in enumerate(vocab)} if isinstance(vocab, list) else {i: p for p, i in vocab.items()}
    for a in tok.get('added_tokens', []):
        id2piece[a['id']] = a['content']
    piece2id = {p: i for i, p in id2piece.items()}
    lang_ids = {code: piece2id[f'<|{code}|>'] for code in LANGS}
    prompt_ids = [piece2id[p] for p in PROMPT]

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    enc = ort.InferenceSession(f'{model_dir}/onnx/encoder_model_q4.onnx', opts, providers=['CPUExecutionProvider'])
    dec = ort.InferenceSession(f'{model_dir}/onnx/decoder_model_merged_q4.onnx', opts, providers=['CPUExecutionProvider'])
    dec_in = [i.name for i in dec.get_inputs()]
    dec_out = [o.name for o in dec.get_outputs()]

    def transcribe(x):
        if len(x) < 1600:
            return '', None
        h = enc.run(['last_hidden_state'], {'input_features': features(x)[None]})[0]
        past = {n: np.zeros((1, 4 if '.decoder.' in n else 8, 0, 128), dtype=np.float32) for n in dec_in if n.startswith('past_key_values')}
        first = [True]

        def step(feed_ids):
            res = dec.run(None, {'input_ids': np.array([feed_ids], dtype=np.int64), 'encoder_hidden_states': h, **past})
            for n, v in zip(dec_out[1:], res[1:]):
                key = n.replace('present', 'past_key_values')
                # The cross-attention cache is made on the first step and kept.
                if first[0] or '.encoder.' not in key:
                    past[key] = v
            first[0] = False
            return res[0][0, -1]

        ids, lang = decode(step, prompt_ids, lang_ids, fixed_lang, argmax=np.argmax)
        return detokenize(ids, id2piece), lang

    transcribe(np.zeros(16000, dtype=np.float32))  # warm
    out = sys.stdout
    out.write(json.dumps({'ready': True}) + '\n')
    out.flush()

    for line in sys.stdin:
        try:
            pcm = base64.b64decode(json.loads(line)['pcm'])
            x = np.frombuffer(pcm, dtype='<i2').astype(np.float32) / 32768.0
            text, lang = transcribe(x)
            reply = {'ok': True, 'text': text, 'lang': lang}
        except Exception:
            reply = {'ok': False}
        out.write(json.dumps(reply) + '\n')
        out.flush()


if __name__ == '__main__':
    main()
