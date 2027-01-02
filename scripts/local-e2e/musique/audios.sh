#!/usr/bin/env bash
# Sons et film d'essai, tous synthétiques (aucune œuvre, aucun droit de tiers).
# usage : audios.sh <dossier de sortie>   — ffmpeg requis (variable FFMPEG si hors du PATH)
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../../.." && pwd)"
mkdir -p "$1"; cd "$1"
F="${FFMPEG:-ffmpeg} -hide_banner -loglevel error -y"
$F -f lavfi -i "aevalsrc='0.3*sin(2*PI*220*t)+0.2*sin(2*PI*330*t)*(1+sin(2*PI*0.3*t))/2|0.3*sin(2*PI*277*t)+0.2*sin(2*PI*440*t)':s=44100:d=240" long.wav
$F -i long.wav -b:a 192k long.mp3
$F -i long.wav -t 42 -c:a aac -b:a 160k court.m4a
$F -i long.wav -t 30 -c:a flac court.flac
$F -i long.wav -t 30 -c:a libvorbis court.ogg
$F -i long.wav -t 30 -c:a libopus court.opus
$F -i long.wav -ss 60 -t 12 -b:a 192k "Berceuse du soir.mp3"
$F -i long.wav -ss 90 -t 25 -ac 1 -ar 22050 mono22.wav
# La forme que produit l'atelier : 44,1 kHz, stéréo, 128 kbit/s, sans étiquette.
CANON="-ar 44100 -ac 2 -b:a 128k -map_metadata -1 -id3v2_version 0 -write_xing 0"
$F -i long.wav -t 20 $CANON court-128.mp3
$F -i long.wav -t 179.9 $CANON trois-minutes.mp3
# Ceux qui doivent être refusés.
$F -f lavfi -i anullsrc=r=44100:cl=stereo -t 10 muet.wav
$F -i long.wav -t 2 bref.wav
echo "ceci n'est pas une chanson" > texte.mp3
: > vide.mp3
head -c 52500000 /dev/zero > lourd.wav
cp "$REPO/public/assets/contributions/v1/demo/photo-demo-jardin-portrait.webp" photo.mp3
# Le film des essais vidéo : flux HLS, et fichier entier pour un navigateur sans ce lecteur.
FILM="-f lavfi -i testsrc=s=640x360:r=25:d=6 -f lavfi -i sine=f=330:d=6"
$F $FILM -c:v libvpx-vp9 -b:v 300k -c:a libopus -shortest video.webm
$F $FILM -c:v libx264 -g 50 -pix_fmt yuv420p -c:a aac -ac 2 -shortest -f hls -hls_time 2 -hls_list_size 0 -hls_playlist_type vod film.m3u8
