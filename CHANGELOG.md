# Changelog

Every release of Weave, newest first. Versions follow semantic versioning; while it is 0.x, any minor release may change the protocol.

## v0.41.1 · 2026-12-03

- A key's re-signed v1 log goes to nobody but its person's own devices, a node from before proofs included

## v0.41.0 · 2026-12-03

- A link into a group lets whoever uses it in at the storage node, so the group is there while its creator is off
- Keys & devices has a switch for having your places held at a storage node
- A node with a network of its own can have its places held at a storage node, and a phone takes its account with the first link it follows
- A key's v1 log stays with those it is for: what others need of it goes one event at a time, with its proof
- A phone with a node of its own follows a link to join: Bare gets an address's origin and a WebSocket
- A Hyperswarm connection that stays silent is dropped, so a join no longer waits 15 to 40 s
- A storage node fills its browser with a video's chunks no faster than the connection sends them: the session it hands the connection to sees what is still to be sent (handing it over lost that, and past 32 MB waiting the connection was cut, again and again)
- An iPhone with the app opens the website's links to join in it
- A phone opens weave: links from other apps, and its worker no longer answers what a component says
- A storage node takes the topics of more than 64 spaces: a browser puts them all on the first space, which allowed 64 (martl's 65th space left all his browsers with no connection)
- Weave Web's fs stand-in has statfsSync too: the storage node's disk numbers broke the bundle
- Weave Web without an invitation, where its storage node is opened; and the node's numbers for whoever runs it
- A phone with a node of its own plays and saves large files: its worker serves them by range
- Large files: a file whose leaves are here is fetched again after its state was let go (a storage node asked once for the leaves, then never for a chunk: the leaves it asked for again were turned away as already here)
- The phone's own node says how it is doing in the device's log, and the devices table fits a phone

## v0.40.0 · 2026-11-30

- Blob v2: where it stands, what was checked and what is open
- Large files: what is fetched only to be watched isn't kept for ever: a browser keeps the last 192 MB of it, a storage node only what is on its way to its browser (and none of it on the account's quota); what was made or handed over here stays. A read takes its chunks in order, asking again for one let go meanwhile
- Weave Web's browser check plays a large file: made in pieces, handed on to the storage node, played by range from the service worker where it was moved to (VIDEO=<mp4>)
- Large files, blob v2 part 5: a player's range is answered whole, as a stream read a piece at a time as it plays (Chromium asks a page's own address once and takes a short answer for the end of the file: a video stopped after four seconds); checked in the app on a 39 MB video: sent in 2.6 s, plays from where it was moved to, no frame dropped
- Large files, blob v2 part 4: videos up to 2 GB in chat, uploaded in pieces with progress and played as they come, by range: the app's weave-file: address answered by its main process from the node, Weave Web's /f/ by its service worker from the node in the page's Worker over a port of their own; a range a player asks for is read the same way on both (rangeOf)
- Large files, blob v2 part 3: a storage node keeps its person's large files (checked against their tree, on the quota) and fetches from the network the parts its browser reads, handing them over as they come; Weave Web hands a file made in the browser to its storage node, leaves first, a few chunks at a time while the lane takes them
- Large files, blob v2 part 2: a node keeps files in chunks (a folder per root), makes them from bytes that come in pieces, and reads any range, fetching chunks from peers as needed and a little ahead, each checked against its leaf; peers that say 'files' ask for leaves and chunks on a lane of their own, written one at a time after what sync has to say and only while the connection takes more
- Large files, blob v2 part 1: a file is cut into 256 KiB chunks, each sealed with the file's key at its own place, under a Merkle tree whose root is the file's id; a chat attachment may be one up to 2 GB (wfile:)
- Two nodes on one network connect at the first try: hyperdht takes the local way alone
- The phone app says "this phone" where the screens said "this computer"
- Back from where a link led a newcomer goes home: the quick start's route (#/play/<code>) only passes on, so it is no longer where one came from, and it gives its place in the history to where it leads (the back arrow, a phone's swipe and the browser's back went to it and straight back)
- The phone's own node takes a link from the person's computer instead of their words
- The phone's own node seals its home key with a key the app keeps in the iPhone's Keychain

## v0.39.0 · 2026-11-29

- The phone app with a node of its own has its build for iOS: npm run ios:own
- The phone app's check shows a board through a lens released on GitHub
- The phone app has Weave's own services in it, and its check shows a board through a lens
- The phone's own node runs widgets' and lenses' components: on the app's screen, each in a Worker of its own
- The phone app can be built with a node of its own: the whole WeaveNode on Bare
- Weave Web has an account's sealed events opened by a Worker of their own, which is ended after
- A view's frame says where the view's time went, where its person has the browser write down
- What a browser writes down says how smoothly a view and the page draw, and which sizes a view's canvases have
- A message asks a browser for what it wrote down: "diagnose?" in the person's own group
- A view's frame says how many pixels the view holds, where its person has the browser write down
- Weave Web says how much memory its node and each component take
- A lens's view writes into what a browser writes down: its console, what held it up, lines of its own
- Weave Web writes down what a browser says, for its person to send to themselves
- A lens being made ready is made ready once, however often its board is asked for meanwhile
- A peer's events are taken in without reading the log or decoding everything for each
- Guests of a lens: a project's release channel, read by whoever uses its lens on a board elsewhere
- A group's owner makes its boards in the app: Boards in the group's settings (posts only), and Post on a group's board posts there
- A hello reads each shared space once, and asks whether a body is held without reading it
- Connecting says which step took long
- A blob pushed before the peer was let in waits for that
- Weave Web keeps what a reading of the whole log gives until something changes
- The directory reads the log once, pictures are asked for again, files that come late are kept
- Decoding everything reads the sealed events once, not the whole log for each space
- Taking events in says which step took long
- Decoding everything says where its time went
- Checking gifted keys reads the sealed events once, not the whole log for each key
- Opening a node says which of its parts took long
- Weave Web says where unlocking spends its time
- Handing missed keys reads the rekeys once per round, not the whole log once per space
- The node's duties say where their time went when they were long, and Weave Web's lock screen says the account is opening
- Weave Web says what keeps its node busy: slow calls and stretches it didn't come round, in the console

## v0.38.0 · 2026-11-24

- Sessions by machine: short sentences, and the connect steps as a list (4Vxe)
- Sessions by machine: the rights texts say plainly what a key may do (4Vxe)
- Sessions by machine: the spaces below a frame's projects line up with them (4Vxe)
- Rights board by board, the direct way for Remote Control, and icons (4Vxe, step 4)
- Sessions by machine and agent key, with the spaces each key may use (4Vxe, step 3)
- Machines for sessions, and VM sessions through their token (4Vxe, step 2)
- Agent keys with a scope, and tokens per machine (4Vxe, step 1)
- A lens taken along to a group carries its release file too, so the group needn't be in its project
- A lens pinned outside its project carries its release file along, as blobs
- Sync protocol 4: a space goes only to its members, not to whoever holds its key
- A lens can be taken along: a board of its own in a group of yours, and a link to invite to it
- Newcomers arrive in focus: a link into a project, board or lens folds Weave's other things away (places and members to their strips, no toolbar or status bar) until they go elsewhere; a board's lens and Live's website start filling Weave's window. Full screen now means Weave's window, inside its border and below its title bar, for lenses, mini-apps and websites: maximized it is the screen, and it follows the window's size
- Creating a project shows that it's working and takes no second click: one click, one project
- Weave Web's lock screen: the first screen's layout (logo, name, tagline, one big way in) inside the chosen look's window; the browser check shoots it in every look
- Weave Web's lock screen keeps the chosen look: its window again, with the passkey first and the words and ways out folded below

## v0.37.0 · 2026-11-23

