mkdir -p shots; P=com.yashgumaste.fitnesstracker; S=$1
WHAT="Meal calories pop up, your walk’s route draws itself, and coffees in meals count too. Plus bug fixes."
adb shell wm size 1080x2400; adb shell wm density 420; adb shell cmd uimode night no
adb shell settings put global hide_error_dialogs 1; adb shell settings put secure immersive_mode_confirmations confirmed
adb shell settings put secure lock_screen_show_notifications 1; adb shell settings put secure lock_screen_allow_private_notifications 1
adb install -r -g android/app/build/outputs/apk/debug/*.apk
adb shell "run-as $P sh -c 'mkdir -p files/store && cat > files/store/data_users_me_lm-prefs-v1.json'" < .shot/prefs.json
adb shell "run-as $P sh -c 'cat > files/store/data_lm-prefs-v1.json'" < .shot/prefs.json
sleep 25
adb logcat -c; adb logcat -b main,system,crash,events > shots/log.txt &

cap() { adb exec-out screencap -p > shots/$1.png; }
show() { adb shell am start -W -n $P/.ShotActivity --es v "$1" --es what "'$2'" > /dev/null; sleep 2; adb shell input keyevent 3; sleep 2; }
shade() { adb shell cmd statusbar expand-notifications; sleep 6; }
tap() { adb shell uiautomator dump /sdcard/u.xml > /dev/null; adb pull /sdcard/u.xml shots/u.xml > /dev/null
  XY=$(python3 - "$1" <<'PY'
import re,sys
s=open('shots/u.xml',encoding='utf8').read()
for m in re.finditer(r'<node [^>]*>',s):
    t=re.search(r' text="([^"]*)"',m[0]); b=re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',m[0])
    if t and t[1].lower()==sys.argv[1].lower(): x1,y1,x2,y2=map(int,b.groups()); print((x1+x2)//2,(y1+y2)//2); break
PY
); echo "TAP $1 at $XY" | tee -a shots/facts.txt; [ -n "$XY" ] && adb shell input tap $XY; }
fact() { echo "$1: $(eval "$2")" | tee -a shots/facts.txt; }
active() { adb shell dumpsys notification --noredact | grep -c "NotificationRecord(.*pkg=$P.*id=7700"; }
told() { adb shell "run-as $P cat shared_prefs/lm_update.xml" | grep -o 'toldAt" value="[0-9]*'; }
show 1.168 "$WHAT"; shade; cap $S-light; fact "shown" active; fact "told" told
adb shell cmd uimode night yes; sleep 4; shade; cap $S-dark; adb shell cmd uimode night no; sleep 3
adb shell locksettings set-pin 1111; adb shell input keyevent 3; sleep 2; adb shell input keyevent 223; sleep 4; adb shell input keyevent 224; sleep 5; cap $S-lock
adb shell input keyevent 82; sleep 2; adb shell input text 1111; adb shell input keyevent 66; sleep 3; adb shell locksettings clear --old 1111; cap $S-unlocked
shade; sleep 3; tap "Not now"; sleep 2; fact "after Not now" active; fact "told later" told; adb shell input keyevent 3
show 1.169 "Bug fixes and performance improvements."; shade; cap $S-fixes
adb shell am kill $P; tap "Update"; sleep 20; cap $S-update; fact "after Update" active
fact "opened" "adb shell dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'"
sleep 15; cap $S-update2
adb shell "run-as $P rm shared_prefs/lm_update.xml"; adb shell am force-stop $P; sleep 25; adb shell am start -W -n $P/.ShotActivity --ez real true >/dev/null; sleep 12; adb shell input keyevent 3; shade; cap $S-real; fact "real check" active
grep -E "notification_(enqueue|cancel|cancel_all|canceled).*yashgumaste|SHOT|FATAL|UpdateGo|market://|ActivityTaskManager: START.*(yashgumaste|vending)" shots/log.txt | tail -120 > shots/log-short.txt
exit 0
