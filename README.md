# Duality

Local play supports one device with humans and random opponents. Google sign-in
uses the Firebase Hosting web configuration. Local games do not affect online points.

## Online rooms

Choose Online rooms, reserve a unique handle, then join with a code or create a
room. Each non-Off color takes one seat. The creator takes the first Human seat,
then invitees take the remaining Human seats in order. The last join starts play.
The random seating order determines neighbors. Bots count as players and take
consecutive turns on the server. Scores hidden during play are still derivable
from the board.

A signed-in account has at most one online room. Reopen Online rooms to resume.
Disconnecting keeps a seat, so a disconnected player can stall a game. Leaving
before start frees a seat. Leaving after start removes single pieces, leaves
stacks locked and closes the seating circle. Below three seats the match ends
without points. An empty room is deleted when its last human leaves. Completed
online games add each remaining human's signed final score once, including
games against bots. This is casual history, not a competitive rating.

Each device listens to its own profile and one room document. The callable
function validates each command in a Firestore transaction, including membership,
turn and revision checks. There is no global game queue. Before a large public
launch, load test, monitor billing, and add abuse protection and room expiry.

## Deployment

The existing GitHub workflow publishes Hosting only. Online play additionally
needs a default Firestore database, the Blaze plan for Cloud Functions, and
deployment permissions for Firestore rules and Functions. Use an authorized
project account. The Hosting service account alone is insufficient.

Review existing Firestore rules first. Deploying rules replaces the project's
current rules. If the database serves other apps, merge their rules into
firestore.rules and check for broad grants covering Duality collections.
All client writes to dualityRooms, dualityProfiles and dualityHandles must be denied.

From the repository root in Cloud Shell with Node 22 or 24:

```sh
npm ci --prefix functions &&
node --test game.test.mjs &&
npx --yes firebase-tools@16.0.1 deploy --only functions:duality,firestore:rules,hosting --project dualidad-1cd03
```

The predeploy hook copies the shared game engine into the function bundle.
For local-only hosting updates use --only hosting. Online rooms require the
backend. No service-account key is needed.

## Tests

Run `node --test game.test.mjs`. For transaction tests after installing function
dependencies, start a local Firestore emulator and run from the repository root:

```sh
cp public/game.js functions/game.js
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-duality node --test functions/rooms.test.js
```

These tests use the Admin SDK and do not validate client security rules.
