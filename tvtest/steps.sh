say "1 open a title"; key $OK; sleep 1.5; film open 10; key $OK; filmed; shot title_after_10s
say "2 move around the title page"; key $RIGHT; sleep .7; shot right; key $DOWN; sleep .7; shot down; key $DOWN; sleep .7; key $RIGHT; sleep .7; shot episodes; key $UP; key $UP; key $LEFT; sleep 4; shot back_on_play
say "3 Play (ready)"; film play 8; key $OK; filmed; shot playing
say "4 remote: right, OK on the video, forward"; key $RIGHT; sleep 1; shot remote; key 90; sleep 2; shot forward
say "5 next episode: Menu twice"; film next 10; key $MENU; sleep .4; key $MENU; filmed; shot next
say "6 Back twice"; key $BACK; sleep .4; key $BACK; sleep 3; shot back; key $BACK; sleep 2; shot home_again
for K in ad inf unmute fight; do
  opt "{\"kind\":\"$K\"}"; say "7 site kind: $K"; key $OK; sleep 7; shot ${K}_waiting; film $K 5; key $OK; filmed; shot ${K}_playing
  key $BACK; sleep .4; key $BACK; sleep 2.5; key $BACK; sleep 1.5
done
opt '{}'; say "8 Play pressed at once"; film quick 10; key $OK; sleep .5; key $OK; filmed; shot quick; key $BACK; sleep .4; key $BACK; sleep 2.5; key $BACK; sleep 1.5; shot home_end
opt '{"version":"Fri, 01 Jan 2027 10:00:00 GMT"}'; say "9 leave with Home, new version meanwhile, come back"; key $UP; key $UP; key $UP; sleep 1; shot stamp_before; key $HOME; sleep 8; adb shell am start -n app.weathertv/.MainActivity; sleep 8; shot updated; key $DOWN; key $DOWN; key $DOWN; sleep .5; key $RIGHT; sleep .5; shot updated_moves
say "10 the new version works: title, Play, Back"; film again 9; key $OK; filmed; shot again_ready; film replay 4; key $OK; filmed; shot again_playing; key $RIGHT; sleep .5; key $BACK; sleep .4; key $BACK; sleep 2.5; shot again_back; key $BACK; sleep 1.5; shot again_home
