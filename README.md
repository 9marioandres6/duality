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
A suffix breaks ties. Edits in My profile autosave. Create Room opens the seat
count (3–7), color, bot intelligence, capture rule, win condition and score
visibility. Share the six-digit code from the lobby.
Guests enter the code and choose a remaining color. The first member is host.
If the host leaves the lobby, the next member becomes host. Only the host
can start. Bots fill open seats.
The ring keeps you at the bottom with your scoring neighbors on either side.

The host sets one bot level for the whole room, including restarts and
rematches. All three levels use fixed rules and the room’s seeded randomness.

- **Basic** is the default. It usually favors immediate points, with some
  random moves for variety. Existing rooms retain their original behavior.
- **Medium** also looks for open space, tries to keep its last movable token
  and checks for a win or loss on the current move.
- **Advanced** also weighs the strongest rival’s score and avoids placing a
  token where the player on its left can capture it for a point.

Each player's first token must be isolated, even diagonally. After that, place
next to a round token of your color or capture a neighboring single opponent.
Tap an empty square with a white dot to place a token. The host chooses
one capture rule for the whole room.

- **Move** is the default. Tap your token with a black dot, then a highlighted
  opponent to move onto it and leave your old square empty. Tap the selected
  token again to cancel.
- **Add** lets you tap an opponent with a white dot directly. A new token
  covers theirs and your original token stays playable.
- **Choose** offers both actions on the board. Tap their token to Add or
  select your own first to Move.

Both methods lock the captured square. Only the top color scores. A locked
stack cannot move, be captured or anchor another placement or capture.
Bots follow the same capture rule as human players.
Restarts and rematches keep the capture rule.

A player without a legal
move on their turn stops playing for the round. The seating circle, tokens
and scores stay in play. Even an eliminated player can win. When only one
player remains, the game automatically plays their remaining legal moves,
preferring placements and checking the win condition after each move.

Filling the last empty square or running out of moves ends the round. A host
can also set a target of 6, 9, 12 or 15 points. Each move checks every player's score
against that target. Settings lock at creation.

Each account may belong to multiple rooms. Only one is open at a time.
Leave pauses all human and bot turns until everyone returns. Closing a tab
without selecting Leave does not send a departure event. The game still
waits for the disconnected player on their turn. Connected browsers schedule
bot turns with a one-second delay. Network latency and throttling can add time.

Home shows all ongoing rooms and five finished rooms at a time. Games
are ordered by the most recent activity, including starting, leaving and
returning. Older rooms without timestamps follow.
Pagination limits the cards rendered. Computing career totals still reads
all member rooms and their past rounds.

Room cards show every seat's current score unless the host chose to hide it.
Room and career totals include only completed rounds. Each archived round
is replayed once per session and combined with
the latest round when it finishes. Existing profiles keep their pre-upgrade
career balance. The one outstanding pre-upgrade round, if any, is recorded
during migration so previously settled rounds are not counted twice.

Restart keeps the room, seating and round number. It clears the board
without changing any career or room totals. Solo players restart immediately.
A shared game pauses until every human agrees or one declines. Leaving
during a vote cancels the proposal and pauses play as usual.

The first rematch archives the previous log and starts a new round under
the same code. Everyone else keeps their results. The new round waits for
all human players to join. Members who left the results can enter the code
again or use their home card.

Signed-in users with the code can read the lobby, including handles and Firebase
user IDs. Six digits are guessable. Only room members can read started games
and archives. Users may only list rooms where they are members. Rooms and
archived rounds persist for reentry.
Older logs use their original rules to reconstruct previously played moves.
For games in progress, the first event with rules set to 6 or later marks the change
to the new movement, bot and pause rules.

Each turn uses a Firestore transaction to append an action. Every device
replays the same moves and seeded bot turns. Keep replay semantics stable.
Rules protect settings, player identity and past actions. Clients ignore
illegal or out-of-turn moves during replay. Rules cannot independently verify
the board, end of play or final score. A modified client can submit spurious
actions up to the 1,024-entry limit or restart a game early. Bots are predictable and hidden scores are derivable. Use with trusted
friends.

Watch Firestore reads, writes and storage in the Firebase console. Listener
updates and rules lookups also consume quota. Exhausting Spark quotas can
interrupt online play. There has been no large-scale load test.

## Development

Run `node --test game.test.mjs spark.test.mjs` without dependencies.
The earlier backend is preserved in functions/, firebase.blaze.json and
firestore.blaze.rules. Its matching callable client is in commit 178c0de.
It uses separate collections and is not a drop-in upgrade for live Spark games.
