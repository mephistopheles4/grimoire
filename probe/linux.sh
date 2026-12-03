#!/usr/bin/env bash
# Throwaway probe (GRIM-102): stream volumes through pactl, on whichever sound server runs now.
set -u
pactl info | grep -E '^(Server Name|Server Version|Default Sink)'
pactl load-module module-null-sink sink_name=probe >/dev/null
pactl set-default-sink probe
ffmpeg -y -loglevel error -f lavfi -i 'sine=f=500:d=60:r=48000' -ac 2 /tmp/other.wav
ffmpeg -y -loglevel error -f lavfi -i 'sine=f=2000:d=60:r=48000' -ac 2 /tmp/voice.wav
level() { timeout 12 ffmpeg -hide_banner -f pulse -i probe.monitor -t 1.5 -af volumedetect -f null - 2>&1 | grep -oE 'mean_volume: .*'; }
idx() { pactl -f json list sink-inputs | jq -r --arg b "$1" '.[] | select(.properties["application.process.binary"]==$b) | .index' | head -1; }
vol() { pactl -f json list sink-inputs | jq -c --arg b "$1" '.[] | select(.properties["application.process.binary"]==$b) | [.volume[].value]'; }
paplay /tmp/other.wav & A=$!
sleep 1.5
echo "one stream, as pactl tells it:"
pactl -f json list sink-inputs | jq -c '.[0] | {index, sink, corked, mute, bin: .properties["application.process.binary"], id: .properties["module-stream-restore.id"], keys: (.properties | keys)}'
echo "other at full: $(level)"
t0=$(date +%s%N); pactl set-sink-input-volume "$(idx pacat)" 52016; echo "set took $(( ($(date +%s%N) - t0) / 1000000 )) ms"
sleep .3
echo "other at 52016 of 65536 (0.794, cubic): $(level)  volume $(vol pacat)"
SDL_AUDIODRIVER=pulse ffplay -nodisp -loglevel quiet -f lavfi -i 'sine=f=2000:r=48000' </dev/null & V=$!
sleep 2
echo "ffplay's stream volume while the other is lowered: $(vol ffplay)"
kill -9 $A; sleep 1.5
paplay /tmp/other.wav & A=$!
sleep 1.5
echo "the other, killed while lowered and started again: volume $(vol pacat)"
kill -9 $A $V
