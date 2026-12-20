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

Choose a handle on first sign-in. New game opens the seat count (3–7),
color and score settings. Share the six-digit code from the lobby.
Guests enter the code and choose a remaining color. The first member is host.
If the host leaves the lobby, the next member becomes host. Only the host
can start. Unfilled seats become random players. The turn wheel keeps you
at the bottom with your scoring neighbors on either side.

Signed-in users with the code can read the lobby, including handles and Firebase
user IDs. Six digits are guessable. Use this for casual games. Only members
can read a started match. Room listing is denied. Existing ten-character
matches keep the previous rules and seating. Old waiting rooms can be left
to create a new six-digit room.

Each account has at most one online room. Sign back in to resume.
Disconnecting keeps a seat, so a disconnected player can stall a game.
Leaving before start frees a seat. Leaving after start removes single pieces,
leaves stacks locked and closes the seating circle. Below three seats the match
closes without points. The last human to leave deletes the room. Closing a
completed game's results adds the signed final score to the player's profile.

Clients listen to their profile and their room. Each human turn uses a Firestore
transaction to append an action. Every device replays the same moves and seeded
random bot turns. Each new bot turn is shown for two seconds. Keep replay semantics stable for active matches. Rules protect
settings, player identity and past actions. Clients ignore illegal or out-of-turn
moves during replay. Rules cannot independently verify the board or final score.
An abusive member can append junk actions up to the 512-entry move limit, and
a modified client can misreport its own score by up to 64 points per match.
Bots are predictable and hidden scores are derivable. Use with trusted friends.

Watch Firestore reads, writes and storage in the Firebase console. Listener
updates and rules lookups also consume quota. Exhausting Spark quotas can
interrupt online play. There has been no large-scale load test.

## Development

Run `node --test game.test.mjs spark.test.mjs` without dependencies.
The earlier backend is preserved in functions/, firebase.blaze.json and
firestore.blaze.rules. Its matching callable client is in commit 178c0de.
It uses separate collections and is not a drop-in upgrade for live Spark games.
