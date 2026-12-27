// What the languages beside English run on (docs/spec/incantation/03-modules.md, GRIM-823): the Python layer of Kyutai's Pocket
// TTS, there once for them all. pocket.mjs installs it with the first of them, and nothing here is fetched for a person who
// uses only English. Each language's own files are pinned in ../languages/.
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
const MB = 1_000_000;

export const POCKET_PINS = Object.freeze({
  // By system: the lock, what its packages take to download, and the Python layer on disk. The sizes are for the plan:
  // the disk ones were measured by CI, which fails when one is off by a tenth, but for Linux on ARM, which has Linux's.
  LOCKS: {
    'win32-x64': { file: 'lock-pocket-win32-x64.txt', download: 208 * MB, disk: 958 * MB, hosts: [] },
    'darwin-arm64': { file: 'lock-pocket-darwin-arm64.txt', download: 180 * MB, disk: 877 * MB, hosts: [] },
    'linux-x64': { file: 'lock-pocket-linux-x64.txt', download: 303 * MB, disk: 1242 * MB, hosts: ['download-r2.pytorch.org'] },
    'linux-arm64': { file: 'lock-pocket-linux-arm64.txt', download: 255 * MB, disk: 1242 * MB, hosts: ['download-r2.pytorch.org'] },
  },
  HOSTS: ['pypi.org', 'files.pythonhosted.org'],
  MODEL_HOSTS: ['huggingface.co', 'us.aws.cdn.hf.co'],
  GAPS: { 'darwin-x64': 'PyTorch, which these voices run on, no longer publishes a build for Intel Macs' },
});
