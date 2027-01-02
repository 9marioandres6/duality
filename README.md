# Duality on Firebase Spark

Play solo with bots or invite friends on separate devices. Enable both
Anonymous and Google in Firebase Authentication. The app reads its web
configuration from Firebase Hosting. Online play uses the default
Firestore database. No Cloud Functions, service account key or billing upgrade
is required by the Spark version.

See [Analytics](ANALYTICS.md) for the analytics notice, reporting setup and verification steps.

The public address is [dualitygame.app](https://dualitygame.app/). Keep it in
Firebase Authentication → Settings → Authorized domains for Google sign-in.
Hosting retains both built-in Firebase URLs. Fresh online visits there forward
to the custom domain with their route and query intact. Returning browsers
with local data, installed games, offline sessions and solo links remain on
their original address so that their local saves are still accessible.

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
then compares the public files, including the tab icon, with the release commit. Follow the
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

## Languages

The header menu offers automatic language selection and a saved override.
Automatic mode uses the device's region, preferred languages and time zone.
It makes no IP lookup or geolocation request. The main interface, interactive scoring tutorial and
five-step instructions ship with English, Spanish, Portuguese, French, German,
Italian, Russian, Chinese, Japanese, Korean, Hindi and Indonesian.
Additional languages and text outside the dictionaries depend on the
browser's on-device Translator API. The browser may need to download
a language pack when selected. Unsupported text falls back to English.
Player messages and comments are excluded from translation.

## Getting started

The landing page appears once per player per tab, unless a room is already
open. Guests can enter a code, select How to play or follow Playing Rooms to Main to create a room.

How to play and Rules both offer Read instructions and Watch tutorial.
The seven-step tutorial opens with five players around a 6 × 6 board.
Two scoring questions keep their seats fixed and reveal the contributing
tokens after an answer. The separate wheel and board then show the
Minty and Coral contributions to the original score. In the final step,
the score calculation appears under the practice board. Players can
cover a neighbor or place an adjacent token, then retry without recording
a move, opening a room or changing career points. Any attempt
unlocks Play now, including after a retry. Starting from the tutorial opens
an empty Level 1 board with the same five colors and Violet moving first.

Play now appears at the end of the written instructions and
starts an 8 × 8 square game with two adaptive bots. The first round follows
the scoring example when there are no previous rooms, with Violet moving
first, Minty on the left and Coral on the right. Later quick starts vary the
player and bot colors. Create and Join shuffle available colors. Live lobby
updates preserve a selection while it remains available. Rules stays open until the board is ready.

Hash routes keep the same entry point online and offline. The landing page
uses `/`. Main, Create Room, Rules, My profile and the two policies use
`#/main`, `#/create`, `#/rules`, `#/profile`, `#/comments`, `#/terms` and `#/privacy`.
The room screens use `#/join/123456`, `#/lobby/123456`, `#/play/123456` and
`#/watch/123456`. An invite opens color selection before the game starts. A player link can resume
the signed-in player's own seat or open a live game as a viewer. Access is
enforced by Firestore. Closing a policy restores the underlying screen.
A room keeps one history entry across rounds. Back, the Duality logo and
Leave return to Main. The heart offers Mercado Pago, Patreon and Binance Pay. The inline QR encodes the
same public Binance Pay link as the button. Verify both together when
changing the recipient. Payment takes place on the provider’s site or app.

Firebase signs new visitors in anonymously. Their session belongs to that
browser until they use Sign Up to link a new Google identity. Linking keeps
the same user ID, rooms, and scores. Signing in to an existing account opens
that account's separate history. Clearing site data can lose access to an
unlinked guest account.

## Solo games and offline saves

Play now and offline room creation start on this device without a Firestore
room. Online, Create Room opens an invite lobby. Start game checks the
membership in a transaction. Public rooms and rooms with multiple humans
start online. For a private host alone, the transaction closes
the lobby, clears the host’s online room pointer and returns the settings for
local play. An invite lobby needs a connection for this step. Previously
started online games stay online to preserve their synchronized history.

Solo cards use a separate ID (for example, `#/play/solo-123456`). Each turn,
restart, automatic move, pause and rematch runs against a local IndexedDB record
using the same game commands and seeded replay. Only scores from earlier rounds
are needed locally. No solo moves are queued for upload. A browser stores a cumulative solo
score and round count alongside the game in the same transaction. On completion
or reconnect, its private profile syncs that contribution under a random ID.
Retries compare the round count, so an old or duplicate report cannot count
a result twice. Clearing site storage removes local games and unsynced results. Online sign-in,
profile sync, online room listeners and permitted Analytics still use the network.

After the first successful online load and service worker installation, reopen
the site offline to play solo. The browser caches only public game files. It
uses the last player's ID to find local games, without granting any access to
their online account. Reconnect reloads the site to restore online features.
Bump the asset version in the HTML, modules, CSS and service worker (including
the cache name) together on future changes to cached files.

## How rooms work

Guests get a unique anonymous handle. They can choose a name on Main
and save it with Enter, the checkmark or by leaving the field.
Registration replaces the default handle
with the part of the Google email before the @ sign, preserving custom names.
A suffix breaks ties. Name edits in My profile autosave. The Google profile picture
is used when available. Uploading or removing a picture overrides this default,
including on later sign-ins. Use Google photo restores the Google picture.

Room cards and lobbies show an avatar and color badge. A person icon is the
fallback for humans. Each bot has its own vector portrait. Uploads are cropped to a
128 × 128 JPEG in the browser. Country, birthdate and About me autosave after edits. Public details appear alongside the name, career score and
photo in `sparkAvatars`. Tapping another player's name on the room wheel opens their public profile. Avatars on room cards follow the same action as the card. Country defaults to the browser locale region when available. Editing the birthdate alone never publishes that suggestion.
Birthdate is stored only in the owner's private `sparkProfiles` document. Only the owner can update it. Listing avatars is blocked
and private profile documents remain owner-only. No Cloud Storage is required.

Create Room shows the seat count (3–7), your color and Make Public.
Make Public starts unchecked and is unavailable offline. Starting a public
room with bots keeps the room in Firestore. A participating browser still
schedules bot turns. There is no dedicated bot worker.

Main mixes your rooms with public listings, newest activity first. The filter
offers All, Private (including solo), Public, Open to join and Watch other players. The last filter excludes your own seats, lobbies, paused games and completed games. An open-seat
card shows names, career scores, settings and open seats, with no round or
total columns. Other cards omit career scores. Joining ends at first start.

Watch opens a live public game. An invite code also lets a nonmember
watch a started private multiplayer game. Solo games stay on the device.
Viewers never take seats, schedule moves or add entries to their own histories.
They can use the diamond guide when powers are visible and see previous-round
totals while playing from round two onward. Archived rounds remain member-only.
A viewer can read the current move log, so hidden scores are a display choice.

Visible viewers renew `sparkRooms/{code}/viewers/{uid}` every 45 seconds.
Leaving removes the record when possible. After a disconnect, the viewer
stops counting after 90 seconds. A qualifying timestamp is required to read
the current round. Active presence uses Firestore writes and listener reads.
Monitor usage before promoting rooms to large audiences.

Chat uses separate `channels/players` and `channels/viewers` documents inside
each room. Players need two human seats and an active room. The viewer chat
button appears with two viewers, and posting requires another active viewer.
Rules enforce role, identity, text length (240 characters) and append order,
including removal of the oldest message at 30. Each chat keeps the latest
30 messages across rounds. The active board listens to the eligible channel
while chat is available. The last read timestamp stays in browser storage
per account, room and channel. A red dot flags newer incoming messages
until the player sees the end of the chat. Player names use their token
colors. Viewer colors are assigned from the same palette by room and user ID.

The header menu opens a private feedback form. Guests and registered
players can submit up to 1,000 characters every ten seconds per UID.
Each submission in `sparkComments` includes the sender's UID, player name,
text, server timestamp and unread flag. A batch updates the sender's
`sparkCommentLimits` document at the same time. Firestore requires the
owner's verified email for reading, marking read and deleting comments. The
owner listens for one unread result, then loads ten comments at a time
in the inbox. Read status syncs across the owner's devices. The × button
asks for confirmation before permanently deleting a comment.

The separate `sparkPublic/{code}` index contains the settings, seat count,
start flag and activity timestamp. New public rooms also publish human seat
IDs and colors, bot colors, the round index, visible round points and prior
totals by color. A finished round is added to the displayed total once.
Older summaries are upgraded once when a member loads the room, retaining
their original activity timestamp. Listings without public rosters keep their
original privacy settings. Only joinable rooms have an `openAt`
timestamp. Public games publish a `watchAt` timestamp only while play is ongoing. All orderings use automatic single-field indexes. Queries are
limited to five summaries per page and listeners stop when Main is hidden.
Each public room activity also writes its summary, so active listings cost
additional Firestore reads and writes. Keep participant-only logs out of
this collection and keep updates atomic with the room.

Advanced starts with
Win Condition, followed by board shape, diagonal moves, cells per side,
capture rule and score visibility. Both Win Condition and Capture rule have
a question mark that explains the options.
New rooms default to three seats, adaptive bots, Add captures, a full board,
a square board, diagonals enabled and visible scores. Share the six-digit code from the lobby.
Guests enter the code and choose a remaining color. The first member is host.
If the host leaves the lobby, the next member becomes host. Only the host
can start. Bots fill open seats.
The ring keeps you at the bottom with your scoring neighbors on either side.
Its center shows the round number during play. From Round 2 onward, each
name includes the player's total from earlier rounds in this room. The
number inside each slice is the score for the displayed round.

After the last move, a needle points to each winner. The win message appears
only when the round finishes. Select a name or slice on the finished ring to
see just the two colors that contributed to that score. Select it again to
restore the whole board. Each player can review scores independently.

Full board offers 6 × 6, 8 × 8 and 10 × 10. Square defaults to 8 × 8,
with an option to turn off diagonals. Honeycomb defaults to 6 × 6 and
uses staggered columns of hexagons. Only cells that share an edge count
as neighbors, up to six per cell. The preview shows legal placements around
one sample token. Both boards fill a single centered column up to 420 pixels
wide, with the ring above the board on phones and laptops.

Win Condition offers 6, 9, 12 or 15 points and Full Board in one row.
Each point target locks Cells per side at 10 and shows the 10 × 10 preview for
either shape. Returning to Full board restores the size chosen for that shape.
Honeycomb disables diagonal moves. Switching back to Square restores the
previous diagonal setting.

In expanding Points games, each player's first token must be off the border. Later
placements on an edge add a row or column on that side. Corners add both.
Drag with one finger or a mouse to pan at a fixed cell size inside a square window. The view glides
toward visible expansions and stays still for unseen opponent moves.

The room flag `expanding: true` opts into these rules. Old Points logs keep
their original fixed boards. Each recorded index uses the dimensions just
before that action. Replay reconstructs the bounds and keeps the original
honeycomb column parity when the left edge grows.

### Solo levels

Quick play and new rooms started by one human with untouched Advanced options
use levels 1–9. Public rooms remain online for spectators. Any change inside
Advanced opts out, even if the player later restores the default. A first-place finish, including a tie for first, advances one level, capped at nine. Otherwise Play again repeats the
same level. Attempt numbers still drive archives, seeds and bot adaptation.
`stageBoard` applies the level settings during replay and to public summaries.

On phones the entry tap requests fullscreen where supported. The header also has a manual fullscreen toggle. Installing Duality
on the home screen also allows it to run in a standalone window. While waiting
for the local human to move, tokens move up to 0.8 pixels in individual random directions for 500 ms every ten seconds unless
reduced motion is enabled, a dialog is open or the tab is hidden.

### Diamonds

Diamonds are opt-in under Advanced or included in levels 5–8.
Custom rooms store a single immutable `mining` mode. Its seed and round determine the layout and powers across
all devices. Hidden mode masks every gem in gray. Bots can see diamond locations
but cannot predict a hidden power or future drop during lookahead.

One diamond appears on an available empty cell every five to ten normal
moves. Target selections do not advance the counter. Existing rounds
retain their original rules. New diamond rounds and rematches use version 15.

* Violet blocks two different opposing singles for three turns of each owner.
* Gold prevents captures of the player's tokens for three turns. A white ring
  marks protection. Cleaning and blocking are separate from capture.
* Coral skips the player's next three turns and dims their visible tokens.
* Pink clears two occupied cells, including stacks. Both Pink and Violet
  stop early if no more targets are available.
* Blue moves a free single of any color to an adjacent empty cell or onto an
  unprotected single of another color. A stack can move intact only to an
  adjacent empty cell. Any diamond goes to the player using Blue.
* Lime places one extra token in any empty cell.
* Mint adds one column at random on the left or right and one row at random
  above or below. Unclaimed Mint diamonds reserve space within the 10×10 cap.
  Mint never appears in Points games.

The weights in this order change linearly from 7 through 1 to 1 through 7.
Progress uses occupied cells divided by board area or the leading score divided
by the Points goal. Ineligible powers are excluded from the draw.
Pink is ineligible before the fourth placement. Each power's weight is divided
by the square of one plus its prior appearance count, then by four again for
the most recent color. Counts include unclaimed diamonds and start fresh in
every round. The guide lists eligible powers in color order without descriptions.

Extra actions share a turn. A skipped turn advances timers. The last active player keeps taking normal turns,
including new diamond drops and power selections. The announcement stays anchored to
the cell for a two-second rise and one-second fade. Smoke appears on pickup.
After one second, automatic effects apply and selectable powers unlock for
humans or are used by bots. The next bot waits another second.
Chained diamonds repeat the same sequence. Visible games include a diamond guide in the action bar until play ends. Public room summaries share a Diamonds indicator without disclosing individual powers.
Powers visible is checked by default when Diamonds is enabled. The last
move marker starts fading in after one second without another move. The
marker, new move dots and new diamonds each fade in over one second.

The server checks event shape and membership. As with normal moves,
clients replay the log and ignore impossible actions. Hidden colors are
a presentation choice and the seed is visible to game clients.

### Bot personalities and levels

All bots in a new room start at the level of the human with the fewest
career points. The starting level is set from the private profile. Only the
career total is shared on player cards. Solo game logs stay on the device. Existing rooms retain their recorded
starting levels.

| Career points | Opening level | Policy |
| --- | --- | --- |
| Below 100 | 1 | Original capture preference with seeded tie breaks |
| 100 through 199 | 2 | Original untrained one-move evaluation |
| 200 and above | 3 | Basic |

Levels 4 (Medium) and 5 (Advanced) are available through later rounds.
For each completed round, a bot's negative cumulative room total moves it
up one level, positive moves it down one, and zero leaves it unchanged.
Levels stay between 1 and 5. The adjustments follow color across seating
changes and replay from the archived results. Restarting a round never
counts as completing it. Human automatic play retains the room's starting
level. The trained policies at levels 3–5 use the seven personalities below.

| Character | Style | Tendency |
| --- | --- | --- |
| Vio | Strategist | Keeps future options open and projects deeper on Advanced |
| Coral | Hunter | Pursues useful captures |
| Minty | Guardian | Protects groups and the positive scoring neighbor |
| Golden | Opportunist | Values immediate score swings |
| Bluemoon | Controller | Competes for contested spaces |
| Pinky | Gambler | Takes more risks while behind |
| Lime | Explorer | Spreads into open territory |

On fixed boards, all seven trained styles evaluate territory. During the opening, bots look for ways to
pin the right neighbor against an edge and keep the left neighbor's paths open.
Each candidate gets a new map of empty spaces up to four steps from live tokens.
Equally close seats share the space. Stacks and eliminated tokens block paths.
A bot values closing the last route even if a capture is available. A winning
move still takes priority, and the weight of territory fades as the board fills.

On expanding boards, bots skip the territory map both when choosing a move
and when predicting replies. A new edge exposes open neighbors immediately.
The trained levels favor scoring captures, approach exposed tokens of the
right neighbor and avoid offering easy captures to the left neighbor.
Older fixed-size Points rooms keep their original territorial strategy.

Basic varies its choices among nearby alternatives. Medium also evaluates a
reply from the next seat's perspective. Advanced checks whether the advantage
lasts through multiple replies and searches a bounded tree near the end.
Predictions use capture and contact frequencies from the current round only.
Calculations run in the browser. No player data is used for self-play.

Run `node tools/tournament.mjs 150 40526` to rotate the levels through each
seat in 150 starting positions. In 750 games with 750 seats per level, levels
1–5 earned 5.6%, 7.9%, 15.1%, 26.6% and 44.8% wins per seat respectively.
Ties split the win equally. These are bot-only comparisons.

For a paired comparison, run
`node tools/compare-bots.mjs /path/to/previous/public/bots.js` with the previous
release's game.js alongside its bots.js. Against release c102a44, the current
Advanced bots earned 74.9% of the wins across 300 pairs of games. Each pair
swaps engines between seats with the same starting position and random streams.
After three moves per seat on average, the left neighbor had 1.26 more open
placements than the right for the revised bots, versus 1.26 fewer for the
previous bots. The opening measurement excludes games already over.

`node tools/tournament.mjs train` tries paired changes to four scoring weights
and evaluates the resulting candidate on separate seeds. It prints results
without changing production. Recheck the level ordering before adopting weights.

Each player's first token must be isolated. After that, place next to a
round token of your color or capture a neighboring single opponent.
With diagonal moves disabled, only shared edges count for opening separation,
placement, captures and bot decisions.
Tap an empty cell with a white dot to place a token. The host chooses
one capture rule for the whole room.

- **Move** lets you tap your token with a black dot, then a highlighted
  opponent to move onto it and leave your old cell empty. Tap the selected
  token again to cancel.
- **Add** lets you tap an opponent with a white dot directly. A new token
  covers theirs and your original token stays playable.
- **Choose** offers both actions on the board. Tap their token to Add or
  select your own first to Move.

Both methods lock the captured cell. A stack appears as a square on square
boards and a hexagon on honeycomb boards. Only the top color scores. A locked
stack cannot move, be captured or anchor another placement or capture.
Tokens and stacks grow for half a second, then catch a sweep of light.
A Move capture first shrinks the source for half a second. The next bot's
delay starts when the token motion finishes. The glint and smoke continue
independently. The automatic end fill uses shorter motions so each placement
fits its 200 ms interval.
Bots follow the same capture rule as human players.
Restarts and rematches keep the capture rule.

A player without a legal move on their turn becomes inactive and their
tokens dim. In diamond rounds, powers that open a legal move restore the
player to the original turn order and remove the dimming. The seating
circle, tokens and scores stay in play. Even an eliminated player can win. A single legal move plays
automatically after one second. Multiple origins for the same Add count
as one choice. In games without diamonds, when only one player remains, the game settles their legal
moves in one transaction, preferring placements and checking the win
condition after each move. Viewers see one token every 200 ms. Reopening
a completed round shows the final position immediately.

Filling the last empty cell or running out of moves ends the round. A host
can also set a target of 6, 9, 12 or 15 points. Each move checks every player's score
against that target. Settings lock at creation.

Each account may belong to multiple rooms. Only one is open at a time.
The robot button switches automatic play on or off for your seat. It uses
the room's opening bot level and keeps your name, scores and vote. The setting
survives leaving, returning, refreshing and restarting. Each new round
starts with manual control.

The bottom row has Restart, automatic play, Chat when available, Total scores and Leave.
Total scores ranks players using earlier rounds only. It is hidden in the
first round and disabled when the displayed round ends.
Each adaptive bot also shows its current level.
Tap Leave once to return home. If a move is still saving, the exit
waits for it. After the game ends, the next
round button replaces Restart and Leave returns directly to the home page.
Play pauses while any player who left
has automatic play off. With automatic play on, you can leave and a bot
takes your turns. Closing a tab sends no departure event. At least one
room member must have Duality open to schedule bot turns, even if they
are on the home page. Without diamonds, bots wait 1 second in round 1,
0.8 seconds in round 2, 0.6 seconds in round 3 and 0.4 seconds from round
4 onward. These delays start after token motion on the open board.
With diamonds, bot turns are spaced one second apart in every round, even
before the first diamond appears. The timer runs alongside the move animation.
Both must finish before the next bot acts. A fresh visit opens at the saved position.
When several moves arrive together during play, the board shows them in order
from the local copy of the log without fetching extra documents. Network
latency and browser throttling can add time.

Home shows five room cards at a time, including both ongoing and finished
games. A private per-player index at `sparkProfiles/{uid}/cards/{code}`
stores the activity timestamp and career contribution of each online room.
The first five entries are live and Load 5 more reads a cursor page of up
to five additional entries. Active rooms have a separate direct listener
even if outside the first page. Games on the device merge with the online
list. Round starts promote each member's card.

Career points live in `sparkProfiles/{uid}.performance.totalScore`. When a
client sees a completed online round, it updates its private room contribution
and the profile total in one transaction. The stored difference prevents
double counting across refreshes, tab races and rematches. The profile's
`performance.solo` map holds cumulative browser contributions. There is no
score write on ordinary moves. These are client-reported game statistics.

On the first sign-in after upgrading, older profiles receive their prior
balance plus one Firestore sum over the room index. If summaries are missing,
the app first scans membership in pages of five and fills the gaps. New
accounts start at zero and skip the scan. The career score is independent of
how many cards are visible.

Select a room card to resume play or review the finished board. Players
appear in descending order of total points for the room. Each card
shows the room settings, totals and each seat's score for the displayed
round unless the host chose to hide scores until the end.
Card totals and career points include only completed rounds. Each archived round
is replayed once per session and combined with
the latest round when it finishes. Existing profiles keep their pre-upgrade
career balance. The one outstanding pre-upgrade round, if any, is recorded
during migration so previously settled rounds are not counted twice.

Restart keeps the room, seating and round number. It clears the board
without changing any career or room totals. Solo players restart immediately.
In a shared game, Restart requests a vote. Play pauses until every human
agrees or one declines. Leaving
during a vote cancels the proposal and pauses play as usual.

The first player to select the next round (for example, Round 4 after Round 3)
starts it under the same code and archives the previous log. Other humans
see an invitation on that room’s results board. Main only shows a bell on
the room card. Accept joins the new round. Close leaves the results available and a bell marks the next round
button until they join. The new round waits for all humans.

Signed-in users with the code can read the lobby, including handles and Firebase
user IDs. Six digits are guessable. Private games and archived rounds are member-only.
Active viewers can read a live public round. Users may only list rooms where they are members. Rooms and
archived rounds persist for reentry.

Existing square rooms, including 12 × 12 games, keep their original settings.
The previous hexagon-shaped rooms are retired. When a member signs in,
the app deletes those rooms and their archived rounds, which also removes
their contributions to career totals. It clears a member’s active room link
if necessary. Rooms with no returning members remain in Firestore. Rules
limit this cleanup to members of the old honeycomb rooms (size 4, 6 or 8
with no `zigzag` field). New honeycombs require `zigzag: true` and
`diagonals: false` and both settings are immutable.

Older logs use their original rules to reconstruct previously played moves.
For games in progress, the first event with rules set to 6 or later marks the change
to the new movement, bot and pause rules.

Each online turn uses a Firestore transaction to append an action. In new rooms,
`botVersion: 1` selects the seeded lineup and records the selected bot action
in the log. Replaying never reruns a new search for an old move. Rooms without
this marker retain their original bot choices, seating and seeded replay,
including on rematches. Keep replay semantics stable.
Rules protect settings, player identity and past actions. Clients ignore
illegal or out-of-turn moves during replay. Rules cannot independently verify
the board, end of play or final score. A modified client can submit spurious
actions or restart a game early. Fixed boards have a 1,024-entry log limit.
Growing boards have no preset side length. The Firestore document size
limit still applies to online rounds and very large games need more device
memory. Bots are predictable and hidden scores are derivable. Use with
trusted friends.

Watch Firestore reads, writes and storage in the Firebase console. Listener
updates and rules lookups also consume quota. Exhausting Spark quotas can
interrupt online play. There has been no large-scale load test.

## Development

Run `node --test *.test.mjs` without dependencies.
The earlier backend is preserved in functions/, firebase.blaze.json and
firestore.blaze.rules. Its matching callable client is in commit 178c0de.
It uses separate collections and is not a drop-in upgrade for live Spark games.
