mkdir -p shots; P=com.yashgumaste.fitnesstracker
adb root; sleep 4; adb wait-for-device; adb shell settings put global hide_error_dialogs 1; sleep 30
one() { adb logcat -c; adb logcat > shots/$1.log & L=$!
  adb install -r $1.apk; adb shell appwidget grantbind --package $P --user 0
  for p in POST_NOTIFICATIONS ACTIVITY_RECOGNITION RECORD_AUDIO health.READ_STEPS health.WRITE_STEPS health.WRITE_WEIGHT health.READ_FLOORS_CLIMBED; do adb shell pm grant $P android.permission.$p; done
  timeout 600 node .shot/probe.cjs $1; kill $L; }
one plain
adb shell pm revoke $P android.permission.ACCESS_FINE_LOCATION; adb shell pm revoke $P android.permission.ACCESS_COARSE_LOCATION
one r8    # installed over the other, like an update
true
