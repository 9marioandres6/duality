# Duality on Firebase Spark

Play solo with bots or invite friends on separate devices. Google sign-in
uses the Firebase Hosting web configuration. Online play uses the default
Firestore database. No Cloud Functions, service account key or billing upgrade
is required by the Spark version.

## Automated releases

From an authorized Google Cloud Shell in the release checkout, run
`bash connect-github.sh` once. This requires a project administrator who
can enable IAM APIs, manage workload identity pools and custom roles, and
grant access on the project and the existing duality-deployer account.
It does not change the Spark billing plan or generate private keys.

The dedicated duality-releases pool accepts GitHub push identities for this
repository, owner, release branch and hosting.yml only. Keep that pool
dedicated. Treat write access to duality-release as production access and
restrict it to trusted maintainers. The deployer gets Firebase Hosting Admin
and a custom rules publisher role. Rules can change who can read and write
the database. Keep the Firestore rules in this repository authoritative.

A push to duality-release runs game tests and the Firestore emulator checks
without deployment credentials. On success, a separate job authenticates
with a short-lived Google identity, publishes Hosting and Firestore rules,
then compares the five public files with the release commit. Follow the
[release runs](https://github.com/9marioandres6/duality/actions/workflows/hosting.yml).
A head commit containing `[checks only]` skips publication. To pause all
releases, disable the workflow in GitHub. To revoke access, disable the
duality-releases provider or remove the workloadIdentityUser binding for
that pool from the service account.

## Manual fallback from Cloud Shell

Use Node 22 or 24 and Java 21. The check pins firebase-tools 14.27.0 for the Firestore emulator. Deployment uses a separate CLI version and does not launch Java.
From a checkout of the duality-release branch run:

```sh
bash check-spark.sh
```

This runs offline tests, installs test dependencies in a temporary directory
and checks rules against a local demo project. The production deployment
**replaces** the current Firestore rules. Review the existing rules in the
Firebase console first. If other apps share the database, merge their grants
with firestore.rules, avoiding any broad match that allows unrestricted
access to the Spark collections. Publish after the checks pass:

```sh
npx --yes firebase-tools@16.0.1 deploy --only firestore:rules,hosting --project dualidad-1cd03
```

Manual deployment of rules
requires an authorized project account. Test online play with two Google
accounts and a bot in the same room.

## How rooms work

Your first handle comes from the part of your Google email before the @ sign.
A suffix breaks ties. Change it in My profile. Create Room opens the seat
count (3–7), color and score settings. Share the six-digit code from the lobby.
Guests enter the code and choose a remaining color. The first member is host.
If the host leaves the lobby, the next member becomes host. Only the host
can start. Unfilled seats become random players. The turn wheel keeps you
at the bottom with your scoring neighbors on either side.

If neither adjacent placement nor capture is possible, play on any empty
square. With no empty squares, players without a capture pass. The game ends
when the board has no empty squares and nobody can capture.

Each account has one current room. Leave game hands your seat to a bot.
Return from the home card to take control again. Closing the browser or
signing out without choosing Leave game can stall the game on your turn.
Bots run from connected browsers, including the home card, with a one-second
delay per turn. Background tabs, connectivity and transaction time can add
latency. Play pauses when nobody has the game or card open.

Leave and Play again both add your completed round's score to your profile.
The first rematch archives the previous log and starts a new round under
the same code. Everyone else keeps their results and a bot covers their
color until they join. Members who left the results can enter the code again.

Signed-in users with the code can read the lobby, including handles and Firebase
user IDs. Six digits are guessable. Only room members can read started games
and archives. Listing is denied. Rooms and archived rounds persist for reentry.
Older logs use their original rules to reconstruct previously played moves.

Each turn uses a Firestore transaction to append an action. Every device
replays the same moves and seeded bot turns. Keep replay semantics stable.
Rules protect settings, player identity and past actions. Clients ignore
illegal or out-of-turn moves during replay. Rules cannot independently verify
the board, end of play or final score. A modified client can submit spurious
actions up to the 1,024-entry limit, restart a game early or falsify its own
points. Bots are predictable and hidden scores are derivable. Use with trusted
friends.

Watch Firestore reads, writes and storage in the Firebase console. Listener
updates and rules lookups also consume quota. Exhausting Spark quotas can
interrupt online play. There has been no large-scale load test.

## Development

Run `node --test game.test.mjs spark.test.mjs` without dependencies.
The earlier backend is preserved in functions/, firebase.blaze.json and
firestore.blaze.rules. Its matching callable client is in commit 178c0de.
It uses separate collections and is not a drop-in upgrade for live Spark games.
