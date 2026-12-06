// The install band: a click on a command copies it, prompt left out, and the band says so for a moment.
// Where the clipboard is refused or missing, the click has still selected the command (band.css), ready to copy
// by hand. This is the site's only script; it moves nothing and sends nothing anywhere.
for (const out of document.querySelectorAll('.band .out')) {
  const status = out.querySelector('.copied');
  let clear;
  out.addEventListener('click', async e => {
    const cmd = e.target.closest('.c');
    if (!cmd || !status || !navigator.clipboard) return;
    try { await navigator.clipboard.writeText(cmd.textContent); } catch { return; }
    status.textContent = 'Copied';
    clearTimeout(clear);
    clear = setTimeout(() => { status.textContent = ''; }, 1600);
  });
}
