#!/bin/sh
# Rejoue tout le banc « Apprentissage : passer une Nouvelle dans les J » (docs/compte-rendu-apprentissage-passer-dans-les-j.md).
# Prérequis (.claude/launch.json) : RELANCER « faux-supabase » (:54399, vide) avant chaque série, « medrevise-faux-cloud » (:5300),
# « fa-local » (:5310) ; pour t-mealweek : « mealweek-avant-passer-j » (:5339, build de 9558035 via git archive, scratchpad — à recréer)
# et « mealweek-apres-passer-j » (:5340, dist). Chrome HEADLESS et MUET (--mute-audio), ports 9345-9347.
cd "$(dirname "$0")"
mkdir -p resultats
node t-passer.mjs ordi > resultats/ordi.log 2>&1 & A=$!
node t-passer.mjs tablette > resultats/tablette.log 2>&1 & B=$!
node t-passer.mjs tel > resultats/tel.log 2>&1 & C=$!
wait $A; wait $B; wait $C
for f in ordi tablette tel; do tail -1 resultats/$f.log; done
[ "$SANS_MEALWEEK" = 1 ] || for t in ordi tablette tel; do node t-mealweek.mjs $t; done
