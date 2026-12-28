// The page that the worker answers with (./worker.js): it looks for the Brigade service every 2 seconds, and loads the real page once it is there.
const look = async () => {
  try {
    if ((await fetch('/manifest.webmanifest', { cache: 'no-store' })).ok) return location.reload();
  } catch {
    // Not yet.
  }
  setTimeout(look, 2000);
};
setTimeout(look, 2000);
