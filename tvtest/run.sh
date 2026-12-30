#!/bin/bash
# The app on a virtual Android device, used with the remote's keys; pictures + log go to out/.
cd "$(dirname "$0")"; mkdir -p out; T0=$(date +%s%3N)
say() { echo "$(( ($(date +%s%3N) - T0) / 1000 ))s $*" | tee -a out/steps.txt; echo "$(date +%s.%2N) === $*" >> log; }
opt() { echo "$1" > opt.json; }
key() { adb shell input keyevent "$@"; }
OK=23 UP=19 DOWN=20 LEFT=21 RIGHT=22 BACK=4 MENU=82 HOME=3
sound() { P=$(adb shell pidof app.weathertv | tr -d "\r"); adb shell dumpsys audio | grep "state:started" | grep -c "/${P:-none} "; }
# all the time: does the app make a sound?
listen() { while [ -f opt.json ]; do echo "$(date +%s.%2N)    SOUND $(sound)"; sleep .3; done | awk '$3!=last{print >> "log"; fflush(); last=$3}'; }
N=10; shot() { N=$((N+1)); adb exec-out screencap -p > out/$N-$1.png; say "  picture $N-$1 | sound playing: $(sound)"; }
film() { adb shell "screenrecord --time-limit $2 --size 640x360 /data/local/tmp/$1.mp4" & FILM=$1; sleep 1.2; }
filmed() { wait $!; adb pull /data/local/tmp/$FILM.mp4 out/ > /dev/null; }
opt '{}'; : > log
sudo "$(which node)" dns.js & node srv.js & sleep 1
adb root; sleep 3; adb wait-for-device; adb push *.0 device.sh /data/local/tmp/ > /dev/null; adb shell sh /data/local/tmp/device.sh | tee out/device.txt
grep -q "^PING" out/device.txt || { say "NO NETWORK ON THE DEVICE"; exit 1; }
adb install -r -g tvapp/app/build/weather-tv.apk; adb logcat -c; adb logcat > out/logcat.txt &
say "start"; adb shell am start -n app.weathertv/.MainActivity; sleep 12; shot home
listen &
source ./steps.sh
adb shell dumpsys audio | grep -A25 'players:' > out/audio.txt
sort -s -k1,1n log > out/server.txt; grep -v "avc:\|audit" out/logcat.txt | grep -i "chromium\|weathertv\|videotv\|weather-tv\|AndroidRuntime\|FATAL" > out/app.txt; rm out/logcat.txt; rm -f opt.json
