// What the French part is made of (docs/spec/incantation/03-modules.md, GRIM-823): Kyutai's Pocket TTS with its small French
// model. french.mjs installs it, in a folder of its own, and nothing here is fetched for a person who uses only English.
//
// **The lock files** are the output of `uv pip compile --no-config --index-url https://pypi.org/simple --generate-hashes
// --only-binary :all: --python-version 3.12 --python-platform <target> --overrides <overrides> requirements.in`, its header
// dropped, with the targets pins.mjs names (macOS at 14.0). requirements.in holds pocket-tts, torch, tokenizers,
// unicode-rbnf and py3langid at the locks' own pins. The overrides hold `fastapi`, `uvicorn`, `typer` and
// `python-multipart`, each marked `; python_version < '3'`: the package's web server and command line, which nothing here
// starts. `tokenizers` stays below 1.0: pocket-tts 4.0.1 fails with 1.0.1.
//
// **PyTorch on Linux** is one file named by its address and its hash, from PyTorch's own host: PyPI's Linux build is the one
// for NVIDIA cards, 547 MB and NVIDIA's packages besides. Its version is the one the other two systems take from PyPI, so scripts/python-audit.mts
// can look it up by version.
//
// **The model files** are safetensors, which hold numbers and run nothing when they are loaded.
import { FRENCH_VOICES } from '../french-voices.mjs';

const REPO = '/kyutai/pocket-tts-without-voice-cloning/resolve';
const MB = 1_000_000;

export const FRENCH_PINS = Object.freeze({
  // By system: the lock, what its packages take to download, and the Python layer on disk. The sizes are for the plan:
  // the disk ones were measured by CI, which fails when one is off by a tenth, but for Linux on ARM, which has Linux's.
  LOCKS: {
    'win32-x64': { file: 'lock-french-win32-x64.txt', download: 208 * MB, disk: 958 * MB, hosts: [] },
    'darwin-arm64': { file: 'lock-french-darwin-arm64.txt', download: 180 * MB, disk: 877 * MB, hosts: [] },
    'linux-x64': { file: 'lock-french-linux-x64.txt', download: 303 * MB, disk: 1242 * MB, hosts: ['download-r2.pytorch.org'] },
    'linux-arm64': { file: 'lock-french-linux-arm64.txt', download: 255 * MB, disk: 1242 * MB, hosts: ['download-r2.pytorch.org'] },
  },
  HOSTS: ['huggingface.co', 'us.aws.cdn.hf.co', 'pypi.org', 'files.pythonhosted.org'],
  GAPS: { 'darwin-x64': 'PyTorch, which the French voice runs on, no longer publishes a build for Intel Macs' },
  // [the file here, its address on Hugging Face, its size, its sha256]
  MODEL: [
    ['model/model.safetensors', `${REPO}/1e08e6a23401048648a9fdcfde2f89348215c2a7/languages/french/model.safetensors`, 219029196, '56366cfed6c25bfcd3bf4c61e66e06efaf52e78a5d06e1dcade1c588495bc699'],
    ['model/tokenizer.json', `${REPO}/8843db76457a91db32077edf8dfcd1c0e3e755fd/languages/french/tokenizer.json`, 246403, '6211acffe9cb95172f71f0051f18e26ea305b2b32ea00b331ee976551c70887f'],
  ],
  VOICES: FRENCH_VOICES.map(v => [`voices/${v.id}.safetensors`, `${REPO}/a7056f505a4a8ca72d8b5fb1440071d6f1a35739/languages/french/embeddings/${v.id}.safetensors`, v.size, v.sha256]),
});
