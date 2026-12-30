#!/usr/bin/env bash
set -eu
node --test game.test.mjs spark.test.mjs analytics.test.mjs solo.test.mjs bots.test.mjs
temp=$(mktemp -d)
cp rules-check.mjs "$temp/"
mkdir "$temp/public"
cp public/{spark,game,bots,community}.js "$temp/public/"
npm install --prefix "$temp" --no-audit --no-fund firebase@11.10.0 @firebase/rules-unit-testing@4.0.1
# CLI 16 requires Java 25 for emulators. Keep the Java 21-compatible CLI for this check.
npx --yes firebase-tools@14.27.0 emulators:exec --project demo-spark --only firestore "node '$temp/rules-check.mjs'"
