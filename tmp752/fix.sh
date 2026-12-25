# The candidate fix: no top-level await in hang-watch.mts, so its thread is not an async module.
set -e
f=scripts/lib/hang-watch.mts
sed -i "s/^async function watchFile/function watchFile/; s/= await import('node:test')/= process.getBuiltinModule('node:test')/; s/) await watchFile(script)/) watchFile(script)/" $f
! grep -nE '\bawait\b.*(import|watchFile)' $f; git diff --stat -- $f
