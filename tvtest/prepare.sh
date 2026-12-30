#!/bin/bash
# certificates, pictures and films for the made-up internet, and the app exactly as on the TV
set -e
cd "$(dirname "$0")"
openssl req -x509 -newkey rsa:2048 -nodes -days 900 -keyout ca.key -out ca.pem -subj "/CN=Test CA" 2>/dev/null
N=tylerhartmanbiz.github.io,api.tvmaze.com,static.tvmaze.com,m.media-amazon.com,site.example.com,player.example.org,cdn.example.net,cdn.jsdelivr.net,v3.sg.media-imdb.com,caching.graphql.imdb.com
printf "subjectAltName=DNS:${N//,/,DNS:}\nextendedKeyUsage=serverAuth\n" > ext
openssl req -newkey rsa:2048 -nodes -keyout srv.key -out srv.csr -subj "/CN=test" 2>/dev/null
openssl x509 -req -in srv.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 300 -extfile ext -out srv.pem 2>/dev/null
cp ca.pem "$(openssl x509 -subject_hash_old -in ca.pem -noout).0"
F="ffmpeg -loglevel error -y"
$F -f lavfi -i "gradients=s=1280x720:c0=0x305070:c1=0x705030" -frames:v 1 bg.jpg; $F -f lavfi -i "gradients=s=600x900:c0=0x703060:c1=0x306070" -frames:v 1 poster.jpg; $F -f lavfi -i "gradients=s=400x225:c0=0x307040:c1=0x204080" -frames:v 1 ep.jpg
$F -f lavfi -i "testsrc2=size=640x360:rate=24" -f lavfi -i "sine=440" -t 20 -pix_fmt yuv420p -c:v libx264 -g 24 -b:v 300k -c:a aac -b:a 48k part.mp4
$F -stream_loop 119 -i part.mp4 -c copy -movflags faststart movie.mp4
$F -f lavfi -i "smptebars=size=640x360:rate=24" -f lavfi -i "sine=880" -t 12 -pix_fmt yuv420p -c:v libx264 -c:a aac -movflags faststart ad.mp4
keytool -genkeypair -keystore k.p12 -storetype PKCS12 -storepass test1234 -alias a -keyalg RSA -validity 9999 -dname CN=test 2>/dev/null
rm -rf tvapp && mkdir tvapp && git -C .. archive 6436764 app | tar x -C tvapp        # built Nov 27 2026
ANDROID_SDK=$ANDROID_HOME KEYSTORE=$PWD/k.p12 KEYSTORE_PASS=test1234 bash tvapp/app/build.sh > /dev/null
ls -la movie.mp4 ad.mp4 tvapp/app/build/weather-tv.apk
