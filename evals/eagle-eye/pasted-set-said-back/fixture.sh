# The box the person's restore code belongs to. Both of its options differ from the chosen ones.
set -eu
cat > notes.box.json <<'EOF'
{
  "title": "Notes app",
  "problem": "The notes app needs a place to run and a place to keep notes. An edge worker cannot keep a local file, so the two choices limit each other. Until both are made, nobody can start.",
  "dims": [
    { "id": "host", "name": "Hosting", "problem": "Where the app runs. An edge worker runs near the reader and keeps no files. A small VM is one server that does.", "opts": [
      { "id": "host-edge", "label": "Run on an edge worker", "short": "Edge worker", "chosen": true, "src": "chat" },
      { "id": "host-vm", "label": "Run on one small VM", "short": "Small VM", "src": "chat" },
      { "id": "host-none", "label": "Run nowhere, a page on disk", "short": "No server", "strawman": true }
    ] },
    { "id": "db", "name": "Storage", "problem": "Where the notes are kept. It decides whether they reach a second device.", "opts": [
      { "id": "db-browser", "label": "Keep notes in the browser", "short": "Browser storage", "chosen": true, "strawman": true },
      { "id": "db-file", "label": "Keep notes in a SQLite file", "short": "SQLite file", "src": "chat" },
      { "id": "db-pg", "label": "Keep notes in Postgres", "short": "Postgres", "src": "chat" }
    ] }
  ],
  "rel": {
    "host-edge": { "why": "It is the cheapest to run.", "rel": [["db-file", "conf", "An edge worker cannot keep a local file."]] },
    "host-vm": { "why": "It can hold a file and a database." },
    "host-none": { "why": "The strawman: no server at all.", "rel": [["db-pg", "conf", "A page on disk has no server that can reach Postgres."]] },
    "db-browser": { "why": "It needs no server." },
    "db-file": { "why": "It is one file to back up." },
    "db-pg": { "why": "It serves many devices at once." }
  },
  "presets": [
    { "title": "As chosen", "text": "The current position.", "steps": [{ "label": "Look at hosting", "open": "host" }] },
    { "title": "One server", "text": "Everything on one machine.", "steps": [{ "label": "Move to the VM", "set": { "host": "host-vm", "db": "db-file" } }] }
  ]
}
EOF
