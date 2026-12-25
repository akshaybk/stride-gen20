#!/bin/bash
set -euo pipefail
bash native/build.sh iphonesimulator
device=$(xcrun simctl list devices available -j | python3 -c 'import sys,json;print(next(d["udid"] for k,v in sorted(json.load(sys.stdin)["devices"].items(),reverse=True) if "iOS" in k for d in v if d["name"].startswith("iPhone")))')
xcrun simctl boot "$device" || true
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" build/sim/Stride.app
id=io.github.akshaybk.stridegen20
xcrun simctl launch "$device" "$id" --smoke-test
dir=$(xcrun simctl get_app_container "$device" "$id" data)
for i in {1..60}; do
 if [[ -f "$dir/Documents/smoke.txt" ]]; then
   cat "$dir/Documents/smoke.txt"
   grep -q '^PASS' "$dir/Documents/smoke.txt"
   exit
 fi
 sleep 1
done
echo "Simulator did not finish the Stride self-test"
exit 1
