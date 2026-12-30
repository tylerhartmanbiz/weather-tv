# runs on the device as root: trust the test certificate, send https to the test machine
C=/data/local/tmp/ca; mkdir -p $C; SRC=/system/etc/security/cacerts; [ -d /apex/com.android.conscrypt/cacerts ] && SRC=/apex/com.android.conscrypt/cacerts
cp $SRC/* $C/; cp /data/local/tmp/*.0 $C/; chown -R root:root $C; chmod 755 $C; chmod 644 $C/*; chcon -R u:object_r:system_file:s0 $C
for p in 1 $(pidof zygote64) $(pidof zygote) $$; do for d in /system/etc/security/cacerts /apex/com.android.conscrypt/cacerts; do nsenter --mount=/proc/$p/ns/mnt -- /system/bin/sh -c "[ -d $d ] && mount -o bind $C $d"; done; done
iptables -t nat -A OUTPUT -d 93.184.215.14 -p tcp --dport 443 -j DNAT --to-destination 10.0.2.2:8443
for s in window_animation_scale transition_animation_scale animator_duration_scale; do settings put global $s 0; done
settings put global hide_error_dialogs 1; settings put secure immersive_mode_confirmations confirmed; svc power stayon true
for i in 1 2 3 4 5 6 7 8 9 10; do ping -c1 -W2 api.tvmaze.com > /dev/null 2>&1 && break; sleep 3; done; ping -c1 -W2 api.tvmaze.com 2>&1 | head -1
dumpsys webviewupdate | grep -i "current webview"
