#!/usr/bin/env bash
# Throwaway probe (GRIM-102): how streams that do not use the PulseAudio library look to pactl on PipeWire.
set -u
pactl load-module module-null-sink sink_name=probe >/dev/null
pactl load-module module-null-sink sink_name=other >/dev/null
pactl set-default-sink probe
ffmpeg -y -loglevel error -f lavfi -i 'sine=f=500:d=60:r=48000' -ac 2 /tmp/other.wav
pw-play /tmp/other.wav & A=$!
pw-loopback -C other.monitor -P probe --capture-props='stream.capture.sink=true node.target=other' & B=$!
pactl load-module module-loopback source=other.monitor sink=probe >/dev/null
aplay -q -D pipewire /tmp/other.wav & C=$!
parec -d probe.monitor >/dev/null & D=$!
sleep 3
echo "== sink inputs"
pactl -f json list sink-inputs | jq -c '.[] | {index, client, sink, owner_module, driver, name: .properties["application.name"], bin: .properties["application.process.binary"], id: .properties["module-stream-restore.id"], node: .properties["node.name"], group: .properties["node.link-group"], vol: [.volume[].value]}'
echo "== clients"
pactl -f json list clients | jq -c '.[] | {index, name: .properties["application.name"], bin: .properties["application.process.binary"]}'
echo "== source outputs"
pactl -f json list source-outputs | jq -c '.[] | {index, client, source, bin: .properties["application.process.binary"], node: .properties["node.name"]}'
echo "== sources"
pactl -f json list sources | jq -c '.[] | {index, name}'
I=$(pactl -f json list sink-inputs | jq -r '.[] | select(.properties["node.name"]=="pw-play") | .index' | head -1)
echo "== pw-play is $I"
pactl set-sink-input-volume "$I" 52016; sleep .3
pactl -f json list sink-inputs | jq -c --argjson i "$I" '.[] | select(.index==$i) | [.volume[].value]'
kill -9 $A $B $C $D
