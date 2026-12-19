#!/usr/bin/env bash
set -eu
node --test game.test.mjs spark.test.mjs
temp=$(mktemp -d)
cp rules-check.mjs "$temp/"
mkdir "$temp/public"
cp public/{spark,game}.js "$temp/public/"
npm install --prefix "$temp" --no-audit --no-fund firebase@11.10.0 @firebase/rules-unit-testing@4.0.1
npx --yes firebase-tools@16.0.1 emulators:exec --project demo-spark --only firestore "node '$temp/rules-check.mjs'"
