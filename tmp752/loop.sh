# loop.sh <seconds> <parallel> <command...>: runs it over and over, counts the ends and keeps the first crash.
s=$1; p=$2; shift 2; out=$(mktemp -d); end=$((SECONDS+s))
for w in $(seq $p); do (n=0; bad=0; while [ $SECONDS -lt $end ]; do n=$((n+1)); D=$((RANDOM%90)) "$@" >$out/log.$w 2>&1 || { bad=$((bad+1)); cp $out/log.$w $out/bad.$w.$bad; }; done; echo "$n $bad" >$out/sum.$w) & done; wait
cat $out/sum.* | awk '{n+=$1;b+=$2} END{print "RESULT runs="n" failed="b}'
echo "with the V8 message: $(grep -l 'location_' $out/bad.* 2>/dev/null | wc -l)"
echo "stacks:"; grep -hoE '^ *[0-9]+: 0x[0-9a-f]+' $out/bad.* 2>/dev/null | sort | uniq -c | sort -rn | head -12
f=$(ls $out/bad.* 2>/dev/null | head -1); [ -z "$f" ] || { echo "first:"; tail -40 $f; }
exit 0