- Texts: the lock screen's old window title and its 'something else' box are gone
- Weave Web's lock screen on the first screen's stage: the passkey first, the words and the ways out folded below (open without a passkey); the browser check follows the stage's buttons
- A group gets boards its owner makes, a board can be closed to one's own agents, and a lens tells members and asks about a show's tickets
- Only on my computers: a place a person keeps from their browsers and always-on nodes
- Weave Web fills faster and says how far it is
- Weave Web's first screen without the threads behind: a quiet dark ground
- Full screen, edge to edge: a mini-app's ⤢ fills the screen as a lens does (no window); on an iPhone's home screen both take the screen's height; the ✕ is a proper close button (Windows 95's close box; round and dark elsewhere), no longer a faint oval stretched by the button's minimum width
- Weave Web's first screen is a stage: Weave's threads drifting behind, the logo, its name
- Weave Web's start, calmer: one way first, one beside it, the rest folded
- Weave Web's browser check: a newcomer with a passkey comes straight in, and writes the 24 words down later under Keys & devices
- Phones: on an iPhone's home screen the window takes the screen's height, as the viewport stops above the home indicator and the page's ground showed below
- Long links and words break inside a post's text instead of widening the page
- Phones: edge to edge. The window is the whole screen (100dvh: an iPhone's home screen counted 100% short of the bottom), without a frame; folded, nothing pads for the status bar, Home's list starts below it and ends above the tabs and scrolls under both
- Home: the backup notice is a quiet note in a hint's colour; its bar has no Submit and shows the filter, sources and sort as icons beside the title (sort is an icon in every list)
- Phones: the backup notice is a post pinned on top of Home, not a banner; Places, Inbox, People and My hub fold nothing, only Home and places do
- Phones: Home's own bar (posting, its sources, the sort) folds away with the title and comes back with it
- Phones: only Home floats its tabs; Places, Inbox, People and My hub keep them as a bar along the bottom
- Phones: Home and the lists beside it start folded, Home's icon floating at the top (back beside it) and the tabs floating at the bottom as Places alone; a tap on the icon or pulling down brings the title back and widens the tabs to the right
- Phones: folded, a place keeps back beside its icon (larger, with a shadow); the bar folds up into them and unfolds back down
- Phones: a place's menu is one list as Places has it, a head per section (boards, services, share, sort) and a small row per thing, the one you're at marked
- Phones in Windows 95: the place's bar is a title bar, its menu a grey window of raised buttons (the chosen one pressed in), square chips, the icon and Post as raised buttons
- Phones: the menu in a place's bar is a popover in sections (its boards, its services, sharing it, sorting), and a board's sort, following and lens are in it instead of a bar over the list
- Phones: one bar per screen. In a place only its own bar (back, its icon, its boards with what's new first, Live, a menu with the rest); reading on folds it to the place's icon and hides the field to write in, pulling down brings both back. Posting is a button low on the right, in boards only. Elsewhere four tabs (Places, Inbox, People, My hub) that fold to a slim strip; Places is #/places; back and a swipe from the left edge lead out
- The link's first step: where it opens on one aligned line, the board bold with its icon; the step under the window's title
- The link's first step: the message first, then who gets it as a tree, places bold with their icons
- The link's dialog: one title on top, a preview like Signal's, floating help
- The link's three steps: who gets it, access, and its preview edited in place
- Places and the participants fold to a narrow strip: icons and faces with their counts, a button in each pane's head and in the View menu, remembered on this device
- Share mode's target gets a near-black outline, as Windows 95 icons have
- Share mode: the 16-pixel target seen at an angle again, with its grey side, filling its icon; no black
- Share mode's icons: always their 16-pixel drawing
- Share mode: the 16-pixel target fills its icon (14 pixels across), as big as the icons beside it
- Share mode: the 16-pixel target drawn by hand, pixel by pixel; sharp screens get the 32-pixel one
- Share mode: the target seen at an angle, with its side and a feathered dart; no hint in the bar
- Share mode: Windows 95 checkboxes beside the places, and a new target with a dart
- Share mode's check is Windows 95's checked checkbox (98.css's box and checkmark, pixel for pixel)
- Share mode: the Clean look uses the target and check bitmaps too, in color
- Share mode: target and check icons, at the far right of a row
- Share mode: every place the link adds them to has the same frame
- Share mode in the Clean look: the check is a round mark, not a button; the target stays in the accent color
- Share mode: a target where the link leads, a check wherever it adds them; the bar names them all
- Share mode: the highlight goes up the tree, to the space a board or Live is in
- Share mode marks the tree: a check where the link leads, included places highlighted
- Weave Web offers to drop a damaged copy of the account in the browser, so its member can come in again
- Weave Web says why it doesn't start, fills an iPhone's screen from the home screen, and remembers the yes to tilt
- Share mode: a Weave link is made by going where it should lead
- Weave Web: with a passkey, a newcomer comes straight in; the 24 words come later
- browser-check: a count of 0 for the icon is a count too
- Pushes: an address and a key per place and per sender, so one taken back is that one's alone; the service worker shows only what opens with the key of the address it came to; the relay named in the settings, Renew everything, and how to run your own relay (docs/push-relay.md)
- Pushes to a closed Weave Web, stage 3: an address and a key per place, sealed to those who run it; their messages pushed there; quiet places take theirs back; no catch-up notifications as Weave opens
- Notifications per place and person, where they are: notify, count only or quiet, at the head of a group's chat, a project, a community's posts, a direct chat and a hub (a rule like those in the settings) (OVb4TP5x)

## v0.36.0 · 2026-11-21

- A lens that lays out the screen's edges itself fills all of the screen: under a phone's notch and home bar too, and it hears how much of each edge is covered
- A lens's view gets its board's pictures, can add pictures and hand its member a file: Weave does what the sandboxed frame cannot
- A lens's view can follow how the device is tilted: its manifest says "tilt", Weave hears the sensors and hands the reading on
- Storage node: links from anyone with planner '*', within limits
- Saving a backup works in the app: it's sealed with @noble/ciphers, not node:crypto ("Unknown cipher")
- The Store job runs on GitHub's Windows runner: the self-hosted one couldn't upload the package to the Store
- Store submission: msstore's -i is the package's folder, not the file
- Store submission finds its publisher: msstore gets the project folder and the .appx as its input file
- Revert "Lenses and widgets let their engines go: one unused for 10 minutes stops, and beyond four the one used longest ago (each starts again when asked); every version of a lens kept one running before"
- Lenses and widgets let their engines go: one unused for 10 minutes stops, and beyond four the one used longest ago (each starts again when asked); every version of a lens kept one running before
- A lens hears when it fills the screen ({weave: 'fullscreen', on, corner}), so it keeps the corner of Weave's ✕ free
- Lenses in full screen: exactly the screen (no wider), the lines about hosts and place out of the way, room for the notch, and a small ✕ in the corner to leave
- Agents: a lens's own kinds can be asked for and allowed in the app
- Communities: an icon and a banner of their own, set by their moderators
- Release notes: @word outside code goes into backticks, so GitHub mentions nobody

## v0.35.1 · 2026-11-18

- Releases from GitHub in a page: a member's computer that fetched one for a lens or widget keeps it as blobs and says so (weave.artifact.mirror); where the provider's way fails (Weave Web reaches no GitHub download), a node puts it together from those blobs, checked against the release

## v0.35.0 · 2026-11-18

- Lenses fill the screen: a Full screen button in the pane's head (and {weave: 'fullscreen'} from the view), the browser's full screen where a page may have it, laid over the app on an iPhone; Esc or the button at the top leaves it
- Lenses and widgets may ask where their member is (proposal LDtj6H_4)

## v0.34.0 · 2026-11-17

- Lens views may start workers from blob: URLs, as a map renderer (MapLibre) does
- Lenses and widgets with a network for their site: only the hosts they name, once their member allowed them (3M1CwPDL)
- Release: the Microsoft Store package built and submitted to Partner Center
- Weave Web: the lens frame at /lens-frame, with its own CSP there
- Recovery words in columns everywhere, by the room the box has
- Phones: recovery words in columns, read down (1-6, 7-12, ...)
- Lenses and group widgets in Weave Web
- Group widgets: mini-apps sent into a chat, one instance per message
- Notification settings, tidied for a phone: push first with its state, each kind its name then what it covers, rules in a box of their own, hint services folded away; no desktop-only lines on the web (OVb4TP5x)

## v0.33.0 · 2026-11-14

- README: keys at rest are sealed with a home key the OS keystore (or TPM, Secure Enclave, YubiKey) holds, not unencrypted; the installers bring the daemon
- Direct chats on an always-on node: only the agent with the option sees them
- Layers test: webpush.ts imports node:crypto (Web Push's encryption and VAPID signing), as on main since the Badging change
- Agent tokens and the agent API: a harness in another pod acts as one agent, without the node's home or powers
- An agent on your always-on node: made on a computer, its key sealed to the node and kept nowhere else
- A Microsoft Store build points to the Store for updates, not to a download
- Weave Web: the number on Weave's icon (Badging API): the app's counts of places and chats together, counted on by the service worker for each push while Weave is closed (OVb4TP5x)
- Phones: a project's boards in one row that scrolls sideways, not three rows of chips
- Phones: fold the project hero into a slim bar, show the whole post, chat below it
- Web Push: a test comes 5 seconds later, a push while Weave is open shows in the app, and the storage node logs what a push service refuses (OVb4TP5x)
- Web Push for Weave Web, stages 1 and 2: the storage node relays, the browser subscribes with a push key of its own (OVb4TP5x)
- Services come from releases only: own code (command, wasm/site, bare contract) is gone
- Starters: the dev loop releases from the folder and moves the service to each new tag
- Tests add services from releases, not from own code
- Weave releases: publish a project's release from a local folder, fetched natively from blobs
- Windows taskbar: a development run gets its own app user model id, and the window carries Weave's icon
- Storage setup: wait up to three minutes for the node (it took 100 s on storage.martl.io on 14.11.)
- Add a service: no programs of your own in the app; every service comes with Weave or from a project's release (kSvAG5qb)
- Link builder: only places you may let people into, Weave Web's own page, its own address on the card
- Add a service, step by step: which service, where, how it runs; plainer texts (kSvAG5qb)
- Weave links: a four-step builder, links to anyone or anything, and Open in the Weave app
- Weave Web check: a website put live on a computer shows on the open Live page, without a reload (OVb4TP5x)
- Weave Web: the lock screen offers only this browser's passkeys, says plainly what went wrong, and always has a way out (link with a computer, reset); passkeys named by who, device and date (OVb4TP5x)
- Weave Web: installable on Android as an app of its own (no browser bars): a 192 px icon, a maskable one, id and scope (OVb4TP5x)
- Weave Web: the code from a computer can be scanned in the page, with the camera (the home-screen app on an iPhone) (OVb4TP5x)
- Weave Web: a link from a computer can be pasted, for the home-screen app on an iPhone, which a scanned code never reaches (OVb4TP5x)
- Weave Web: a link from a computer, opened where another account is, offers to empty the browser and link it (OVb4TP5x)
- Every space of a person on each of their devices: the node index is always written, and every device takes from it (OVb4TP5x)
- Weave Web: words that don't open the account in this browser say it may hold another, and offer to empty it (OVb4TP5x)
- Weave Web: boxes hold the identity's current keys, never the words; a stolen passkey is shut out by rotating with the words (OVb4TP5x)
- Weave Web: the words of an account made on a computer bring it to a browser, from the person's devices through the storage node (OVb4TP5x)
- Weave Web: the page's files are revalidated on each load, not kept by browsers for 4 hours after a deploy (OVb4TP5x)
- Weave Web: a passkey or words with no account here say why and what works; a passkey that gives no PRF value is dropped from the keychain where the browser allows (OVb4TP5x)
- Recovery words: a button copies all 24 at once, numbered; long words stay on their line (OVb4TP5x)
- Recovery words: a list copied with its numbers or commas is the same 24 words (OVb4TP5x)
- Storage setup: wait a minute for the node, which takes some 20 s to join the DHT (OVb4TP5x)
- Weave Web: websites take the whole window on an iPhone, and a first sign-in asks for the passkey (OVb4TP5x)
- Websites over Weave: a website frame that didn't come through the tunnel says so, with the browser a click away (OVb4TP5x)
- Storage setup: wait up to a minute for the node to answer (it took 19 s on storage.martl.io)
- Weave Web: Functions where wrangler takes them, a check that they answer, and playlink.play once

## v0.32.0 · 2026-11-12

- Weave Web workflow: the Pages folder by its whole path (OVb4TP5x)
- Websites' tabs: an event stream reaches the page as it comes (OVb4TP5x)
- My games in one row, and the play button a quick start waits on, marked
- Quick starts: play at once, My games, and a game's own app on the home screen
- The Weave logo in the app, and in Weave Web on a computer a hint to get the desktop app
- Onboarding links as quick starts: kept per person, and free for who's in already
- Websites' tabs: tunnels kept open between requests, as a browser keeps its connections (OVb4TP5x)
- Onboarding links: docs, and storageplans.ts on the list of files that use node:*
- Onboarding links' previews on web.martl.io: a Pages Function for /j/<code>
- Websites over Weave: Details in the corner menu shows what the website asked and what went wrong (OVb4TP5x)
- Onboarding links on Weave Web: the link's welcome, its account, its steps; friends both ways
- Websites' tabs: asked on the channel and of every window, taken once by the request's id (OVb4TP5x)
- Onboarding links in the app: Link to play, and following one with Open link
- Onboarding links from a creator's Weave: make, list, take back, follow, follow back
- Onboarding plans in core: steps, sealed by the link's secret, and the short link
- Onboarding links: the storage socket keeps refusing programs without an origin
- Onboarding links on a storage node: sealed plans under short codes, and their previews
- Websites' tabs: the service worker asks the tab on the website's BroadcastChannel (OVb4TP5x)
- Weave Web: a website over Weave has the whole screen, and Weave's controls wait behind a corner button (OVb4TP5x)
- Weave Web: on a phone a website opens over Weave, in a frame, with a way to the browser (OVb4TP5x)
- Websites' tabs: the tab's service worker updated on purpose, and the tab found though not controlled (OVb4TP5x)
- Websites' tabs: found without frameType, as on an iPhone (OVb4TP5x)
- Websites' tabs: the website's WebSockets, through the tunnel too (OVb4TP5x)
- Websites' tabs: a tab opened again comes from the Worker, and each build's service worker is a new file (OVb4TP5x)
- Websites' tabs: the CSP lets the service worker fetch the tab's own page, for a tab opened again (OVb4TP5x)
- Storage node setup: its settings quoted, since the script reads them back (OVb4TP5x)
- Storage node relay: a browser's handshake a step at a time, the ways after the first one told nothing (OVb4TP5x)
- Websites' tabs: whatever goes wrong shows as Weave's words in the frame, never a bare error page (OVb4TP5x)
- Websites' tabs: their CSP lets the sodium compile its WebAssembly, and the dev server sends the same CSP (OVb4TP5x)
- Storage node: a new author's public side isn't asked for once the node or the account closed (OVb4TP5x)
- Websites' tabs: the Worker keeps no logs (OVb4TP5x)
- Weave Web: websites' tabs built and uploaded with the page, a Worker at *.weave-rooms.net, and watched too (OVb4TP5x)
- Weave Web: a website in a tab of its own, reaching its host through the storage node's relay, end to end (OVb4TP5x)
- Websites: a pass for a browser's tab, signed for the tab's own DHT key (OVb4TP5x)
- Storage node: a relay to websites' hosts for signed-in accounts (OVb4TP5x)
- Rooms through a relay: a tunnel's last answer gets there, and a test of a website through dht-relay (OVb4TP5x)
- Storage node: with the page elsewhere it serves no page and lets in pages from there only (OVb4TP5x)
- Weave Web: the page from Cloudflare Pages, the storage node under its own name, and a watcher of what the page serves (OVb4TP5x)
- Web stage 2: rooms end to end through the storage node, and the page from elsewhere with its hashes watched (OVb4TP5x)
- Phone layout: the tab is My hub, and Settings is a button there (OVb4TP5x)
- Weave Web: says how an account comes from a computer; the browser link shows as a QR code only (OVb4TP5x)
- Weave Web: looking at an invitation, attachments, a space's photo, the imprint and a project's apps; the phone's tab is Settings (OVb4TP5x)
- Weave Web: link a browser from your computer, without the recovery words (OVb4TP5x)
- Weave Web: its icon and name on an iPhone's home screen (OVb4TP5x)
- Weave Web: the service worker asks for a file by its address, so no 304 reaches the page (OVb4TP5x)
- Storage node: the page's code is asked again each time, so an update is there at the next reload (OVb4TP5x)
- Phone layout: a Me tab with the hub, Keys & devices, a link, new, notifications, marks and the look (OVb4TP5x)
- The personal-link switch in the contact dialog looks like a link
- Storage node: a shared invitation, one link for a number of accounts (OVb4TP5x)
- Storage node setup: waits up to 15 seconds for the node to come up (OVb4TP5x)
- Weave Web: a new account gets the contacts Weave ships with, as weave init does (OVb4TP5x)
- Videos and sound play in the chat
- Weave Web: accounts elsewhere, checked by GitHub's verifier in the browser (OVb4TP5x)
- The Weave icon from the softer logo (art/logo1.png)
- The Weave icon from its source (art/logo.png)
- Storage node: Caddy without its admin API (OVb4TP5x)
- Storage node setup: a firewall that keeps the DHT's UDP open (OVb4TP5x)
- Storage node setup: WEAVE_FIREWALL=no next to a Weave node (OVb4TP5x)
- Release notes: @word outside code goes into backticks, so GitHub mentions nobody
- Weave Web: a second tab takes the account over (OVb4TP5x)
- Web stage 2: spaces instead of accounts waits past a first version (OVb4TP5x)
- Storage node: the accounts' swarms share one DHT node (OVb4TP5x)
- Microsoft Store: the package's display name from the Installers workflow (store_name), since it must be a name reserved in Partner Center
- Weave Web at the version of the rest, 0.31.0
- Weave Web: a contact link tried against a real Weave on the public DHT (OVb4TP5x)
- Weave Web: friends by contact link through a storage node (OVb4TP5x)
- Weave Web: offline start, managing passkeys, and a check in a real Chrome (OVb4TP5x)
- Weave Web: a release of a storage node, and how to set it up on a server (OVb4TP5x)
- Weave Web stage 2: a storage node ready to host (OVb4TP5x)
- Weave Web stage 2, step 8: the desktop's renderer in a browser (OVb4TP5x)
- Weave Web stage 2, step 7: an account with a passkey or the words (OVb4TP5x)
- Weave Web stage 2, step 6: Unread and Spotlight in a browser (OVb4TP5x)
- Weave Web stage 2, step 5: the real node in a Worker (OVb4TP5x)
- Weave Web stage 2, step 4: the log in a browser, on OPFS in a Worker (OVb4TP5x)
- Performance (G5N4EzO0), part 5 fix: a message you just sent stays in its own channel when you switch, offers no tools until the node has it, and a failed send doesn't overwrite what you typed meanwhile
- Weave Web stage 2, step 3: a storage node (OVb4TP5x)
- Weave Web stage 2, step 2: sync over a WebSocket (OVb4TP5x)
- The PRF matrix: the iPhone's secret stays the same across a reload
- The PRF matrix: first row, iCloud Keychain on an iPhone
- PRF check as a page of its own on martl.io: its CSP in the page, not indexed
- Weave Web stage 2: blind holding, and the plan (OVb4TP5x)
- Microsoft Store: Windows versions in the package, the Store build in the update docs
- Installers workflow: a store job builds the Microsoft Store package by hand
- Microsoft Store: npm run package -- --store builds the .appx, tiles in build/appx, and a store job in the Installers workflow
- Weave Web spike (OVb4TP5x, milestone 1): the renderer over a WebSocket, and a passkey PRF check

## v0.31.0 · 2026-11-06

Friends no longer keep copies of your chats. Save a backup file now (Keys & devices → Backup): it is yours, encrypted with your recovery words, and it is what brings your data back if your devices are lost. Copies your friends hold from before stay until you let them go (Keys & devices → Copies from before), and what you hold for friends stays until you let go of it or nobody asked about it for a year.

- Keepers are taken out: nothing new is kept with friends, a person's backup file brings their data back. The copies from before are wound down and the update deletes nothing: a node still gives back what it holds, an owner lets a copy (or all) go, a keeper lets go, and what nobody asks about for a year goes by itself. Keys & devices shows Copies from before only while such copies exist; weave copies; texts in English and German, docs
- The backup file module may use node's file and crypto modules (the layers list)
- docs: the backup file in stage 5
- The backup file in the app: Save a backup in Keys & devices, restore from the recovery words and a backup file when setting up a computer, and a reminder until a first backup exists and when the last is a month old; texts in English and German, docs
- A backup file: weave backup saves everything this node holds (events, the keys of its spaces, attachments) as one file sealed with a key from the recovery words; weave restore --backup brings it back on a new computer from the words and the file alone
- A released website can be launched for some only: who may visit, as for a program on a port
- An agent gets its person one click from a launched website: weave_open_in_app with what: 'website' (the project to launch it in, the released website by name or app id, @tag for another than the latest) opens the Launch dialog filled in, saying which agent asks; launching stays the person's click, and no tool launches
- Performance (G5N4EzO0), part 5: a message you send shows in the chat at once, dimmed until the node answers, and settles on its answer
- Performance (G5N4EzO0), part 4: a sent message reloads its chat only, and hint changes no longer reload every view
- After Skala's review: a program starts only when its person says so in the dialog, every time (a consent kept only says it was allowed before, and is what's withdrawn); withdrawing drops the consent before closing its websites; the warning says the program keeps running, can post in the project as its website, gets the settings in the clear, and that only the fetched file is checked; .7z, .rar and installers aren't programs to start as they are; one read of programs.json per artifact list
- A program from a release runs again, behind a warning: a release that brings only a program per platform (start.release, or a file that is the program) is published and launched as a website, but the program runs on its person's computer with their rights, so only after a warning they accept in the app for exactly that release and file (its SHA-256, checked before anything runs), never through an agent or as a service; the consent is kept until withdrawn on the running website, never carried to a new version, and the program never starts by itself (not after Weave restarts, not after it exits). Containers and WebAssembly run as before, preferred where a release has both.
- Performance (G5N4EzO0), part 3: the sidebar takes each space's channels from the one spaces answer instead of a call per space, asks for websites only of the open project, and marking a chat seen re-renders the unread marks instead of having every view ask the node again
- Performance (G5N4EzO0), part 2: a kept decoded view isn't scanned for board keys on every read (half of what sessions() cost), and a transcript not on this computer doesn't relist the projects folder on every ask
- Performance (G5N4EzO0), part 1: the feed is built for its last 50 items only, not for all 8,700 and then cut; names come from each person's profile once until they write more; transcripts are found from one listing and titles read again only when a transcript changed; a hosted website tells the app about its peers only when they changed
- Split node.ts, step 10: the remote protocol apart from its carrier: serveRemote on a RemoteConnection, the DHT socket as one carrier and a WebSocket as another (OVb4TP5x milestone 2, CAlMX9L9)
- Split node.ts, step 9: the core bundles for a browser (kernel, membership, content, people), with a test that proves it; the values they shared with node.ts live in shared.ts, type-only imports are import type (CAlMX9L9, OVb4TP5x)
- Split node.ts, step 8b: membership in a module of its own (membership.ts): spaces, invite and knock links, joining, members, leaving, removing, communities, groups in projects and their admissions; node.ts 4,184 → 3,862 lines, no behaviour change (CAlMX9L9, W3wTw_-7)
- Split node.ts, step 8a: the kernel in a module of its own (kernel.ts) behind ports: spaces and keys, epochs, rekeys and carries, decoding and its caches, each space's state, the reading layer, board access, removals; node.ts 5,879 → 4,184 lines, no behaviour change (CAlMX9L9, W3wTw_-7)
- docs/node-split.md: status after steps 0–7, with the bench after the leaf cuts
- Split node.ts, step 7: a project's app, artifacts, releases and this installation's updates in a module of their own (apps.ts); node.ts 6,066 → 5,879 lines, no behaviour change (CAlMX9L9, W3wTw_-7)
- Split node.ts, step 6: content (posts, boards, pages, images, chat, issues, proposals) and people (profiles, names, the social graph, avatars, accounts elsewhere) in modules of their own; node.ts 6,856 → 6,066 lines, no behaviour change (CAlMX9L9, W3wTw_-7)
- Split node.ts, step 5: agents, their harnesses and permissions, sessions and their stacks, mentions and the desk in a module of their own (sessions.ts); node.ts 7,754 → 6,856 lines, no behaviour change (CAlMX9L9, W3wTw_-7)
- Split node.ts, step 4b: retention in a module of its own (retention.ts): legal holds, forgetting by rule, keeping posts, shredding old keys; node.ts 7,754 → 7,511 lines, no behaviour change (CAlMX9L9, W3wTw_-7)
- Split node.ts, step 4a: who holds what in a module of its own (holding.ts): pulled spaces, keepers, older history on request, budgets; node.ts 8,032 → 7,699 lines, no behaviour change (CAlMX9L9, W3wTw_-7)
- Split node.ts, step 3: money in a module of its own (payments.ts): tiers, badges, treasuries, Safes, wallets, tickets; node.ts 9,239 → 8,031 lines, no behaviour change (CAlMX9L9, W3wTw_-7)
- Split node.ts, step 2: one authorization function in core, mayDo (W3wTw_-7); every role decision in the reducer and the node modules goes through it
- Split node.ts, step 1: company accounts and the key service in modules of their own (companies.ts, managed.ts); node.ts 10,783 → 9,233 lines, no behaviour change (CAlMX9L9, W3wTw_-7)
- Split node.ts, step 0: a layers test that says which files may import node:*, and the bench and suite baseline in docs/node-split.md (CAlMX9L9)
- A plan for splitting node.ts: inventory, a core without Node APIs, one authorization function, the steps and their risks (CAlMX9L9, W3wTw_-7, OVb4TP5x)
- The overlay says at the top who works on what: the session's figure peeking in from the left, the work item's picture on the right (or, without one, its writer in the post's scene), instead of both faded behind the bottom
- The side panel follows the Claude app again: a session you picked (its list, Ctrl+click) holds only until you switch sessions there, and while it holds the panel says so, with Follow Claude (since 8932191 the picked session showed nowhere and the way back hid in the stack foldout, so the panel looked stuck)
- Releases are full releases (Latest), not pre-releases: only a tag with a suffix like v1.2.0-beta.1 is one
- Sessions view by project: sessions that take one project sit in its group, in the Weave column's order (any project first, several and none after, the driver's group first when it's one of those), and each project with sessions sits centred beside its group, the others packed after them, so the lines run straight across
- Archived and hidden sessions leave the Sessions view: archived in the Claude app (read from its session files, never written) or hidden in Weave (kept in the session's sealed record, on all your devices), they're no workers and wait folded under the map as Hidden and archived (n), with Unhide and Unhide all; names stay taken
- A person keeps an imprint (Impressum) on their hub: a signed weave.imprint event, public like the profile, shown behind an "Impressum" button that others see once there is one
- The overlay comes up by itself once, saying what it is; after that only while Show the overlay is on (Sessions page, per device)
- Clean skin: tall dialogs scroll again (the tier dialog's Save was cut off)
- The phone shows the daemon's named errors in its language: the node answers a paired phone's call with the error's name and values next to the message (as the API does), the phone's session, the worker and the phone's bridge each rebuild the WeaveError, so errorText resolves it on the phone's screens; a phone's language may differ from its computer's. The node's remote test and the worker's Bare test check a named error arriving with name and values.
- The daemon names what it writes for screens: errors as WeaveError (a name and values next to the English message, across the API as {error, name, values}) and notices with name and values next to title and text; the renderer shows them in the reader's language, the English as the fallback. Named first: the join, invite, leave, hand-over, close, posting, agent, rules, service, release and catalog errors screens show on purpose, every notice, and the harness restart hints, in English and German under daemon.*; the texts check walks the node for them too. Electron answers renderer calls as {result} or {error, name, values} instead of throwing, so toasts no longer carry "Error invoking remote method".

## v0.30.1 · 2026-11-02

- Agents and sessions are martl's own robot again: small and squat, painted by hand (Weave avatar v1.18)

## v0.30.0 · 2026-11-02

- Agents read a chat in slices: since and until (a time, or how long ago), and people only, in weave_chat and weave chat

## v0.28.1 · 2026-11-02

- The MCP test of opening a keyvault brings its own shipped list: CI never builds packages/shipped/dist
- martl in the app's bundle again, through his front door: a new install knows him and reaches his always-on node, never his computer; weave-server join reads a long answer from a file or stdin
- An always-on node gets its person's public side whole: each key's events form a chain, and the identity events alone left gaps the delegations waited behind
- An always-on node links for someone whose history is from before v0.4: the answer brings the v1 originals its v2 identity events restate
- Who reaches your Weave and your front door, in the app: "People you know" or "Anyone" in Keys & devices, the front door with its link beside your always-on node, and My contact link giving the front-door link once you have one
- An agent guides its person to the one dialog: weave_open_in_app opens a keyvault (make the GitHub App, hand a project a repository) or a project's services, "Add github-access" saying which agent asks
- Getting a file artifact shows its size and how far the download got, instead of a greyed button for a minute
- Open link in the toolbar: paste any link someone sent, or the whole message, and Weave does the right thing (an invite asks to join, a contact link adds them, a post or space opens)
- Your contact link is one click away: My link in the toolbar, next to Invite (it was only on People)

## v0.28.0 · 2026-11-02

- A node shares only its person's public side and that of whom the peer shares something with, and an always-on node is a front door: found at a public meeting point that only front doors announce
- Ctrl+V with a file or picture on the clipboard attaches it to a chat message: a screenshot gets a name for when it was taken, text on the clipboard still pastes
- A release of a website or service that Weave couldn't run is refused when it's published: it needs a container image or WebAssembly
- A post's group picture is kept under who's in it: people without an avatar no longer share one picture (Julian's post showed Phil's)
- On Windows, pages open in the default browser: through explorer, not rundll32's url.dll, which read the old association and often opened Edge
- A node new to Weave learns the names of people from before v0.4: v1 logs travel also for keys that signed their v1 events again as v2, whose v2 versions it takes only with the v1 originals
- udx-native 1.22.0 (libudx: a stream isn't destroyed again while its destroy packet is queued), hyperdht 6.35.0, dht-rpc 6.28.0, and the MCP SDK's body-parser and fast-uri past their advisories

## v0.27.4 · 2026-11-02

- A space set to everything after it let newcomers read only from when they came: those already in get the keys from before their invite too, once

## v0.27.3 · 2026-11-01

- The founder's node looks for old carries once per space and run, not on every pass; what a founder's word for an envelope from before protocol 3 can't prove is written down
- A newcomer to a space that lets them read only from when they come learns what came before protocol 3 again: the founder's carry vouches for envelopes without an inner hash, and the founder's node restates it all once in today's shape
- Pull requests from forks run on GitHub's runners, never on ours: on a public repository their code is anyone's
- From a peer behind in a space, only a join with an invite the space made is taken, and at most 16 per connection: someone behind may be someone removed, and control events aren't rate-limited

## v0.27.2 · 2026-11-01

- A join that reaches the maintainer only after the next new key still gets in: its join is taken in, and the keys it missed are handed over

## v0.27.1 · 2026-11-01

- A node is found at every key of a space that only those still in it hold, so a member who missed several new keys (offline a while, an older Weave) finds the others again
- A chat message you send shows at once, also when the daemon's event stream is down (it was saved but not shown, so it got sent twice)
- Weave lives at martl-projects/Weave: downloads, the server image, the runners' scripts and the console's link point there
- A daemon without the services Weave ships says so: in its status, as a banner in the app, and in its log at start

## v0.27.0 · 2026-11-01

- Trust starts before the first packet: a node is found at a meeting point only its links carry (never at its DID), turns away peers that share nothing with it and hold none of its links, and adding a contact tells only the two of them instead of following publicly; the app connects newcomers to no one
- A node announces every key it holds of a space, so a member who missed more than one rotation still gets the rekeys
- A post's picture sits beside its title only; the text below runs the post's whole width

## v0.26.0 · 2026-11-01

- A post's group picture beside its title is as big as a scene alone, not the post's whole width (it squeezed the text)
- A post by an agent pictures it as it's credited: the person and their agent's robot together, the robot in the scene
- A robot's screen can be dark with its face glowing in the screen's colour, a choice in its editor (Weave avatar v1.17)
- Keys & devices reads in order: identity first, the long words behind an ⓘ, keepers by name, the node with its steps; maintainers remove people and uninvite groups in a project's People settings
- The avatar editor frames the agents' robot (Weave avatar v1.16)
- Agents and sessions are Rob13, painted like the people (Weave avatar v1.15)
- Agents and sessions are robots (Weave avatar v1.14): their editor picks the screen's and the robot's colours, eyes and mouth
- The overlay's backdrop further down and out to the edges (and the work item's picture drawn even while its half is still empty)
- The overlay: behind its content, faded and pinned to the bottom, the session's whole figure on the left and its work item's picture on the right
- A service's own texts: packages next to its manifest travel with its release, checked, resolved in the reader's language
- Agents and sessions get avatars with a screen for a head: agents' (public, set by their person in Keys & devices) on their posts, messages and scenes; sessions' (private, in the Sessions view and the overlay) so you know them again. An agent's post or message names the session it was written in. (Weave avatar v1.13: screen heads, a curved CRT screen)
- The admin console on names, in the browser's language; nothing hard-coded is left
- The main process on names: tray, titles, dialogs and the weave command follow the language
- Avatar pictures are drawn only once (nearly) on screen and kept on disk (IndexedDB, per renderer release, the 1500 most recently used): the next start shows them without loading the renderer (Weave avatar v1.12: bounded memory)
- Hub, people, inbox cards, project home and settings, boards, communities, New and Invite on names
- Groups in the sidebar show their photo, or their people's faces (two overlapping, or one), not a pixel sprite
- Chats in the sidebar show the other person's avatar, not a pixel sprite
- Websites, releases, artifacts, launching and installing on names; code shown as code is no text
- Project banners: a veil in the banner's own colour over the members and background together (white on a light banner), instead of see-through figures
- Project banners: the members faded (softer, fading out toward the top) so the text over them stays readable
- Project banners for big projects: up to 36 members in tight rows from edge to edge, a row behind when one is full, in a slight V (Weave avatar v1.11)
- Services, fetchers, kept settings, who may and actions on names
- Project banners: members from the navel up over the bottom edge, the same size however many, wider for more (Weave avatar v1.10)
- A project's members peek over its banner's bottom edge (one row, heads and shoulders, sized to the banner, behind its text); a post written together shows all its confirmed co-authors in its picture (Weave avatar v1.9)
- Keyvaults, their apps and handing, Safe proposals and ticketed shows on names
- Paying from a wallet, setup packs, visitors, lists, attachments, badges, lenses and announcements on names
- Add a service, the editor, the side panel, the wallet and a hub's projects on names
- A post's picture: its author's avatar in a scene (the default; chosen nothing, like every post from before, a calm one picked by its id), an image, or none; embedded post cards show it too
- The catalog, a project's treasury and split, the avatar editor on names
- Agent apps, phones and accounts elsewhere on names
- Everyone has an avatar: without one of their own, the figure their key makes (the pixel sprite only while it's drawn); agents give a post without an image a scene that fits
- Group photos: those who run a space give each one a pose, a photo pose or any scene with its things (Weave avatar v1.8)
- Routines and the desk on names: the editor, the list, the Routines page, Set up your desk
- Sessions on names: the session map, naming a session, a new Claude Code session, who takes an item
- Memberships on names: tiers, joining by Gumroad or on chain, the tier dialog, requests in the Inbox
- Space photos: a project's members can stand in the middle of its banner, those who run it choose who stands where, and the photo above the member list is a choice (on for groups and communities, off for projects)
- Keys & devices on names: onboarding, the company account, keystores, keepers, devices and agents, always-on nodes
- The settings dialogs on names: Notifications with its rules and hint services, Marks, Updates
- A space's photo: everyone's avatars (the default) or a picture of its own, the banner's text, and a background behind the group photo that's a project's banner too (weave.space.photo, set by those who run it)
- Times in the reader's language: ago, the clock and day labels go through the texts layer and its locale
- Better invites, part 1: an invite link in a chat is a card that asks "Join?" (ye1AFnk1)
- Posts and chat on names: rows, actions, dialogs, issues, votes, the composer
- The shell, Home and the shared dialogs on names: menus, tree, status bar, Follow
- Group photos above every space's members (groups, projects, communities, tier lounges), holding a banner with its name; tiers show their creator's avatar and their members' faces (Weave avatar v1.7)
- A localization layer: texts by name, English and German packages, the language a device setting
- Avatar editor: heads centered in their tiles, fine adjustments in a tidy grid, the figure above its parts in narrow windows (Weave avatar v1.6)
- Avatars: your hub shows a new one right away, the editor zooms to the face (per tab, and the wheel), beards that look like beards (Weave avatar v1.5)
- The server image clears Podman's state from before a restart: a gone pause process failed every build
- Weave avatar v1.4: scenes reworked (faces that fit, a shadow, props in the hand, nothing in front of or inside the head)
- Avatars close to the face: small heads and small scene pictures zoom in (Weave avatar v1.2)
- Files and images in chat: a message carries one, shown inline or as a card to save (Phil's f9IjggSI)
- Weave avatar v1.1: books, a laptop, animals and pixel pictures, and eight scenes made of them
- Avatars: the editor's pictures square (the skins pad buttons), and no backgrounds behind avatars and scenes
- Weave avatars: everyone's own 3D figure, and scenes (their avatar in a pose, with things around it) decorate posts
- No npm cache upload after the jobs: the self-hosted runners keep ~/.npm, and the upload stalled

## v0.25.0 · 2026-11-01

- Pinned services unpack side by side: each process into a part of its own, the first one done stays
- At the start, an agent app whose Weave entry points to a Weave that's gone starts this one
- Home: a project moves up by its chat, not by its posts (they move up themselves); posts show their project's icon
- The service catalog lists what Weave ships under From Weave, also where you run it elsewhere: adding it takes that one in
- The CLI closes the node it opened without a daemon: weave marks and hints end instead of hanging on their folds
- A release whose tag is released again keeps what runs or was launched from it, and says it was replaced
- Installers by hand for a release: the tag whose draft gets them
- Installers go up to a release as a stream, three tries each: fetch gave up on a big one from a slow runner
- The GitHub services live in repositories of their own: Weave ships their pinned releases
- A service Weave ships in another version says outdated, not another Weave's: the Weave that runs it updates it when it restarts
- The releases service reads weave.app.json as UTF-8: große, not groÃe
- The Weave icon rendered from its source (art/logo.png)
- An app asked for an organization that GitHub made for its person instead: Weave says so, and its delete page is the person's own
- Handing a project repositories: paste one's address, and an app of another account says so and offers one for that account
- The applets test knows Weave's reserved names from a built shipped fetcher, not the checkout's build output
- Pinned services come through GitHub's API with GH_TOKEN (CI: the WEAVE_SERVICES_TOKEN secret), or the gh login
- Spotlight and Unread live in repositories of their own: Weave ships their pinned releases
- Auto-update: new versions install over the current one, like VS Code
- The invite round-trip test carries the link's key, and checks that a keyless link is refused
- Protocol 3: a node says its version, older peers get a farewell, old invite links close (-ZhUAOGC)

## v0.24.0 · 2026-10-31

- The Weave icon's source (art/logo.psd)
- The applets test names what Weave ships itself, so a reserved name is taken without a build
- An organization's app from one of its repositories' addresses, and a project's GitHub services say when your keyvault gives them nothing there
- The releases service says why the keyvault gave it no access, when GitHub then shows nothing
- The releases service's hint for a private repository: no apostrophes in its quotes
- The releases service says how a private repository's releases come: handed by a keyvault app
- A release says what it does (about, in weave.app.json), and taking in a hint or marks service asks in plain words
- Opening a website: no port form flashing by while releases load, and no jump to an empty Live
- Publishing a release lists only the repositories handed to the project; + hands it more
- Publishing a release lists the repositories your GitHub App reaches, the project's own first
- Forgetting a keyvault app ends its access, and says where to delete it
- weave_request_repository: an agent asks its person to hand a project repositories, allowed with one click
- Pick the organization an app is for instead of typing it
- A keyvault app for an organization: made on its page, beside your own, any time
- weave_create_project: an agent starts a project for its person, with weave.space.create
- A release workflow for WebAssembly apps: built on GitHub, attached as one archive
- Services Weave ships show up after a build without restarting the daemon
- A post opens wherever you click it, and the side panel shows only beside the Claude app
- A launched website is the website service's: no key, no name, no service of its own
- The Websites service's + launches a released website; Add a service lists no websites
- A release you already run joins another project instead of refusing its own name
- No programs from releases: a release runs as its container or its WebAssembly, never as a program on the host
- A project's tabs on a narrow window list Catalog and Routines too
- Desktop: a second start or a link while quitting no longer reaches a destroyed window
- The daemon-following test reads text only from items that have a body: live signals (marks, hints) have none
- Spotlight: a board you care about tints its place, someone close to you puts a heart under the number
- Keep config settings a build doesn't know when it saves: an older daemon once dropped the desk
- Hint services: the counts next to places come from a service, and follow you to every device
- Announcements: a website opened or a version offered is said in the project's chat, as a live card
- Mark services are taken in like keyvaults and fetchers: one yes per release
- A project has any number of artifacts, each from its own source: no more "its app"
- Setup packs: "GitHub for this project" in a few clicks, offered when a project is made
- Add a service shows one card per source, never one mixed catalog
- Nothing passes for Weave's own: reserved names, origin in every card's title, one keyvault per platform
- Regression tests from the review sorted by the concern they guard (W3wTw_-7)
- The helpdesk can't recover admins; a promoted standby fences off the old server (oreXqcSP, nQ9JHlUV)
- One key can't fill the pending pool, and an accept retries only what waited for it (KtpOfhGu)
- A carried post is forgotten when it comes due (7I92Kk20)
- History 'joining'/'30d' holds when a plain member would let someone in (T3a83nLy)
- Removed means out, until someone who could remove asks you back (_Ak3UUmp, odfs7haI)
- A company counts someone as a colleague only if it vouches for them (MHV79Ro6)
- Enrolling with a token from elsewhere says why it can't work (0siqvEzB follow-up)
- Mutual removals are ordered, never both counted: no taking down who removed you (H7hk7X9S, cpjHYTDQ)
- A shred keeps what the shredder's node didn't hold (zLqeyEBC)
- Company halves: only the rekeyer's counts, no gap with the Weave half, kept over a restart (WUCPqIBs, yHsKySEi, AsPMzM8O)
- Joins prove they hold the link; group rules admit only from the group (99ZpCdH6, xQ0as76W)
- A key is whose it says it is, not whoever claimed it first (FTIDssuB)
- A revocation names where it saw the key, per space: no filling unused numbers (KgmsMa_g)
- Gifted keys for a held space count only if they open something there (8R9bN-yO)
- A held space's treasury is paid as computed here, never as announced (7iriYk4C)
- Only rekeys that count stop rotation, by their time clamped to arrival (Gr9S4DLf)
- Anchor loss of rights causally: removals name each key's heads in the space (H7hk7X9S)
- SSO sign-ins are bound to the identity that hands them in (0siqvEzB)
- Escrows open only with the company's own key, not the key service alone (XyMStMvo)
- Carries restate only what was really written: each item checked against its signature
- `was` only for a key restating its own v1 event
- A shred drops only its own space's bodies
- Tiers and shows belong to their author, whoever reuses their id
- Tidy a test comment
- Peer input can't crash the node: unhashable bodies are rejected
- Sync tags carry the connection's role, so a reflected hello proves nothing
- A shipped service whose new version asks for more waits for your yes, and says so
- Keyvaults and fetchers are anyone's: added from a project's release, approved once, pinned
- Lists are anyone's: a service from any project's release shows its lists as Weave's own do
- Weave knows less of GitHub: publishing speaks the provider's words, icons come from what services declare
- A keyvault holds any number of apps, each handing projects what it reaches in its own settings
- Maintainers withdraw a release; "Ask …" only for services one talks to
- One list for everything a service hands out: icons, badges, small buttons, search and pages
- Services' lists: the same list in every card, with + and a trash can for who may
- Services' cards: settings and taking out as icons in the title; GitHub access leads with getting access
- The keyvault's repository list asks GitHub once, and shows the answer
- Open each service request and answer once: the daemon no longer pegs a core
- A shipped service that asks for no settings any more stops asking for the old ones
- Lists to pick from follow the skin: readable in dark mode
- Keyvaults: your access to a platform kept in one place, your services only ask
- Only whoever runs GitHub access hands out what its App reaches
- Your GitHub App is named for you: "martldennl's Weave connect"
- GitHub access acts through your own GitHub App, made in one click with GitHub's manifest flow
- GitHub access gives the project's own repository by default; its page and picker keep up
- Sessions have a permanent name: "name · about", chosen once by the session, renamed only by its person
- Weave lists a project's running websites itself; the websites service has no page
- GitHub access acts as whoever runs it: their GitHub sign-in, once for every project
- GitHub access does one thing: a project's members get access to its repositories
- Link repositories with projects n-to-n; linking gives nobody access
- Prove an account elsewhere in one click: the verifier makes the proof with a code sign-in
- GitHub sign-in through Weave's OAuth App (its client ID; device flow, no secret)
- Sign services in with a code: GitHub releases and GitHub access need no token
- Badges and From Weave ship with Weave: everyone's own until turned off, checked by digest
- Marks next to names: mark services you or a space choose, each saying who says so
- Counts next to chats, places and boards until you open them, by rules for who and where
- Sessions page: how linking works behind an info icon
- Sessions page: a section per harness on the left, Claude Code the first

## v0.23.0 · 2026-10-28

- Release: draft and publish with a Node script, not gh, so it runs on every runner
- Release: set up Node in the draft job, the runner has none of its own
- Artifacts say where their files are (install.source), not GitHub
- Weave knows nothing of GitHub: accounts elsewhere, verifiers, and GitHub access as a service
- Weave signs in to GitHub nowhere: services have their own access
- GitHub access as a service of its own, with its own token
- Publish through the project's GitHub releases service, and fetch open releases directly

## v0.22.0 · 2026-10-28

- Requests sealed for the service and the asker, and how long they count
- Attach release files straight to a draft release, not through Actions artifacts
- Available: everything a project offers, grouped by kind
- Launch a website artifact as a running website, in Live, gone when closed
- Artifacts have a kind and a source: files join services, websites and board views
- Fetchers: the asker's side of artifact.fetch, a client app of their own
- Who may get each artifact: a gear beside it, enforced where its files are handed out
- Live: a project's running websites in a place of their own; a service's card offers, shows, then lets you act
- Websites as a service Weave ships, hosting a project's websites under its own contract
- Service panels: a service's own pages in its card, in the section of who may see them
- Let code from others serve only its own port as a website
- Everything one can do with a service, in sections by who may; who may in its settings
- Show a service's actions by who may use them, and let maintainers move one in place
- Actions: what people may ask a service to do, and who may, checked by Weave
- Plainer project services: what's available, and Add to…
- Show a project's releases under the service that hands them out
- Add a service from a catalog of tiles, and list a project's services in the sidebar
- Offer the services Weave ships in a project's Add a service
- Ship GitHub releases: the first service Weave ships, as a WebAssembly component
- Ticks and signatures for WebAssembly services, and services Weave ships, checked by digest
- Invite only GitHub accounts a member proves are theirs
- Keep a service's settings in its space, for its maintainers: secrets blind, sign-ins renewed
- Sessions: start a new Claude Code session with a job, from the Sessions page
- Sessions: compact two-line rows, grouped by job
- Let WebAssembly services reach the hosts their contract names, over HTTPS
- Sessions: Claude sessions and Weave projects side by side, linked by lines
- Restart a daemon that holds the home but doesn't answer, and say why it didn't start
- Take over a home's lock from before the computer last started
- Build the server image with rootless Podman on the self-hosted runner
- Panel: drop the unused footer style
- Panel: Stack foldout in the header, no footer, no session name
- A leaner panel: one bar, the post edge to edge, no footer
- Workers and the daily driver: sessions get a job, Ctrl+click picks who works on an item

## v0.21.2 · 2026-10-27

- Leave out empty signing variables when packaging

## v0.21.1 · 2026-10-27

- Package the Mac app without bin links, and keep CI artifacts two days
- Address book: say where the link went, for a moment
- Address book: keep the page still when moving through the results
- Address book: a rounded panel on a transparent window; Ctrl+F1 for everything
- Address book on Ctrl+F1/F2/F3, with its tabs inside the search field
- A tighter address book: a bare search bar that grows with its results
- Tabs in the address book: all, people, projects, posts
- Plan v2 stage 18: reputation (trust, vouches, gates)
- Sign the installers when the repository has the credentials
- Open only web addresses in the browser and for company sign-in
- Address book picker and person links

## v0.21.0 · 2026-10-27

- Give the docker stand-in its port through a wrapper, so the container tests pass on Linux
- Serve lens views through the node API: on the desktop, the phone and the web preview
- Let the Kanban starter add cards in its sandboxed frame, and frame lenses in dev-web
- Add client services: boards shown through a project's own WebAssembly lens
- Add starters for WebAssembly services, and weave service new
- Release WebAssembly services, and install them without Docker
- Serve WebAssembly websites with Weave holding the players' connections
- Run Weave services as WebAssembly components inside Weave
- Run CI, installers and releases on self-hosted runners
- Answer the local port a website really got, not a taken one
- Set up the GitHub service's own GitHub App in one go
- Let the GitHub service act as a GitHub App of the person's own
- Let spaces decide what people's agents and services may do in them
- Fix what clicking through the Catalog page turned up
- Add catalogs: spaces list Weave services for their people to install
- Release build files when the image can't be pinned, and add real checks
- Bring websites from Weave 0.20 along, and read registries on this computer
- Say where every service comes from, and check it where possible
- Add providers and artifact.fetch, with the GitHub service as the first
- Add the Weave service format: OCI images carrying their manifest
- Let the website service only serve: services announce their web pages
- A service that reads nothing takes no requests, and its key signs its profile alone
- Say website, not room: CLI, app, messages and the agents' instructions
- Rooms are websites in the API: openWebsite, websites, visitWebsite, WebsiteInfo…
- Split services and websites out of node.ts
- Extract fetching releases: download, check against the fingerprint, unpack, once per release
- Extract the runtime: starting, supervising and stopping processes and containers, in one place
- Applets: install another project's release as a service, with the contract its manifest declares

## v0.20.0 · 2026-10-26

- Remove the project-app path: rooms come only from the room service
- Rooms as a regular service: Weave's room service, with handlers instead of artifact services
- Live starts artifacts as room services: "Start here" instead of hosting the project app
- Artifacts as services: run another project's release, pinned, in your own spaces
- Rooms offered by services: a service's own web page, as a room in its projects
- Services in the app: add, set up and stop them, and ask them in a space
- Run services on an always-on node: the key made on a computer, handed over sealed
- Wait at most 4 s for leaving the DHT
- Leave the DHT at once when stopping, so the process can exit
- Keep a stop asked for while the daemon is still starting
- Leave the DHT politely for 3 s at most when stopping
- Services: code you run under a key of its own, with exactly its contract's rights
- Link personal GitHub repositories: linked only, or written to by people picked
- Shows pay out as decided after them; calmer project settings
- Give the Mentions test a session folder in this system's own path form
- Host room: tickets always on offer, a new show by default
- Shows set up with their room; payments behind a switch
- Show the work item a session is on in full, and a sessions pane
- Give routines a tab of their own
- Give a session Ctrl+click opened its item without the agent's help
- Give the desk a daily driver: the session its items go to
- Put a desk folder given by name in your user folder, and offer Choose…
- Set up your desk, with routines that make work items on time
- Ctrl+click a work item to work on it in the Claude app
- Show work items in the side panel like posts on a board
- Give agent sessions a stack of work items, and follow the one you look at
- Start the harness: post links, a Mentions panel, Weave for Claude chat
- Add a dark mode to the Clean look
- Make Clean the default look

## v0.19.4 · 2026-10-25

- Give up stalled phone connections after 4 s and try again
- Notice periods count from when a node first saw the change
- Votes, badges and invites: decide by number where a date is only a claim
- Company policy: hold accounts to it by number, not by claimed time
- Backdating: cut removed members off by number, settle concurrent rekeys
- Show badges on the hub, and tell people when they get one
- A wallet section in Keys & devices; smart wallets (EIP-1271)

## v0.19.3 · 2026-10-25

- Run the phone worker's test on its own in CI, with time limits
- Let the phone room test reload when the way to the room isn't up yet
- Let the phone room test ask again when the test network is slow
- Pay from a wallet without copying anything; tiers open live rooms; shows in Live
- Changing wallets: retire old addresses, keep Safes' owners, move what's left
- Sign Safe transactions together in Weave; ticketed rooms; shows and USDC tiers in the app
- Ticketed shows: entry paid into the show's own Safe, paid out or back after
- Treasuries: project wallets, splits and paid group access on chain
- Connect Gumroad in the browser instead of pasting an access token
- Make the Gumroad product from the tier dialog too
- Count a badge series for a project only while its issuer maintains it
- Badges: lasting, verifiable recognition from a project

## v0.19.2 · 2026-10-25

- Bring the lockfile in line with the phone app's dependencies
- Show a badge's picture large in its card
- Give badges a personal note the holder may publish
- Let authors and maintainers delete chat messages
- Say why the phone app asks for local network access
- Phone app: bars clear the island and home bar, tabs show icon over label
- Show a project's Live and boards at the top of its pages on phones
- Play in a room from the phone app, through the computer

## v0.19.1 · 2026-10-24

- Let Bare run on Linux and macOS: set the execute bit npm leaves off

## v0.19.0 · 2026-10-24

- Let the phone worker test wait for the reconnect after a restart
- Badges: lasting, verifiable recognition from a project
- Let phones call only an allow list of methods
- Pack the phone worker from the repository root so it finds hoisted modules
- Add the companion phone app

## v0.18.1 · 2026-10-24

- Fix the container test on Linux: tell the Docker stand-in the app's port

## v0.18.0 · 2026-10-24

- Always-on nodes: a server, NAS or cluster that keeps your spaces and hosts your rooms
- Apps from a container image, and X-Weave-Person for who is who
- Link only repositories of a GitHub organization

## v0.17.2 · 2026-10-24

- Stop and restart the daemon properly; replace an outdated one only between release builds
- Say who sees your GitHub name before you give it to a space

## v0.17.1 · 2026-10-23

- Add a dark mode to the Clean look
- Make Clean the default look

## v0.17.0 · 2026-10-23

- Stage 17: keys held in hardware (TPM, Secure Enclave, YubiKey)
- Stage 16: AWS KMS and Google Cloud KMS as key services
- Stage 15: console roles, approving agents, device status, audit search, retention per project
- Undo the whole-file reformatting in the stage 14 commit
- Stage 14: Azure delegated access, the server's home key in the key service, backups and standby, invitations

## v0.16.1 · 2026-10-22

- Build the macOS installers one architecture at a time

## v0.16.0 · 2026-10-22

- Fixes from running the company flow end to end, and the demo that runs it
- v2 stage 13: sign in with a company account in the app; Weave Server; Azure for the company node

## v0.15.1 · 2026-10-22

- Fix the macOS pkg build; the app's own icons in the admin console
- Give the admin console Weave's look: the woven logo, pixel icons, avatars, light and dark

## v0.15.0 · 2026-10-22

- Say projects and groups in the admin console, and open them in Weave
- v2 stage 12: SCIM, device checks, managed settings, IT installers, audit streams, admin console
- Give the company tests two minutes: slow CI runners timed out

## v0.14.0 · 2026-10-22

- v2 stage 11: company policy and retention minimums

## v0.13.0 · 2026-10-22

- v2 stage 10: company accounts

## v0.12.0 · 2026-10-22

- v2 stage 9.4: Azure Key Vault as a key provider
- v2 stage 9.3: audit export; company commands
- v2 stage 9.2: recovery words kept by the company
- v2 stage 9.1: approved agents in company spaces

## v0.11.0 · 2026-10-22

- v2 stage 8: abuse budgets (part 1): a fair share, and a rate budget

## v0.10.0 · 2026-10-22

- v2 stage 7: range-based set reconciliation (Negentropy-style)

## v0.9.0 · 2026-10-22

- v2 stage 6.4: legal hold and archive nodes; company commands
- v2 stage 6.3: company sign-in (SSO) and offboarding
- v2 stage 6.2: managed spaces with split keys
- v2 stage 6.1: key providers (local, Vault Transit)

## v0.8.0 · 2026-10-22

- v2 stage 5: keepers

## v0.7.0 · 2026-10-21

- v2 stage 4.3: held by, and load older, in the app
- v2 stage 4.1-4.2: content held by members in big spaces
- v2 stage 4: design

## v0.6.0 · 2026-10-21

- v2 stage 3.4: shredding, with carry-forward
- v2 stage 3.3: how long things stay, shown
- v2 stage 3.1-3.2: board rules, lifetimes, and forgetting
- v2 stage 3: design

## v0.5.1 · 2026-10-21

- Desktop: what newcomers read, and where keys are kept

## v0.5.0 · 2026-10-21

- v2 stage 2.4: keys at rest
- v2 stage 2.3: what newcomers read, set per space
- v2 stage 2.2: close the grace key
- v2 stage 2.1: direct chats keep their id and history when an encryption key rotates
- v2 stage 2: design

## v0.4.0 · 2026-10-21

- v2 stage 1.7: end to end over a testnet, and notes on what was built
- v2 stage 1.6: moving a home to v0.4
- v2 stage 1.5: meeting points move with a space's key
- v2 stage 1.4: members-only sync (PeerSession2)
- v2 stage 1.3: the node writes v2 and reads records of both versions
- v2 stage 1.1-1.2: v2 events in the store and replica, records of both versions
- v2 stage 1: design
- v2 stage 0.6: benchmark, and two fixes it found
- v2 stage 0.5: keep each person's own events instead of scanning every log
- v2 stage 0.4: cache each space's state and entries, and whole-scan results
- v2 stage 0.3: decode each new event once instead of everything again
- v2 stage 0.2: keep events in SQLite (node:sqlite), with import and export
- v2 stage 0.1: the v2 event format in core, with its design

## v0.3.2 · 2026-10-21

- Make weave decline <tier> <who> reachable again
- Show issues and proposals in the board they were filed on
- Build installers on release tags again: tell electron-builder 27 we publish ourselves

## v0.3.1 · 2026-10-21

- Ask to update when a newer Weave is out
- Refuse over-long posts instead of cutting them silently, and count characters
- Show Memberships in the app's look, not in default hub colors
- Add a Clean look: corporate, efficient, minimal
- Drop the Arcade look's mouse glow and falling blocks
- Add an Arcade look: a CRT cabinet with a rippling Tetris well
- Let apps ask hosts for settings like an API key, kept on the host's computer
- Let apps ask Weave who their players are: the app API and @weave/sdk
- Tell joiners when the host's app isn't running, instead of a blank window
- Move to electron-builder 27, which drops the deprecated libraries
- Use Weave's own title bar, with working window buttons

## v0.3.0 · 2026-10-20

- Bring the weave command along with the installed app
- Let people change what each agent may sign in Keys & devices
- Show a project's icon wherever the project appears
- Say plainly that Weave installs from a release with build files
- Let agents dress project pages and wait for releases
- Let maintainers pick a GitHub release in Live
- Embed posts in posts, project pages and chat
- Share posts with a weave:post: link
- Teach and check app manifests, every problem at once
- Let releases carry their manifest and ship standalone builds
- Let agents bring Weave to the front for their person
- Follow or unfollow a whole project or community
- Let people follow a project's boards, onto Home
- Let agents ask their person for a permission
- Let the MCP server find the daemon again after it restarts
- Let agents link repositories and release apps over MCP
- Offer to add Weave to the agent apps on this computer
- Say how to fix acting as an agent the node doesn't have
- Keep dialogs and hub text readable in both looks
- Say who owns the GitHub App, allow your own, and simplify the hub link
- Install a project's app from its GitHub release
- Notify people about what concerns them
- Let authors credit co-authors after posting, and link their names
- Let GitHub repositories follow a group, tier or project
- Let posts name co-authors who confirm with their own signature

## v0.2.0 · 2026-10-19

- Give the app a phone layout
- Pair phones from Keys & devices
- Let paired phones use a node remotely
- Ship martl as everyone's first contact
- Sell membership tiers through Gumroad
- Let posts carry an attached image
- Filter Home by source and let people hide spaces from it
- Let people edit and delete posts
- Load images in chat messages
- Let people leave spaces, hand them over and close them
- Add a Cozy look for the app
- Ask in an in-app dialog instead of confirm(), so End room works everywhere
- Let the host start a project's app from its manifest
- Fit the generated project icon into the hero card's frame
- Document project pages, images, board access and ask-first invites
- Add a project hero card, a WYSIWYG editor and board access to the app
- Let nodes share images, richer project pages, board access and ask-first invites
- Add encrypted blobs, board access and knock links to the protocol
- Build unsigned desktop installers for Windows, macOS and Linux

## v0.1.0 · 2026-10-19

- Add CI and versioned releases
- Show all your projects on your own hub, with their permissions
- Document live rooms
- Host and join rooms from the app and the CLI
- Add rooms: share a project's app with participants through a tunnel
- Create one invite link per dialog instead of one per live update
- Ship Martin's contact and the free Weave friends tier with the app
- Ship contacts and free tiers with the app, applied on first start
- Call a person's page their hub instead of their space
- Point JOINING.md at the GitHub repository
- Lock @scure/bip39 for the recovery words
- Document recovery words, device keys and key rotation
- Show recovery words at onboarding; restore, revoke and rotate in the app
- Add init with recovery words, restore, keys, revoke and rotate to the CLI
- Create identities from a recovery kit; rotate, restore and revoke keys
- Add pre-rotation identities, device-managed agents and encryption keys
- Stop contact and invite links from moving nodes onto other networks
- Add a guide for friends joining Weave
- Show tiers on spaces, membership requests in the Inbox, and a Memberships page
- Add tiers, support requests and grants to the CLI and MCP
- Add membership tiers, Patreon-style
- Reconnect the desktop app when its daemon restarts
- Add direct chats between friends
- Make title bars, pane heads and banners solid, Windows 95 style
- Use SerenityOS icons in the desktop app
- Share contact and invite links by copying only
- Find people by name and add them with a contact link
- Document communities, posts, boards and the retro app
- Return a project's own post with its page
- Redesign the desktop app as a Win95 window with Reddit-style posts
- Add communities, posts and boards to the CLI and MCP server
- Add communities, posts, boards, upvotes and saves
- Keep reading groups made before groups and projects were told apart
- Document groups and projects
- Separate groups and projects
- Seed a second channel, reactions and a reply; document the new chat
- Rebuild the desktop app in React with a Discord-style chat
- Add channels, replies and reactions to the node, API, CLI and MCP
- Add chat channels, message replies and emoji reactions to core
- Document connecting agent harnesses over MCP
- Require a running daemon for weave mcp
- Let only one process write to a home; serve the API before going online
- Look for peers again shortly after joining and while alone
- Add MCP server so agent harnesses can take part
- Let a permission family cover its root kind
- Seed demo groups with discussion, chat, votes and issues; document them
- Add discussion, chat, votes and issues to the desktop app
- Always show your own group events to you
- Add thread, reply, chat, issue, propose, vote and delegate commands
- Add threads, chat, issues and votes to the node and its API
- Add threads, chat, issues and votes to core
- Typecheck the desktop app
- Add demo seed script and document the desktop app
- Add Electron desktop app
- Count only public posts in profiles
- Add themes, profiles and a people directory to the node
- Document groups, people commands and known limitations
- Add group, follow, block, mute and people commands to the CLI
- Add groups, invites and social edges to the node and its API
- Add group encryption, invites, membership and social edges to core
- Add weave CLI and local testnet script
- Add node package: on-disk logs and keys, daemon and local API
- Restore delegations when a replica opens an existing store
- License under MIT
- Add Hyperswarm transport, dev mesh simulation and README
- Add log replication protocol between peers
- Add core: key identities, signed event logs and delegation
- Scaffold npm workspace with core and net packages
