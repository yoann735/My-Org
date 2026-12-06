#!/bin/sh
# Rejoue tout le banc « Export par matière » (docs/compte-rendu-export-matiere.md).
# Prérequis (.claude/launch.json) : « fa-local » (:5310, sans cloud) ; pour t-mealweek : « mealweek-avant-export » (:5339, build de
# 7e9e95f via git archive dans le scratchpad — à recréer) et « mealweek-apres-export » (:5340, dist). Chrome HEADLESS et MUET, ports 9345-9347.
cd "$(dirname "$0")"
mkdir -p resultats
node seed.mjs ordi > resultats/seed-ordi.log 2>&1 && node t-export.mjs ordi > resultats/ordi.log 2>&1 & A=$!
(node seed.mjs tablette sansgros > resultats/seed-tablette.log 2>&1 && node t-export.mjs tablette > resultats/tablette.log 2>&1) & B=$!
(node seed.mjs tel sansgros > resultats/seed-tel.log 2>&1 && node t-tel.mjs > resultats/tel.log 2>&1) & C=$!
wait $A; wait $B; wait $C
for f in ordi tablette tel; do tail -1 resultats/$f.log; done
[ "$SANS_MEALWEEK" = 1 ] || for t in ordi tablette tel; do node t-mealweek.mjs $t; done
