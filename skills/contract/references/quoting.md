# Quoting a path on a command line

Every path in a command goes in single quotes. Refuse a path that holds a
control character: no quoting holds a line break. Write a quote mark inside
the quotes as your shell needs it, so a path through a home folder named
O'Brien works:

- in a POSIX shell, write the ASCII single quote, U+0027, as `'\''`; the
  curly quotes need nothing;
- in PowerShell, write each of the five quote characters it honours twice:
  the ASCII single quote, U+0027, and the curly quotes U+2018, U+2019,
  U+201A and U+201B.
