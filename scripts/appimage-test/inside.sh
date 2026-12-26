#!/bin/bash
# In a clean system: opens the AppImage, signs in, plays a known tone through a
# sound card that is a recorder, and checks that the tone is what comes out.
# inside.sh <version>; pictures and logs go to /out.
fail=0; ok() { if [ "$2" = 0 ]; then echo "  ok    $1"; else echo "  FAIL  $1"; fail=1; fi; }
cp /app.AppImage /tmp/r.AppImage
# Some hosts' kernels hand AppImages to a helper that is not in here: without the
# mark they look for it starts by itself, as it does everywhere else.
printf '\0\0\0' | dd of=/tmp/r.AppImage bs=1 seek=8 conv=notrunc status=none; chmod +x /tmp/r.AppImage
export DISPLAY=:5 XDG_RUNTIME_DIR=/tmp/rt HOME=/tmp/home; mkdir -m700 -p /tmp/rt $HOME
Xvfb :5 -screen 0 1600x950x24 >/dev/null 2>&1 &
pulseaudio --daemonize=yes --exit-idle-time=-1 --log-target=file:/out/pulse.log -n \
  -L "module-null-sink sink_name=card" -L "module-native-protocol-unix" --system=false 2>/dev/null; sleep 2
pactl info >/dev/null 2>&1; ok "test sound card" $?
dbus-run-session -- /tmp/r.AppImage > /out/log 2>&1 &
W=; for _ in $(seq 40); do sleep 1; W=$(xdotool search --onlyvisible --name Resonus 2>/dev/null | tail -1); [ -n "$W" ] && break; done
[ -n "$W" ]; ok "opens" $?; sleep 10
grep -qE "fuse.*/tmp/.mount|/tmp/.mount.*fuse" /proc/mounts; ok "runs from its own mount, not unpacked" $?
shot() { import -window root "/out/$1.png"; }; click() { xdotool mousemove "$1" "$2"; sleep .2; xdotool click --repeat "${3:-1}" --delay 90 1; sleep 1; }
click 220 294; click 220 195; click 240 225; xdotool type --delay 40 "$SERVER"; sleep 2
for v in tester test; do xdotool key Tab; sleep .5; xdotool type --delay 60 "$v"; sleep .5; done; xdotool key Return; sleep 8
xdotool windowsize "$W" 1600 950; xdotool windowmove "$W" 0 0; sleep 5; shot home
click 800 34; xdotool type --delay 60 "Zulutone"; sleep 4; shot search
click 600 205 2; sleep 4
pactl list sink-inputs 2>/dev/null | grep -qi resonus; ok "sends sound to the system" $?
timeout 5 parec -d card.monitor --format=s16le --rate=44100 --channels=1 > /tmp/a.raw; shot playing
python3 - <<'P'; ok "plays the right tone, at the right loudness" $?
import array,sys
a=array.array('h',open('/tmp/a.raw','rb').read()); a=a[len(a)//4:]
if not a: print('  nothing recorded'); sys.exit(1)
rms=(sum(x*x for x in a)/len(a))**.5; hz=sum(1 for x,y in zip(a,a[1:]) if x<0<=y)/(len(a)/44100)
print(f'        heard {hz:.0f} Hz at level {rms:.0f} (440 at about 362 is right)'); sys.exit(0 if 250<rms<520 and abs(hz-440)<5 else 1)
P
xdotool key space; sleep 2; timeout 2 parec -d card.monitor --format=s16le --rate=44100 --channels=1 > /tmp/b.raw
python3 -c "import array;a=array.array('h',open('/tmp/b.raw','rb').read());raise SystemExit(0 if a and max(map(abs,a[len(a)//2:]))<50 else 1)"; ok "pauses" $?
xdotool mousemove 1522 34 click 1; sleep 3; shot settings
grep -aq "$1" /proc/$(pgrep -f 'usr/bin/resonus-desktop|resonus-desktop$' | tail -1)/exe 2>/dev/null; ok "is version $1" $?
L=$(cat /proc/[0-9]*/maps 2>/dev/null | grep -oE '/[^ ]*(libwebkit2gtk-4|libmpv)[^ ]*' | sort -u); echo "$L" | grep -q mount && ! echo "$L" | grep -qv mount; ok "uses its own web engine and mpv" $?
I=$HOME/.local/share/icons/hicolor/128x128/apps/resonus-desktop.png; cp "$I" /out/icon.png 2>/dev/null
[ -f "$HOME/.local/share/applications/resonus-desktop.desktop" ] && C=$(convert "$I" -format '%[fx:int(255*p{75,45}.r)] %[fx:int(255*p{75,45}.g)] %[fx:int(255*p{75,45}.b)]' info: 2>/dev/null) &&
  read -r r g b <<<"$C" && [ "$g" -gt 170 ] && [ "$r" -lt 90 ] && [ "$b" -gt 140 ] && [ "$b" -lt 200 ]; ok "is in the menu with Resonus's own icon" $?
pgrep -f resonus-desktop >/dev/null; ok "still running at the end" $?
! grep -aE "panicked|unhandled rejection|window error" /out/log; ok "no errors logged" $?
chmod -R a+rwX /out; exit $fail
