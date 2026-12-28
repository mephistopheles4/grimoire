// The page that the worker answers with (./worker.js): it looks for the Brigade service every 2 seconds, and loads the real page once it is there.
// It asks for the manifest, a small file that needs no sign-in.
const look = async () => {
  try {
    if ((await fetch('/manifest.webmanifest', { cache: 'no-store' })).ok) return location.reload();
  } catch {
    // Not yet.
  }
  setTimeout(look, 2000);
};
setTimeout(look, 2000);
