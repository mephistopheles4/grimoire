// The install band: a click on a command, or Enter or Space on it, copies it, prompt left out, and the band says
// "Copied" for a moment, aloud too through its live region. Where the clipboard is refused or missing, a click has
// still selected the command (band.css), ready to copy by hand. The script makes each command a button for the
// keyboard itself, so a page that runs no script has no button that does nothing. Wisp (src/scripts/wisp.js) is the home page's other script; this one
// moves nothing, and neither sends anything anywhere.
for (const out of document.querySelectorAll('.band .out')) {
  const status = out.querySelector('.copied');
  if (!status || !navigator.clipboard) continue;
  let clear;
  const copy = async cmd => {
    try { await navigator.clipboard.writeText(cmd.textContent); } catch { return; }
    status.textContent = 'Copied';
    clearTimeout(clear);
    clear = setTimeout(() => { status.textContent = ''; }, 1600);
  };
  for (const cmd of out.querySelectorAll('.c')) {
    cmd.tabIndex = 0;
    cmd.setAttribute('role', 'button');
    cmd.setAttribute('aria-label', `Copy command: ${cmd.textContent}`);
  }
  out.addEventListener('click', e => {
    const cmd = e.target.closest('.c');
    if (cmd) copy(cmd);
  });
  out.addEventListener('keydown', e => {
    const cmd = e.target.closest('.c');
    if (!cmd || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    copy(cmd);
  });
}
