# Duality Analytics

## Verify collection

Open [the debug link](https://dualitygame.app/?analytics_debug=1) on the published site.
If you previously opted out, open **Privacy Policy**, choose **Allow analytics** and close the policy.
Select **How to play**, complete the tutorial through a practice move, then select **Play now**.
Turn on the robot to finish a round and start the next level or play again. In Firebase for `dualidad-1cd03`, check **Analytics → DebugView**
for `page_view`, `room_created`, `game_started`, `autoplay_enabled`,
`game_completed`, then another `game_started` with `rematch_started`. Quick creation
and the first start can arrive in either order. A first visit does not send
`rules_opened` before the notice has been accepted. Inspect the completion parameters.
If the dashboard stays empty, check that Firebase has a linked GA4 **web** stream
for this web app and that the browser allows Google Analytics scripts and cookies.

Use the [regular site](https://dualitygame.app/) without the debug flag
for a normal session and check **Realtime Analytics**. Debug events may be
filtered. The debug flag labels events, it does not by itself exclude them from
reports. Local and preview hosts never initialize the SDK.

To measure solo rounds while connected, filter game_started and game_completed
by Human players equal to 1. Bot difficulty and Bots identify the starting
level and number of opponents. Individual levels can change between rounds. A local save does not require a Firestore write
for Analytics to report an event. Sessions launched offline are not backfilled.

## One-time reporting setup

Use the GA4 property linked to the Firebase project. Check existing entries first.
In **Admin → Data display → Events** mark `game_completed` and `rematch_started`
as key events, once per event. If they are not yet listed, add them by exact name
in Key events where available or wait for the first events. Do not create event
copies. In **Custom definitions** create these event-scoped custom dimensions.

| Display name | Event parameter |
| --- | --- |
| Board shape | board_shape |
| Board size | board_size |
| Players | player_count |
| Human players | human_count |
| Bots | bot_count |
| Bot difficulty | bot_level |
| Capture rule | capture_mode |
| Win condition | win_condition |
| Score visibility | score_visibility |
| Room entry mode | entry_mode |

Under **Custom metrics** add **Round duration** (`duration_seconds`, seconds)
and **Turns** (`turn_count`, standard). Definitions apply to future data and
standard reports can take 24–48 hours. Under **Data streams → Web → Enhanced
measurement**, turn off history-based page changes and form interactions for
this game stream to avoid automatic tracking of room navigation and forms.

## Scope

- The notice below Play now and the final Create Room and Join room buttons
  covers the terms, privacy policy and Google Analytics cookies. The first
  click on one of these buttons enables Analytics unless the player has chosen to
  keep it off in Privacy Policy or previously declined. Neither opening a
  document nor starting room setup sets a choice. Players can withdraw through
  Privacy Policy. The game remembers their choice per browser origin.
- A successful quick game, room creation or join hides the notice across all
  three screens. A separate versioned flag in local storage remembers this
  per player in this browser. A failed request leaves the notice visible.
  Previous Analytics choices and older games do not prove acceptance.
- Google Analytics uses browser identifiers. No player IDs,
  handles, photos, room codes, move logs or personal fields are set as event
  parameters. The page URL is set to the site root and the referrer is cleared.
- `login` is an explicit Google sign-in. `sign_up` is guest linking. Anonymous
  sessions and restored authentication do not emit either. `first_visit` is
  automatic. The current game sends no separate tutorial completion event.
- New local games use the same game events while online. In an offline-only
  session the Analytics SDK is not loaded and no event backlog is uploaded.
- `room_created` includes quick play and custom solo starts. `room_joined` is a successful invite join.
  `game_left` is an explicit departure before completion, even if play resumes.
  `game_restarted` counts an applied reset, not a vote. A rematch counts as
  another start only once everyone has returned.
- Counts represent consenting connected clients observing round transitions.
  Multiple people or tabs can report the same match. Opening a saved result
  does not count. A match finished while disconnected can be missed.
  Duration is elapsed time since the observed start or last reset, including pauses,
  omitted when the start was missed. Turns include automatic moves. Use unique
  players in a funnel to study retention rather than interpreting raw event
  counts as unique matches. No additional Firestore writes or reads are needed.
