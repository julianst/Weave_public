import type { CompanyAction, CompanyPolicy } from './company.ts';
import type { AuditSinkInput } from './auditsinks.ts';
import type { OnboardLinkInfo, OnboardLinkInput, OnboardLook, OpenTarget, PlayLinkInfo } from './onboard.ts';
export type { LinkTarget, OnboardLinkInfo, OnboardLinkInput, OnboardLook, OpenTarget, PlayLinkInfo } from './onboard.ts';
import { WeaveError, type TextPackage, type TextRecord } from '@weave/core';
import type { ActionWho, ArtifactKind, ArtifactSource, Builtin, GumroadLink, Language, LanguageSetting, OnchainPrice, ServiceActionField, VisitorRule } from '@weave/core';
import type { AppImage, AppManifest, AppSetting, Attachment, Pack, RoomPages, BoardType, Choice, Did, Hint, HintSubject, HistorySetting, IssueStatus, Json, Lifetime, Mark, MarkSlot, MarkSubject, PostSort, SaveMode, ServiceContract, SpaceKind } from '@weave/core';

export type { AppManifest } from '@weave/core';

/** This computer's Weave's own settings (docs/localization.md): the UI's language, when it isn't the system's. */
export interface Preferences {
  language?: Language;
}
import type { Theme } from './theme.ts';
import type { AgentScope } from './agentscope.ts';
export { TEXT_LIMITS } from '@weave/core/limits';

/** An event as shown to people and agents: decrypted where possible, with resolved names. */
export interface FeedItem {
  id: string;
  time: string;
  kind: string;
  scope: string;
  body: Json;
  author: Did;
  authorName?: string;
  signer: Did;
  /** Set when an agent or device signed for the author. */
  signerName?: string;
  seq: number;
  /** Set for events inside a group or project. */
  space?: SpaceRef;
  /** Set for events only you can read (private follows, blocks, mutes). */
  private?: true;
  /** Live events only: set when the event is worth a notification for you. */
  notice?: Notice;
}

/**
 * Why a live event concerns you, ready to show as a notification.
 * messages: direct messages, @mentions, replies to you or in your posts ·
 * requests: co-author requests, people asking to join or for a tier ·
 * activity: new posts, issues and proposals in your projects.
 */
export interface Notice {
  type: 'dm' | 'mention' | 'reply' | 'coauthor' | 'knock' | 'membership' | 'post' | 'issue' | 'proposal' | 'permission' | 'badge' | 'routine' | 'live' | 'lens';
  category: NoticeCategory;
  /** The two lines, in English: what a terminal or an old app shows. */
  title: string;
  text: string;
  /**
   * The title by name (docs/localization.md, "Texts the daemon writes"): a screen shows `t(name, values)` in the
   * reader's language, and the text line from `<name>.text` when the package has it; otherwise the English lines.
   */
  name?: string;
  values?: TextRecord['values'];
  /** Where it leads: the Inbox, a space's channel, a post (by id), a board of the space (by name), or someone's hub. */
  open: { inbox?: true; space?: SpaceRef; channel?: string; post?: string; board?: string; hub?: Did };
  /** Who it's from. */
  from?: Did;
  /** The board of the post it's about, when it's about one, or the board whose lens tells it. */
  board?: string;
}

export type NoticeCategory = 'messages' | 'requests' | 'activity';

export interface SpaceRef {
  id: string;
  kind: SpaceKind;
  name: string;
}

/** An agent harness on this computer (Claude Code, Codex…) and whether it knows about Weave. */
export interface HarnessInfo {
  id: string;
  name: string;
  /** The agent it acts as here. */
  agent: string;
  /** Its MCP config file. */
  file: string;
  /** Weave's entry there: none, this installation's, or another (an old or different setup). */
  state: 'none' | 'ours' | 'other';
  /** What to do so it notices a change, in English, and by name for screens. */
  restart: string;
  restartText?: TextRecord;
  /** Its entry pointed to a Weave no longer there; this one put itself in (until dismissed). */
  repaired?: boolean;
}

/** One agent's tokens on one machine (the token itself is never shown again). */
export interface AgentTokenInfo {
  agent: string;
  did: Did;
  /** The machine it was made for; "" for tokens from before machines. */
  machine: string;
  tokens: number;
  created: string;
}

export interface AgentInfo {
  name: string;
  did: Did;
  permissions: string[];
  /** An agent on one of your always-on nodes: its key is there, not on this computer. */
  node?: { did: Did; name: string };
  /** On that node it reads and answers your direct chats too (on the node itself: false for an agent that doesn't). */
  directChats?: boolean;
}

export interface Whoami {
  /** The person: your identifier, which stays the same when keys change. */
  did: Did;
  name?: string;
  /** A company-owned identity: the company that holds it. */
  company?: { did: Did; name?: string };
  agents: AgentInfo[];
  /** The key this node signs with: this device's key (for old identities, the identifier itself). */
  signer: Did;
}

/** Your identity's keys as the network sees them. */
export interface IdentityInfo {
  did: Did;
  /** Protected by a recovery kit, with a pre-committed next root key. False for identities made before that existed. */
  recoverable: boolean;
  /** How many times the root key was rotated. */
  rotations: number;
  /** The key people encrypt to when writing to you. */
  encryptionKey: Did;
  /** This device's key. */
  device: Did;
  /** Your keys that were seen signing in two places at once: possibly stolen. */
  forks: Did[];
}

/** One of your device or agent keys. */
export interface KeyInfo {
  did: Did;
  role: 'device' | 'agent';
  name?: string;
  /** The key this node signs with. */
  current: boolean;
  /** Revoked: events after this seq are void. */
  revokedAfter?: number;
  /** Events it signed, and when the latest says it was signed. */
  events: number;
  lastTime?: string;
  forked: boolean;
  /** For agents whose key this node holds, or on one of your always-on nodes: the kinds it may sign (updateAgent changes them). */
  permissions?: string[];
  /** An agent on one of your always-on nodes: its key is there, not here. */
  node?: { did: Did; name: string };
  /** That agent reads and answers your direct chats on the node. */
  directChats?: boolean;
}

export interface Status {
  did: Did;
  name?: string;
  online: boolean;
  topics: string[];
  groups: number;
  projects: number;
  communities: number;
  peers: number;
  /** Of those, peers on an older protocol: they get a message asking them to update, and nothing else (see @weave/net WIRE_VERSION). */
  olderPeers: number;
  /** Peers on a newer protocol: this Weave is the one to update, to sync with them again. */
  newerPeers: number;
  logs: number;
  events: number;
  pending: number;
  /** Events this node held back since it started: their authors were over their budget in that space (stage 8). */
  heldBack: number;
  /** Where this home's keys are protected: the OS keystore (dpapi, keychain, secret-service), hardware (tpm, secure-enclave, yubikey), the company's key service, or nowhere (file). */
  keystore: KeystoreKind;
  /** Said when the keys aren't protected by the operating system. */
  keystoreWarning?: string;
  /** No folder of the services Weave ships next to this daemon (a checkout whose packages/shipped isn't built): no Unread counts, no Websites, no GitHub releases. */
  shippedMissing?: true;
  /** When a backup file was last saved here (or this computer restored from one); absent: never. Nobody else can bring a person's data back. */
  lastBackup?: string;
  /** A backup is due: none was ever saved here ('never'), or the last one is over a month old ('again'). Only for people with recovery words of their own. */
  backupDue?: 'never' | 'again';
}

/** Where a home's key is kept (stage 2, 14, 17). */
export type KeystoreKind = 'dpapi' | 'keychain' | 'secret-service' | 'file' | 'kms' | 'tpm' | 'secure-enclave' | 'yubikey';

export interface PublishInput {
  kind: string;
  body?: Json;
  /** Group, project or community (name or id); the event is encrypted for its members. */
  space?: string;
  /** Agent name to sign with instead of the root identity. */
  as?: string;
}

export interface FeedQuery {
  limit?: number;
  kinds?: string[];
  /** Group or project (name or id): only its events. */
  space?: string;
  /** Only events by this person (name or did:key). */
  author?: string;
  /** Only public events. */
  publicOnly?: boolean;
}

/** A group, project or community this node belongs to. */
export interface SpaceInfo extends SpaceRef {
  /** Its chat channels, with when each was last written in: the sidebar shows unread marks from this without asking per space. */
  channels?: ChannelInfo[];
  /** Projects and communities: the icon from their page (wblob: reference), if it has one. */
  icon?: string;
  /** A photo of its own (wblob: reference) instead of everyone's avatars as a group photo. */
  photo?: string;
  /** The text on its group photo's banner (its name when not set). */
  bannerText?: string;
  /** A picture behind its group photo (wblob: reference); a project's or community's banner too, unless its page has one. */
  background?: string;
  /** Projects: their members stand on the banner, as a group. */
  membersOnBanner?: true;
  /** Who stands where on its group photo, front row first, left to right; others after them. */
  photoOrder?: Did[];
  /** How someone poses on its group photo: their key → a pose's or a scene's id (Weave avatar's); the others take turns. */
  photoPoses?: Record<Did, string>;
  /** Its photo stands above its member list (by default for groups and communities; projects have their banner). */
  photoInList?: boolean;
  founder: Did;
  founderName?: string;
  members: number;
  epoch: number;
  /** Joined with a link that needs the inviter's OK: asked, not let in yet. */
  waiting?: true;
  /** Closed by its owner or maintainers: kept, read-only. */
  closed?: true;
  /** What newcomers get to read: everything (all), the last 30 days (30d), or from their invite on (joining). */
  history: HistorySetting;
  /** A legal hold: nothing in it is shredded or forgotten until then. */
  hold?: { until: string; reason: string };
  /** A company's key service holds half of its keys: which one, and whether this computer has them unlocked; the agents approved there. */
  managed?: { agents: string[]; provider: string; unlocked: boolean; ttlMinutes: number; graceHours: number; attestor?: Did; problem?: string };
  /** You unfollowed it: off your Home, and no notifications about its new posts (only you know). */
  hiddenFromHome?: true;
  /** You may make invite links to it (a project's maintainers; a group's or community's members). */
  mayInvite?: true;
  /** What people's agents and services may do here, as those who manage it set it, and the keys they approved (person/name). */
  visitors?: { agents: VisitorRule; services: VisitorRule; approved: string[] };
  /** Only on your computers (setDevicesOnly): your browsers and always-on nodes don't get it. */
  devicesOnly?: true;
  /** Held for others by its maintainers alone (setServing): its members meet only them. Absent: by everyone. */
  serving?: 'maintainers';
  /** A release channel (channels.ts): the project whose releases it holds again. */
  releasesOf?: string;
  /** Only read here: a release channel this person is a guest of. */
  reader?: true;
  /** This node doesn't hold it for others (setQuiet): it only looks up its meeting points. */
  quiet?: true;
}

export interface GumroadInfo {
  /** This copy of Weave knows the Weave application on Gumroad (it has its client ID), so it can connect in the browser. */
  available: boolean;
  /** The Gumroad account connected on this device. */
  account?: string;
  /** A connection waiting for the person to allow Weave on Gumroad: open this. */
  pending?: { url: string };
  /** Why the last connection didn't work. */
  error?: string;
}

/** A service this node runs (yours): code under a key of its own, with exactly its contract's rights. */
export interface ServiceInfo {
  name: string;
  /** Its own key: what it signs shows as "you · name". */
  did: Did;
  description: string;
  icon?: string;
  contract: ServiceContract;
  /** The spaces it was added to: the only ones it reads and writes in; with the names of the settings given for each. */
  spaces: Array<SpaceRef & { settings?: string[] }>;
  /** One Weave ships and runs itself: the room service, with the rooms it runs here. */
  builtin?: Builtin;
  websites?: HostedWebsiteInfo[];
  /** Websites it launched that don't serve their page yet: starting (fetching what they run), or why they can't. */
  launching?: LaunchingWebsiteInfo[];
  /** An applet: the release it runs, pinned; `latest` when its project released a newer one. */
  artifact?: ServiceArtifactInfo;
  /** The names of its settings (the values stay on this node). */
  settings: string[];
  enabled: boolean;
  running: boolean;
  /** Why it doesn't run, when something stops it (a release says so in its artifact). */
  problem?: string;
  /** One Weave ships: its name there. */
  shipped?: string;
  /** One Weave ships, whose new version asks for more than you approved: the contract it would have. It keeps the old one until your yes (setService approve). */
  update?: ServiceContract;
  /** It runs on one of your always-on nodes, not here: its key and settings are there only. */
  node?: { did: Did; name: string };
}

/** A Weave service a catalog lists: where it comes from, its image (what installing it reads the manifest from), and whether it runs here. */
export interface CatalogEntryInfo {
  id: string;
  /** The space that lists it. */
  catalog: SpaceRef;
  app: string;
  name: string;
  summary: string;
  /** The release it comes from, as the entry says (the project's name only if you're in it). */
  origin: { project: { id: string; name?: string }; release: string; tag: string };
  image: AppImage;
  /** The maintainer who listed it. */
  by: Actor;
  time: string;
  /** The service on this node that runs this image, if one does. */
  installed?: string;
}

/** The release an applet runs, and how fetching it went. */
export interface ServiceArtifactInfo {
  project: { id: string; name?: string };
  tag: string;
  app: string;
  name: string;
  latest?: string;
  /** Its tag was released again (another release, maybe other files): it keeps running this one until you take that one. */
  replaced?: true;
  /** Its files are here, checked against the release's fingerprints (or it runs as a container). */
  installed: boolean;
  /** Who delivered its files here: a provider in its project, or GitHub itself. */
  deliveredBy?: string;
  progress?: { state: 'downloading' | 'unpacking'; done: number; total?: number };
  error?: string;
  /** The settings it asks for. */
  settings: AppSetting[];
}

/** A room the room service runs here: what answers its clients (its handler), and how that's doing. */
export interface HostedWebsiteInfo {
  id: string;
  project: SpaceRef;
  name: string;
  /** Where what answers it listens on this computer. */
  port: number;
  /** What answers it: a service of this device (it serves it), or something you run yourself at the port. */
  handler: { kind: 'service'; service: string } | { kind: 'address' };
  /** Something its host should know (what changed in Weave 0.21). */
  note?: string;
  running: boolean;
  /** Fetching the serving service's release, or why it doesn't run. */
  progress?: { state: 'downloading' | 'unpacking'; done: number; total?: number };
  error?: string;
}

/** A website launched from a release, before it serves its page: what it runs, where, and how starting it goes. */
export interface LaunchingWebsiteInfo {
  /** What stops it (removeService): no name anyone sees otherwise. */
  id: string;
  project: SpaceRef;
  name: string;
  tag: string;
  /** Its tag was released again since it was launched: it still starts what it was launched from. */
  replaced?: true;
  progress?: { state: 'downloading' | 'unpacking'; done: number; total?: number };
  error?: string;
}

/** Where this Weave's places are held for it while it is away or can't be reached: its account at a storage node (holder.ts). */
export interface HeldAtInfo {
  /** The storage node's address. */
  storage: string;
  connected: boolean;
  /** Why it isn't connected, as the last try said. */
  why?: string;
}

/** A release of a project, as it can be started as a service. */
/** Who reaches your computer, and whether you have a front door (see WeaveNode.reach). */
export interface ReachInfo {
  /** Anyone who finds it gets in and sees everything public it holds; else only people you know. */
  anyone: boolean;
  /** You have an always-on node: your front door, the one your door contact link leads to. */
  door: boolean;
}

export interface ArtifactInfo {
  id: string;
  project: SpaceRef;
  tag: string;
  app: string;
  name: string;
  /** What it does, in its manifest's words. */
  about?: string;
  /** A marks or hints service: the kinds of events it reads (it has no key and no network). */
  reads?: string[];
  released: Actor;
  time: string;
  /** It has a web page: a website can run it. */
  website: boolean;
  /** An applet: installed, it becomes a service with exactly this contract. */
  applet?: ServiceContract;
  settings: AppSetting[];
  /** A Weave service: an image carrying its manifest, run in the sandbox only. */
  packaged?: true;
  /**
   * How it would run on this node: its container (Docker), in Weave itself (WebAssembly), or as the program it brings
   * for this computer, with your rights, which Weave can't contain: only behind a warning you accept (ProgramInfo).
   */
  runs?: 'container' | 'wasm' | 'program';
  /** What starting it here would run (shown before you approve it). */
  command?: string[];
  /** Runs as a program: which file, and whether you accepted the warning for exactly it before (that date). */
  program?: ProgramInfo;
  /** Where its files are: a GitHub release (handed out by a service that offers artifact.fetch), or an image. */
  /** A board's view (a client service), pinned to boards rather than run. */
  lens?: true;
  /** Who may get it in its project (everyone there, unless its maintainers narrowed it), and whether you may. */
  who: ActionWho;
  mine: boolean;
  /** What it is: a service, a website, a board view, a fetcher, an app, or a file. */
  kind: ArtifactKind;
  /** Where its files are: github, oci, or another source a provider knows. */
  source?: ArtifactSource;
  /** A file's name, size and media type. */
  file?: { name: string; size?: number };
  type?: string;
  /** Its own texts in other languages, published by a maintainer with the release (docs/localization.md). */
  texts?: TextPackage[];
}

/**
 * A release's program for this computer: a program runs with your rights, and Weave can't contain it. It runs only
 * after you accepted a warning in the app for exactly this release and file (its SHA-256); the consent is yours alone
 * (never an agent's or a service's), kept until you withdraw it, and never carried to another version.
 */
export interface ProgramInfo {
  platform: string;
  file: string;
  sha256: string;
  size?: number;
  /** What runs in its unpacked folder. */
  command: string[];
  /** The consent's fingerprint: what you'd accept, or did (then `allowed` says when). */
  consent: string;
  allowed?: string;
}

/** A consent you gave: a release's program may run on this computer. Withdrawn, its websites close. */
export interface ProgramConsentInfo {
  consent: string;
  project: SpaceRef;
  release: string;
  tag: string;
  app: string;
  name: string;
  file: string;
  sha256: string;
  /** When you accepted the warning. */
  allowed: string;
  /** Websites running under it right now, here. */
  running: number;
}

/** A service someone runs, as anyone can see it: its public profile. */
export interface ServiceProfileInfo {
  did: Did;
  person: Actor;
  name: string;
  description: string;
  icon?: string;
  builtin?: Builtin;
  contract: ServiceContract;
  /** Where it comes from, as far as this node can tell. */
  origin: ServiceOriginInfo;
  /** The settings it asks for (its manifest's env): what its spaces' maintainers can fill in. */
  settings?: AppSetting[];
  /** Its own texts in other languages (weave.texts.<lang>.json with its release), from a verified release only: the renderer resolves them (docs/localization.md). */
  texts?: TextPackage[];
  time: string;
}

/** A service Weave ships (packages/shipped): what it is, does and asks for, and the digest it runs as. */
export interface ShippedServiceInfo {
  name: string;
  title: string;
  about?: string;
  contract: ServiceContract;
  settings: AppSetting[];
  digest: string;
}

/**
 * A fetcher of yours: a client app that fetches artifacts for you, with what providers grant you, in the projects
 * you allow (or all). Its settings are yours (your own sign-in), kept sealed on your node: only which are filled in.
 */
/**
 * The releases a project's provider could publish, in its own words (Weave knows no platform): where they are (its
 * source's ref, and in words), what to do when there are none, and why one can't be published (problem).
 */
/** One of a project's artifacts, as a line of releases: its id, name and kind, where it's released from, and its latest version. */
export interface ArtifactLine {
  id: string;
  name: string;
  kind: ArtifactKind;
  source?: ArtifactSource;
  /** Released as a container image instead (weave service release <image:tag>): its name. */
  image?: string;
  tag?: string;
}

export interface AppReleases {
  repo: string;
  where?: string;
  empty?: string;
  releases: Array<{ tag: string; name: string; problem?: string; published?: string; files: number; prerelease: boolean }>;
  releaseWorkflow?: boolean;
}

/** A keyvault of yours: what it holds access to, what you handed which project, who uses it, and what it minted. */
/** An app of a keyvault let go of: uninstalled (unless a problem says why not), and where its person deletes it. */
export interface ForgottenAppInfo {
  app: string;
  page?: string;
  problem?: string;
}

export interface KeyvaultInfo {
  name: string;
  title: string;
  about?: string;
  platform: string;
  /** What it hands to projects, in words: "repositories". */
  resources?: string;
  settings: AppSetting[];
  /** Your apps in it: what's kept of each (never its key), its next page (installing it), and what it handed which project. */
  apps: Array<{ key: string; setting: string; info: Record<string, Json>; next?: string; manage?: string; handed: Array<{ project: { id: string; name: string }; resources: string[] }> }>;
  /** Your services that use it, with the rights their contracts declare. */
  users: Array<{ service: string; rights: Record<string, string>; projects: Array<{ id: string; name: string }> }>;
  log: Array<{ time: string; service: string; project: { id: string; name: string }; resources: string[]; rights: Record<string, string>; app?: string }>;
  problem?: string;
  /** Not added yet: one this Weave ships. */
  added: boolean;
}

export interface FetcherInfo {
  name: string;
  title: string;
  about?: string;
  digest: string;
  projects: Array<{ id: string; name: string }> | 'all';
  settings: AppSetting[];
  filled: string[];
  net: string[];
  /** Why it can't run here, if it can't. */
  problem?: string;
  /** Not added yet: one this Weave ships. */
  added: boolean;
}

/** A service's settings in a space, as its maintainers keep them there (secrets only as set: never their value). */
export interface ServiceSettingsInfo {
  space: { id: string; name: string };
  service: { did: Did; name: string; person: Actor };
  /** What it asks for: name, label, secret, optional, hint, and a sign-in's provider. */
  asks: AppSetting[];
  settings: Array<{ name: string; secret: boolean; oauth?: true; value?: string; by: Actor; time: string }>;
  /** What it asks for and needs that nobody set yet. */
  missing: string[];
  /** You're a maintainer here: you may set them. */
  mayChange: boolean;
  /** What it asks for as its person's own (a sign-in as them), for every project it's in: whether it's set, known only where it runs. */
  yours?: Array<{ name: string; set?: boolean; value?: string; app?: Record<string, Json>; next?: string }>;
  /** It runs here: its person's own settings are yours to set. */
  runsHere: boolean;
}

/**
 * Where a service comes from: Weave itself; a project's release (checked here when the project is known here: the
 * release is there, by a maintainer, running what the profile says; unknown otherwise); or code its person runs
 * without releasing it.
 */
export type ServiceOriginInfo =
  | { kind: 'weave' }
  | { kind: 'release'; project: { id: string; name?: string }; tag: string; release: string; checked: 'verified' | 'unmatched' | 'unknown'; publisher?: Actor; packaged?: true }
  | { kind: 'unreleased' }
  /** Weave ships it: the same component as this Weave's (its digest matches), or another (another version's, or changed). */
  | { kind: 'shipped'; name: string; checked: 'verified' | 'other' };

/**
 * What a running service may do, through its own token on the node that runs it: who it is, what it reads (only
 * what its contract says, only in its spaces), and signing as itself, only the kinds it may write.
 */
export interface ServiceGate {
  /** Who it is, and its spaces with the settings given for each (its manifest's per-space settings). */
  me(): { name: string; did: Did; person: Did; contract: ServiceContract; spaces: Array<SpaceRef & { settings: Record<string, string> }> };
  /** What it may read, after `since` (an event time), oldest first. */
  events(since?: string): FeedItem[];
  watch(onItem: (item: FeedItem) => void, signal: AbortSignal): Promise<void>;
  publish(input: { space: string; kind: string; body?: Json }): Promise<FeedItem>;
  /** Answer a request addressed to it, in the request's space. */
  answer(input: { request: string; text?: string; data?: Json; error?: string }): Promise<FeedItem>;
  /** Serve a website (its contract says `website`): its process listens on `port`, and the project's website service makes it reachable. */
  serve(input: { space: string; port: number; name?: string; pages?: RoomPages }): Promise<WebsiteInfo>;
}

/** A request to a service in a space, and what the service answered. */
/** One of a service's own pages for its card in a space: where its files are (lensBase(key) + page), who sees it, and you. */
export interface ServicePanelInfo {
  name: string;
  title: string;
  who: ActionWho;
  key: string;
  page: string;
  mine: boolean;
  /** The actions it stands in for. */
  covers?: string[];
}

/** One of a service's lists in a space, with which of its buttons you may use (mine): only lists you may see. */
export interface ServiceListInfo {
  name: string;
  title: string;
  item?: string;
  /** The action that answers its items. */
  list: string;
  add?: { action?: string; hand?: string; label?: string; mine: boolean };
  remove?: { action: string; label?: string; mine: boolean };
  use?: { action?: string; account?: string; label: string; mine: boolean };
  /** Other actions its items offer. */
  covers?: string[];
}

/** One of a service's actions in a space: who may use it there (its contract's, or tighter), and whether you may. */
export interface ServiceActionInfo {
  name: string;
  label: string;
  /** Who may, here. */
  who: ActionWho;
  /** Who may, as its contract says. */
  declared: ActionWho;
  /** What using it asks for. */
  input?: ServiceActionField[];
  /** You may use it. */
  mine: boolean;
}

export interface ServiceRequestInfo {
  id: string;
  to: Actor;
  from: Actor;
  text: string;
  data?: Json;
  action?: string;
  time: string;
  /** Its answers: one for someone else shows only that it came (private). */
  results: Array<{ id: string; text: string; data?: Json; error?: string; private?: true; time: string }>;
  /** Asked of the service alone (and you, if you asked): you see that it was asked, not what. */
  private?: true;
}

/** What to say when someone acts as an agent this node doesn't have (often an MCP server started with an old --as). */
export const noAgent = (name: string, agents: string[]): string =>
  `this node has no agent named "${name}"${agents.length ? ` (its agents: ${agents.join(', ')})` : ' (it has no agents yet)'}. ` +
  `Create it with: weave agent add ${name} --can weave.post,weave.reply` +
  (agents.length ? `, or act as ${agents.length === 1 ? 'it' : 'one of them'}: start the MCP server with --as ${agents[0]}` : '');

/** The same, as the error to throw: screens show it in the reader's language. */
export const noAgentError = (name: string, agents: string[]): WeaveError => new WeaveError('daemon.agent.unknown', { name }, noAgent(name, agents));

export const PROJECT_STATUSES = ['idea', 'active', 'paused', 'shipped', 'archived'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export interface ProjectPage {
  /** Shown as the page's heading; the project's name when empty. */
  title: string;
  /** One or two lines under the title, on the hero card. */
  subtitle: string;
  /** The page itself: Markdown, which may contain HTML (sanitized when shown) and images (wblob: references). */
  body: string;
  /** Square image (wblob: reference) for the hero card and lists. */
  icon?: string;
  /** Wide image (wblob: reference) behind the hero card. */
  banner?: string;
  /** Short text for shares and older clients: the subtitle, or the start of the body. */
  description: string;
  status: ProjectStatus;
  /** Shown to everyone: in the maintainers' spaces and on the public website. */
  public: boolean;
}

export interface ProjectInfo extends SpaceInfo {
  kind: 'project';
  page: ProjectPage;
  maintainers: Actor[];
  /** Groups invited as a whole, and whether their newcomers are admitted automatically. */
  groups: Array<{ id: string; name: string; auto: boolean }>;
  /** You may invite, admit, remove and change the page. */
  maintainer: boolean;
  /** The project as a post: its score, chat size and your saves. */
  post?: PostInfo;
}

/** A project shown publicly on someone's hub. */
export interface PublicProject {
  id: string;
  name: string;
  description: string;
  /** The page's icon (wblob: reference), if it has one. */
  icon?: string;
  status: ProjectStatus;
  time: string;
}

export interface CommunityInfo extends SpaceInfo {
  kind: 'community';
  description: string;
  /** Wide image (wblob: reference) behind its header; its icon is the space's (`icon`). */
  banner?: string;
  moderators: Actor[];
  /** You may pin posts, remove members and appoint moderators. */
  moderator: boolean;
}

/** A board of posts inside a project (or the one board of a community). */
/** One line of a space's audit (stage 9). */
export interface AuditLine {
  /** The event's id: each line once, wherever it's sent. */
  id?: string;
  time: string;
  kind: string;
  by: Did;
  byName?: string;
  /** The key that signed it (a device or an agent of `by`). */
  signer: Did;
  agent?: string;
  /** What changed, without keys, boxes or wrapped parts. */
  detail: Json;
}

/**
 * A backup file saved (6.11.2026): one file with everything this node holds, sealed with a key from the person's
 * recovery words. The file alone opens nothing; the words and the file restore it on a new computer.
 */
export interface BackupInfo {
  file: string;
  bytes: number;
  events: number;
  spaces: number;
  attachments: number;
  created: string;
}

/** Someone who holds (or may hold) a copy of yours from before keepers were taken out, or whose copy you hold. */
export interface KeeperFriend {
  who: Actor;
  /** No longer a friend. */
  gone?: true;
  /** What they said when last asked: how many items of yours they hold, and when. Absent: not asked yet. */
  holds?: { items: number; at: string };
  /** A Weave with keepers chose them for yours, and they weren't asked since: they may still hold a copy. */
  before?: true;
  /** You decided their copy goes: they're told when you next meet. */
  lettingGo?: true;
  /** What you hold for them, and when they last asked about it. */
  kept?: { bytes: number; asked: string };
}

/**
 * The copies from before (keepers, stage 5). Until 6.11.2026 friends kept a wrapped copy of each other's small
 * spaces; now a person saves their own backup file, and nothing new is kept. What is left: who still holds a copy of
 * yours, and what you still hold for others, until it is let go.
 */
export interface KeepersInfo {
  /** Always empty, and `quota` 0: for an app from before, which reads them. */
  spaces: Array<{ space: SpaceRef; keepers: Actor[] }>;
  quota: number;
  friends: KeeperFriend[];
  /** When you last said that every copy friends hold goes. */
  letGo?: string;
  /** Bytes you hold for others, and of those what nobody asked about since this computer knows whose it is. */
  forOthers: number;
  forUnknown: number;
  /** A copy held here that nobody asked about for this many days is let go. */
  graceDays: number;
}

export interface BoardInfo {
  name: string;
  title: string;
  /** posts: ordinary posts · issues: the issue tracker · proposals: formal votes. */
  type: BoardType;
  /** The order the maintainers chose; readers may sort differently. */
  sort: PostSort;
  position: number;
  /** Pinned post ids, in order. */
  pinned: string[];
  count: number;
  /** Time of the latest post or chat message in the board. */
  active?: string;
  /** Who may read and write, when the maintainers limited it (otherwise everyone in the project). */
  access: { read?: GranteeInfo[]; write?: GranteeInfo[] };
  /** You may post, vote and chat here. */
  canWrite: boolean;
  /** How long posts stay here, and who set that when; absent: they stay for good. */
  rule?: { keepDays: number | null; maxMB: number | null; by: Actor; time: string };
  /** Projects: you follow this board, so its posts come to your Home and notify you (releases and showcase by default). */
  following?: boolean;
  /** Its client service, if its maintainers chose one: suggested (each member chooses) or required. See boardView. */
  lens?: { name: string; tag: string; mode: 'suggest' | 'require'; release: string };
}

/**
 * A board as its client service (its lens) shows it on this node: the service's state and actions, and whether it has
 * a view of its own (`site`: its files come from lensFile). Without a lens, or with a suggested one not chosen here,
 * just the board; `problem` when it couldn't be fetched or run.
 */
/** Who says so, as the node knows it (a service can't claim to be another). */
export interface MarkIssuerInfo {
  service: string;
  name: string;
  tag: string;
  release: string;
  /** What runs: the image's digest, or the release file's SHA-256. */
  digest: string;
  domain: { kind: 'user' } | { kind: 'project' | 'community'; id: string; name: string };
  /** Weave ships it, exactly as this Weave has it: Weave's own. Only these may show a bare check. */
  weave?: true;
}

export interface MarkInfo extends Mark {
  issuer: MarkIssuerInfo;
}

export interface MarksAnswer {
  subject: MarkSubject;
  marks: MarkInfo[];
}

export interface MarkServiceInfo {
  service: string;
  name: string;
  tag: string;
  release: string;
  digest: string;
  /** The project it comes from; none when Weave ships it. */
  project?: { id: string; name?: string };
  domain: MarkIssuerInfo['domain'];
  settings: Json;
  reads: string[];
  slots: MarkSlot[];
  /** Weave ships it: yours unless you turn it off. */
  shipped?: true;
  /** One Weave ships that you turned off (markServices with off). */
  off?: true;
  /** A space's: the one its gates ask. */
  gate?: true;
  /** A newer release of it (its tag): it runs only with another yes. */
  newer?: string;
  /** Why it shows nothing (it couldn't be fetched, its fold failed, its state grew too large). */
  problem?: string;
  by: Actor;
  time: string;
}

/** A hint (docs/v2-stage20.md): a number about your own state next to a place, and which service says so. */
export interface HintInfo extends Hint {
  issuer: { service: string; name: string; weave?: true };
}

export interface HintsAnswer {
  subject: HintSubject;
  hints: HintInfo[];
}

/** A hint service of yours: one Weave ships, or a project's release you said yes to. */
export interface HintServiceInfo {
  service: string;
  name: string;
  tag: string;
  release: string;
  digest: string;
  /** The project it comes from; none when Weave ships it. */
  project?: { id: string; name?: string };
  /** Its rules (Unread's: {rules: [{who?, space?, board?, count, notify}]}). */
  settings: Json;
  reads: string[];
  /** Weave ships it: yours unless you turn it off. */
  shipped?: true;
  /** One Weave ships that you turned off (hintServices with off). */
  off?: true;
  /** A newer release of it (its tag): it runs only with another yes. */
  newer?: string;
  /** Why it shows nothing. */
  problem?: string;
  by: Actor;
  time: string;
}

/**
 * A group widget instance (a weave.widget message), as this member's node sees it. Until `approved`, nothing of it
 * was fetched or run: the chat shows who sent which release, and a button to approve it.
 */
export interface WidgetViewInfo {
  /** Its message's id. */
  id: string;
  space: { id: string; kind: string; name: string };
  /** Where it was sent: a channel of the space, or a post's chat. */
  channel?: string;
  post?: string;
  title: string;
  by: Actor;
  time: string;
  /** The release it comes from, as sent; projectName when you're in that project. */
  app: { project: string; release: string; tag: string; app: string; name: string; about?: string; projectName?: string };
  /** You're in its project and the release as sent is what that project released. Otherwise only its sender says so. */
  checked: boolean;
  /** What approving it means: this release with exactly these files. */
  fingerprint: string;
  approved: boolean;
  /** How tall it wants to be in a chat, in pixels. */
  height: number;
  /** The hosts its site loads from over HTTPS (its manifest's "net"): approving the release allows them. */
  net?: string[];
  /** How closely its site may know where you are (its manifest's "location"): approving the release allows it. */
  location?: 'rough' | 'exact';
  /** Its site may ask how the device is tilted (its manifest's "tilt"). */
  tilt?: boolean;
  /** Its view's files: lensFile({release: view, path}), in a sandboxed frame (LENS_CSP); site says it has one. */
  view: string;
  site?: true;
  state?: Json;
  actions?: Json[];
  /** Why it can't run (its release doesn't match, it couldn't be fetched, its fold failed). */
  problem?: string;
}

/** A widget release of a project you're in: what you can send into a chat. */
export interface WidgetReleaseInfo {
  project: { id: string; name: string };
  release: string;
  tag: string;
  app: string;
  name: string;
  about?: string;
  time: string;
  /** You approved exactly this release (or sent it before). */
  approved: boolean;
}

/**
 * The hosts a view's site asks to load from over HTTPS (its manifest's "net"), and whether this member allowed
 * exactly these: a lens asks its own question (allowLensNet); a widget's come with approving its release.
 */
export interface LensNetInfo {
  hosts: string[];
  allowed: boolean;
}

/**
 * How closely a view's site asks to know where its member is (its manifest's "location"), and whether this member
 * allowed it: a lens asks its own question (allowLensLocation); a widget's comes with approving its release. Weave
 * asks the device and answers the frame (lens.tsx), rough to about 1 km when that's all it may know.
 */
export interface LensLocationInfo {
  asks: 'rough' | 'exact';
  allowed: boolean;
}

export interface BoardViewInfo {
  space: { id: string; kind: string; name: string };
  board: { name: string; title: string };
  /** `writes`: the kinds its actions propose (its contract); whoever takes an action signs them, an agent only those its person allowed. */
  lens?: { name: string; tag: string; mode: 'suggest' | 'require'; release: string; by: Actor; writes: string[]; site?: boolean; problem?: string; net?: LensNetInfo; location?: LensLocationInfo; /** Its site may ask how the device is tilted (its manifest's "tilt"). */ tilt?: boolean; /** Its site may ask about the tickets of its project's shows (its manifest's "tickets"). */ tickets?: boolean; /** Its project's own release: the file its maintainers published (in the project, or its release channel for a guest), and who did. */ official?: { by: Actor; project: string }; /** Nothing to check it against yet (a guest not let in yet, or before its channel is here). */ unchecked?: true };
  state?: Json;
  actions?: Json[];
}

/** A lens taken along (shareLens): the group and the new board that shows through it. */
export interface LensShareInfo {
  space: SpaceInfo;
  board: string;
  title: string;
  lens: { name: string; tag: string };
}

/** A kind the lenses of your boards write themselves (not one of Weave's), and which lenses: you may allow an agent it too. */
export interface LensKindInfo {
  kind: string;
  /** The lenses that write it, by their names. */
  lenses: string[];
}

/** A person or group a board is open to. */
export interface GranteeInfo {
  person?: Did;
  group?: string;
  name?: string;
}

/** Someone who asked to join with a link that needs your OK. */
export interface KnockInfo {
  id: string;
  space: SpaceRef;
  did: Did;
  name?: string;
  note: string;
  time: string;
  /** Board rights the link gives. */
  access: Array<{ board: string; read?: boolean; write?: boolean }>;
  /** A guest asking for a project's releases (its release channel's reader link): let in, they only read them. */
  guest?: true;
}

/** Who gets a project's releases as a guest (channels.ts): known to its maintainers alone. */
export interface LensGuestsInfo {
  /** The id of the project's release channel, once there is one (made when a maintainer pins one of its lenses outside it). */
  channel?: string;
  /** Guests wait for a maintainer's OK rather than being let in as they knock (this maintainer's choice). */
  askFirst: boolean;
  guests: Array<{ did: Did; name?: string; on: boolean; at: string }>;
}

/**
 * What an invite or knock link says, looked at without joining: for the card a
 * link makes in a chat, and the "Join?" that follows. Only what the link itself
 * carries, plus where you stand with that space.
 */
export interface InviteLook {
  /** An invite link joins right away; a knock link asks the inviter first. */
  kind: 'invite' | 'knock';
  space: SpaceRef & { founder: Did; founderName?: string };
  inviter: { did: Did; name?: string };
  expires: string;
  /** Read-limited boards the link opens, by name. */
  boards: string[];
  /**
   * Where you stand: open (you may join, or ask), member (you're in already), waiting (you asked, the inviter decides),
   * mine (your own link), expired, old (made by an older Weave, no longer works), elsewhere (your company keeps you in
   * its spaces), damaged.
   */
  standing: 'open' | 'member' | 'waiting' | 'mine' | 'expired' | 'old' | 'elsewhere' | 'damaged';
  /** What's wrong, for expired, old, elsewhere and damaged. */
  problem?: string;
  /** How many are in, when you are (a link says nothing about the inside). */
  members?: number;
}

/** Options for an invite link. */
export interface InviteOptions {
  /** The link only lets people ask; you let each one in (they get no keys until then). */
  accept?: boolean;
  /** Board rights the link gives, by board name or title (projects). */
  access?: Array<{ board: string; read?: boolean; write?: boolean }>;
}

/**
 * Something shown as a post: a post in a community or a project's board, an
 * issue, a proposal, a public post, or a whole project (whose id is the id of
 * the event that created it).
 */
export interface PostInfo {
  id: string;
  short: string;
  /**
   * Its web address, clickable anywhere: http://weave.localhost:7710/weave~NqgQ/ideas/aq1i/title.
   * Every Weave serves it on its own computer, so it opens for whoever can see the post.
   */
  url: string;
  type: 'post' | 'project' | 'issue' | 'proposal';
  /** Where it lives; undefined for public posts. */
  space?: SpaceRef;
  board?: string;
  by: Actor;
  title: string;
  text: string;
  link?: string;
  /** An attached image (wblob: reference), shown as the post's thumbnail. */
  image?: string;
  /** Its author's avatar in a scene (Weave avatar), by the scene's id, like "idea". */
  scene?: string;
  /** As a work item: what a session should do with it (its starting prompt). */
  prompt?: string;
  /** The routine occurrence that made it. */
  routine?: { id: string; occurrence: string };
  time: string;
  /** When its author last edited it. */
  edited?: string;
  /**
   * Co-authors: people and agents the post names. Everyone sees the confirmed
   * ones; its author also sees who was asked and who declined.
   */
  coauthors?: Array<Actor & { state: 'asked' | 'confirmed' | 'declined' }>;
  /** Latest activity: the post or its chat. */
  active: string;
  score: number;
  /** Your upvote: 1, -1 or 0. */
  myVote: number;
  /** Messages in its chat. */
  chat: number;
  /** Pinned in its board by the maintainers or moderators. */
  pinned: boolean;
  /**
   * How long it stays (the board's rule, stretched by upvotes), or why it
   * stays for good. Your own posts stay on your devices regardless (yours).
   */
  lifetime?: Lifetime & { yours?: true };
  /**
   * In a space big enough that members hold its content between them (more
   * than 12 members): roughly who holds this post. An estimate from what every
   * node knows: its author, 3 members by share, those who upvoted, everyone
   * online while it's recent; and whether this node holds it.
   */
  heldBy?: { about: number; author: true; share: number; upvoters: number; recent: boolean; here: boolean };
  /** You saved it, or pinned it to the top of your home. */
  saved?: SaveMode;
  /** For projects and shared projects. */
  project?: { id: string; name: string; description: string; status: string; icon?: string; participants?: number; member: boolean };
  /** For shared posts: where the original lives, and whether you can open it. */
  share?: { space?: SpaceRef; post: string; member: boolean };
  issue?: { status: IssueStatus; labels: string[]; assignee?: Actor };
  proposal?: ProposalInfo;
}

/** Where Home's posts come from. */
export const HOME_SOURCES = ['all', 'communities', 'projects', 'mine', 'friends', 'following'] as const;
export type HomeSource = (typeof HOME_SOURCES)[number];

export interface PostsQuery {
  /** A project or community; without one, your home: communities, projects and shares from people you follow. */
  space?: string;
  board?: string;
  sort?: PostSort;
  /** Only posts you saved or pinned. */
  saved?: boolean;
  /**
   * Home only: all (minus spaces you hid from Home), communities, projects (all you're in),
   * mine (projects you own or maintain), friends (projects your friends own, and ones they share),
   * following (public posts of people you follow).
   */
  from?: HomeSource;
  limit?: number;
}

/** A membership tier a creator offers. */
export interface TierInfo {
  /** The tier's group id. */
  id: string;
  creator: Person;
  name: string;
  /** Per month, in cents (minor units). 0 = free. */
  price: number;
  currency: string;
  description: string;
  benefits: string[];
  position: number;
  /** Accepting new members. */
  open: boolean;
  /** Requests are granted automatically, without asking the creator (for free tiers). */
  auto: boolean;
  /** Sold through Gumroad: buy there, then send the license key from the receipt. */
  gumroad?: GumroadLink;
  /** Paid on chain: send the amount per month to `to` from your linked wallet, then send the transaction's hash. */
  onchain?: OnchainPrice;
  /** You offer this tier. */
  mine: boolean;
  /** For the creator: how many active members it has. */
  members?: number;
  /** Your own membership, if you have or had one. */
  membership?: { until: string; active: boolean };
  /** You asked to join and haven't been answered yet. */
  requested?: boolean;
}

/** A kind of badge a project gives: lasting recognition, never votes or access. */
export interface BadgeSeriesInfo {
  id: string;
  /** The maintainer who started it and signs its badges. */
  issuer: Person;
  name: string;
  /** A short symbol (an emoji) shown next to the name. */
  symbol: string;
  /** Its picture (wblob: reference), shown next to the holder's name instead of the symbol. */
  image?: string;
  description: string;
  /** How many there can ever be; missing: no limit. Fixed when the series was started. */
  limit?: number;
  /** checked: this node is in the project and its issuer maintains it; false: claimed, this node can't check. */
  project?: { id: string; name: string; checked?: boolean };
  /** Badges given so far. */
  given: number;
  /** The issuer signed more badges than the limit, or one number twice: provable from their own signatures. */
  broken: boolean;
  /** You started it. */
  mine: boolean;
  time: string;
}

/** One badge: number n of its series, signed by the issuer, passed on by its holders. */
export interface BadgeInfo {
  id: string;
  series: { id: string; name: string; symbol: string; image?: string; limit?: number; broken: boolean; project?: { id: string; name: string; checked?: boolean } };
  issuer: Person;
  n: number;
  holder: Person;
  /** Everyone who held it, from the first to today's holder. */
  holders: Person[];
  note: string;
  /** What it's for, e.g. the post an idea came from. */
  ref?: string;
  /**
   * A personal note from the issuer. `text` when it's public, or when you can open it (you were given the
   * badge, or gave it); `mayPublish`: you were given it, so you decide whether everyone reads it.
   */
  personal?: { text?: string; published: boolean; mayPublish: boolean };
  time: string;
  /** Not valid: over the series' limit, or a number the issuer gave twice. */
  invalid?: 'over-limit' | 'duplicate';
  /** A holder passed it on twice from the same point; the earlier transfer counts. */
  contested?: true;
  /** You hold it. */
  mine: boolean;
}

/** A wallet someone linked to their Weave identity: theirs, as the wallet itself signed. */
export interface WalletInfo {
  owner: Person;
  /** The address, with its checksum. */
  address: string;
  /** The wallet signed that it belongs to its owner; only verified wallets own treasuries. */
  verified: boolean;
  /** A smart wallet (a Safe, a Coinbase Smart Wallet): its contract confirmed the signature on chain. */
  contract?: true;
  time: string;
  mine: boolean;
}

/** How a project's income is divided, in basis points (10000 = 100%). */
export interface SplitInfo {
  /** standard, community, solo, free, or custom. */
  preset: string;
  shares: { makers: number; treasury: number; community: number; foundation: number };
  /** How the makers' part is divided; empty: equally among the maintainers. */
  makers: Array<{ person: Person; share: number }>;
  /** The community that gets the community part. */
  community?: string;
  by: Person;
  time: string;
  /** When it counts: a changed split waits a few days, so nobody is surprised by it. */
  from: string;
}

/** A board its person closed to their agents: its posts' ids and the files it names, so that an agent's door keeps all of it out. */
export interface AgentBoardInfo {
  space: SpaceRef;
  board: string;
  at: string;
  posts: string[];
  refs: string[];
}

/** Someone a split pays: a person, or the treasury of a project, community or the Weave Foundation. */
export interface RecipientInfo {
  kind: 'person' | 'project' | 'community' | 'foundation';
  /** Their did, or the space's id ('' while the foundation isn't set up). */
  id: string;
  name?: string;
  /** Missing while they have no verified wallet or treasury yet. */
  address?: string;
  /** In millionths of the income (1000000 = 100%). */
  share: number;
  part: 'makers' | 'treasury' | 'community' | 'foundation';
}

/** A project's split contract (0xSplits v2.2, owned by its treasury): pay it, and the money is divided as the split says. */
export interface SplitContractInfo {
  chain: { id: number; name: string; explorer: string };
  /** Where it is, or will be once deployed. */
  address: string;
  deployed: boolean;
  /** The transaction that deploys it; any wallet can send it. */
  deploy: { to: string; data: string };
  allocations: Array<{ address: string; share: number }>;
}

/** A ticketed event, like a live stream with an entry price. Tickets are paid into the show's own Safe (its hosts' wallets own it) until it's over. */
export interface ShowInfo {
  id: string;
  name: string;
  host: Person;
  project?: { id: string; name?: string };
  /** The room it happens in. */
  room?: string;
  starts: string;
  ends: string;
  /** Per ticket; `to` is the show's Safe. */
  price: OnchainPrice;
  capacity?: number;
  /** For the host: tickets sold. */
  sold?: number;
  hosts: Person[];
  /** How the money is paid out after the show; `address` is missing while someone has no wallet or treasury yet. */
  split: Array<{ to: string; name?: string; address?: string; share: number }>;
  safe: { address: string; threshold: number; deploy?: { to: string; data: string } };
  cancelled: boolean;
  /** Tickets let people in right now (from an hour before the start to the end). */
  open: boolean;
  mine: boolean;
  /** Your ticket, if you have one. */
  ticket?: { tx: string };
}

/** A ticket to a show: for its host every one sold (and requests that weren't let in, with the reason), for others their own. */
export interface TicketInfo {
  holder: Person;
  tx: string;
  /** The wallet it was paid from, and how much (smallest unit). */
  from?: string;
  value?: string;
  ok: boolean;
  reason?: string;
  request?: string;
}

/** What the show's Safe has to send to pay out (by the split) or pay back (to everyone who paid). The hosts sign it in their own wallets. */
export interface ShowSettlement {
  safe: string;
  /** What the Safe holds now, and what this sends (smallest unit). */
  balance: string;
  total: string;
  calls: Array<{ to: string; data: string }>;
  /** All of them as one Safe transaction (operation 1: a delegatecall to MultiSendCallOnly). */
  multiSend: { to: string; data: string; operation: number };
  /** The same for the Safe app's Transaction Builder: load it at app.safe.global, check, sign. */
  batch: unknown;
  /** Proposed in Weave: the hosts sign it here, in their wallets. */
  proposal: SafeProposalInfo;
}

/** How to pay a tier or show from your wallet without copying anything: a QR code for a phone wallet, or a transaction for a wallet in the browser. */
export interface PaymentRequestInfo {
  /** What it pays for, e.g. "a month of Editors". */
  what: string;
  chain: number;
  token: string;
  symbol: string;
  decimals: number;
  to: string;
  /** In the token's smallest unit. */
  amount: string;
  /** Your linked wallet: pay from it. */
  from: string;
  /** EIP-681 link (ethereum:…): show it as a QR code for a phone wallet. */
  uri: string;
  /** The same as a transaction for eth_sendTransaction. */
  tx: { from: string; to: string; data: string; chainId: string };
  /** The chain's block when asked: look for the payment from there (findPayment). */
  since: number;
}

/** A transaction for a Safe that its owners sign together in Weave; once enough signed, anyone sends `exec`. */
export interface SafeProposalInfo {
  id: string;
  title: string;
  safe: { address: string; label: string; threshold: number };
  chain: number;
  tx: { to: string; value: string; data: string; operation: 0 | 1; nonce: number };
  /** What owners sign: this hash, as typed data (eth_signTypedData_v4) or as a message. */
  hash: string;
  typedData: unknown;
  by: Person;
  time: string;
  signed: Array<{ person: Person; owner: string }>;
  /** Owners who haven't signed yet. */
  waiting: Person[];
  /** Enough signed: send this transaction (from any wallet) to run it on the Safe. */
  exec?: { to: string; data: string };
  /** You own the Safe (one of your wallets signs for it). */
  mine: boolean;
  signedByMe: boolean;
}

/** What someone thinks of an address or contract: endorse or block, and why; or, from its owners, that it's retired. People choose whose labels they follow. */
export interface LabelInfo {
  /** 'eip155:<chain id>:<address>' */
  target: string;
  label: 'endorse' | 'block' | 'retired';
  reason: string;
  by: Person;
  time: string;
  mine: boolean;
}

/** A project's (or community's) treasury: a Safe its maintainers' wallets own, and how a project's income is split. Weave holds no keys or money. */
export interface TreasuryInfo {
  /** The project or community. */
  project: { id: string; name: string };
  kind: 'project' | 'community';
  chain: { id: number; name: string; explorer: string };
  /** The Safe's address, computed before anything is deployed; missing until a maintainer has a verified wallet. */
  address?: string;
  /** How many of the owners must sign. */
  threshold: number;
  /** Maintainers with a verified wallet: they own the Safe. */
  owners: Array<{ person: Person; address: string }>;
  /** Maintainers without a verified wallet yet: not owners until they link one. */
  missing: Person[];
  split?: SplitInfo;
  /** A changed split, waiting for its notice to pass. */
  pending?: SplitInfo;
  presets: Record<string, { makers: number; treasury: number; community: number; foundation: number }>;
  /** Who the split in force pays, and how much: what flows between people and spaces can be read from. */
  recipients?: RecipientInfo[];
  /** The split contract's allocations (addresses sorted, millionths); parts without an address go to a maker. */
  allocations?: Array<{ address: string; share: number }>;
  /** The transaction that puts the Safe on chain; any wallet can send it, the Safe belongs to its owners alone. */
  deploy?: { to: string; data: string };
  /** The transaction that puts the project's split contract on chain (owned by the treasury): payments to it are divided by `allocations`. */
  splitDeploy?: { to: string; data: string };
  /** Its earlier addresses, retired when owners changed wallets: money still sent there is moved on with sweepRetired. */
  retired: Array<{ address: string; successor: string; time: string }>;
  /** Its latest public announcement has this address: people outside the space can pay it and name it in their splits. */
  announced: boolean;
  /** You maintain (or moderate) it and may change its split. */
  maintainer: boolean;
}

/** Someone asking to join one of your tiers. */
export interface MembershipRequestInfo {
  id: string;
  tier: { id: string; name: string };
  did: Did;
  name?: string;
  note: string;
  time: string;
  /**
   * For tiers sold through Gumroad: the license key they sent and what Gumroad
   * said (`ok` is missing until it was checked). Valid keys are let in automatically.
   */
  license?: { key: string; ok?: boolean; reason?: string; email?: string };
  /**
   * For tiers paid on chain: the transaction they sent and what the chain said
   * (`ok` is missing until it was read). Payments from their linked wallet are let in automatically.
   */
  payment?: { tx: string; ok?: boolean; reason?: string; months?: number };
}

/** A post naming you (or one of your agents) as co-author, waiting for your answer. */
/** Where an agent asks the Weave app to take its person: a space, its Link a repository dialog, or the Inbox. */
export interface AppOpen {
  what: 'space' | 'inbox' | 'post' | 'person' | 'keyvault' | 'service' | 'website';
  /** For keyvault: a project to hand something to there; for service: the project; for website: the project to launch it in; else the space to show. */
  space?: SpaceRef;
  /** For website: the release to launch (a website artifact of that project), for the Launch dialog to open filled in. The person launches it. */
  website?: { project: SpaceRef; id: string; name: string; tag: string };
  /** For service: one the project runs (its name or did), shown alone; else what to pick in its Add a service catalog (one Weave ships, a setup pack, a release), or nothing: the catalog. */
  service?: string;
  /** The person's agent that asked (its name, as it signs): said in the dialog, so they know why it's open. */
  askedBy?: string;
  /** For keyvault: which one (Keys & devices), ready to make the person's app there, or to hand the project a repository. */
  keyvault?: { name: string; title: string };
  /** For post: the post to show. */
  post?: { id: string; title: string };
  /** For person: whose hub to show. */
  person?: { did: Did; name?: string };
}

/**
 * A post an agent pointed you to: shown with weave_show, or written as a link in
 * a Claude Code session Weave follows. Kept on this computer only, for the
 * Mentions panel; never signed or sent anywhere.
 */
export interface MentionInfo {
  id: string;
  time: string;
  /** The post as it was when mentioned, shown like on a board. */
  post: PostInfo;
  /** weave_show by an agent, or a link in a Claude Code session. */
  source: 'agent' | 'claude-code';
  /** The agent that showed it (weave_show). */
  agent?: string;
  /** For claude-code: the session (with its name, once it has one), and the folder it works in. */
  session?: { id: string; name?: string; folder?: string };
  /** What the agent said about it (weave_show). */
  note?: string;
}

/**
 * A session, as a tool or the app names it: its provider (default claude-code) and id, plus what's known about it.
 * Where no session has that id, a session's name does as well ("Skala").
 */
export interface SessionRef {
  provider?: string;
  id: string;
  /** The provider's other id for it, e.g. the Claude app's local_… id. */
  host?: string;
  folder?: string;
  /** Set by the agent API for a session that reaches the node with an agent token: its agent and machine. */
  agent?: string;
  machine?: string;
}

/** A work item on a session's stack: the post as it is now, shown like on a board. */
export type StackPost = PostInfo;

/**
 * An agent session and its stack of work items: the top one is what it's on
 * now, the ones below wait for it. Kept sealed to you, on all your devices.
 */
export interface SessionInfo {
  provider: string;
  id: string;
  host?: string;
  folder?: string;
  /** What it goes by: "name · about" once it has named itself, else its title with the provider. */
  title?: string;
  /** Its permanent name, chosen once by the session (unique among your sessions); only you rename it. */
  name?: string;
  /** One line on what it specializes in. */
  about?: string;
  /** Its job at length. */
  description?: string;
  /** Its title with the provider (the Claude app's sidebar title), when known. */
  providerTitle?: string;
  /** Top first. A post you can no longer see is listed by id only. */
  stack: Array<{ post: StackPost | { id: string; missing: true }; since: string }>;
  /** When its stack last changed. */
  time: string;
  /** When the session last did something (its transcript was written), if Weave can tell. */
  active?: string;
  /** Its job: your daily driver (plans and hands out work) or a worker (takes work items). */
  role?: 'driver' | 'worker';
  /** The projects whose items it takes; none means any. */
  projects?: SpaceRef[];
  /** Its avatar (Weave avatar), so it's known again; none: the one its name makes. */
  avatar?: Record<string, number>;
  /** It takes new work items, from the app (Ctrl+click) and from your driver. */
  available?: boolean;
  /** The item it last finished. */
  last?: { post: StackPost | { id: string; missing: true }; time: string };
  /** You archived it in its harness (the Claude app): left out of your sessions and workers until you unarchive it. */
  archived?: true;
  /** You hid it in Weave: left out the same way, until you unhide it. */
  hidden?: true;
  /** Where it runs: this computer (id "local") or one of the Claude app's remote environments, an SSH machine say. */
  machine?: { id: string; name: string; kind: string; host?: string };
  /** The agent key it acts with, when it reaches this node with an agent token; none: this computer's daemon. */
  agent?: string;
}

/** Where to work on an item: its latest session, or the folders known for its project, and the message to start with. */
export interface WorkTarget {
  post: PostInfo;
  /** The latest session with this item on its stack, if any. */
  session?: SessionInfo;
  /** Folders on this computer known for the item's project, most likely first. */
  folders: string[];
  /** The message for the session: the item, its address, and its starting prompt. */
  text: string;
}

/** A routine: a trigger and a work item it creates (see core routines.ts), with when it last and next fires. */
export interface RoutineInfo {
  id: string;
  name: string;
  on: boolean;
  trigger: { type: 'schedule'; days: number[]; time: string } | { type: 'first-start' };
  create: { board: string; title: string; text?: string; prompt?: string };
  space: SpaceRef;
  /** The latest item it made. */
  last?: { post: string; occurrence: string; time: string };
  /** When it next fires (scheduled routines that are on). */
  next?: string;
}

/** Your desk: the private project where your journal, ideas and routines live, and its folder here. */
export interface DeskInfo {
  space: SpaceRef;
  /** The folder on this computer where your daily driver's sessions run. */
  folder?: string;
  /** Your daily driver: the session your desk's items go to (the first one that took one on). */
  driver?: SessionRef;
}

/** Whether Weave follows your Claude Code sessions for links to posts. */
export interface ClaudeCodeFollow {
  on: boolean;
  /** Where Claude Code keeps its transcripts here, and whether it exists. */
  dir: string;
  found: boolean;
}

/** One of your agents asking to sign more kinds of events; you allow or decline it in the Inbox. */
export interface PermissionRequest {
  id: string;
  agent: string;
  /** The kinds it asks for (only those it doesn't have yet); none when it asks for repositories instead (hand). */
  kinds: string[];
  /** For the kinds among them that aren't Weave's own: the lenses of your boards that write each, by name (as they were when it asked). */
  lenses?: Record<string, string[]>;
  /** Asking you to hand a project resources (repositories) your keyvault's app reaches: allowing hands them, with what it has. */
  hand?: { keyvault: string; title: string; platform: string; app: string; project: { id: string; name: string }; resources: string[] };
  /** What it wants to do with them, in its words. */
  reason: string;
  time: string;
  state: 'pending' | 'allowed' | 'declined';
}

export interface CoauthorRequest {
  post: { id: string; short: string; title: string; space?: SpaceRef };
  by: Actor;
  /** Set when it names your agent rather than you. */
  agent?: string;
  time: string;
}

/** A live room in a project: a host shares the project's app, players use it through a tunnel. */
/** The newest Weave version this node knows of, and whether it's newer than the one running. */
export interface UpdateInfo {
  current: string;
  latest?: {
    version: string;
    /** Where to get it: the GitHub release page, or the release post in Weave. */
    url?: string;
    /** The release post, for opening it in Weave. */
    post?: string;
    /** What's new (Markdown). */
    notes?: string;
    published?: string;
    /** weave: a release post signed by a maintainer of the Weave project; github: the repository's releases. */
    source: 'weave' | 'github';
    /**
     * The app can install this version itself: a maintainer released it as the project's artifact, with this file for
     * this computer and its SHA-256 (updateFetch gets and checks it). Missing: only a download link.
     */
    install?: UpdateFile;
  };
  newer: boolean;
  /** Download new versions in the background (the setting; managed Updates=false turns everything off). */
  auto?: boolean;
  /** A new version downloaded and checked, waiting to be installed (updateState says how a download is going). */
  ready?: UpdateReady;
}

/** A release file of the Weave desktop app for this computer, as its maintainer signed it. */
export interface UpdateFile {
  /** The artifact's release (its weave.app event). */
  artifact: string;
  tag: string;
  file: string;
  sha256: string;
  size?: number;
}

/** A new version downloaded and checked against its maintainer's SHA-256: in <home>/updates, for the app to install. */
export interface UpdateReady {
  version: string;
  file: string;
  path: string;
  size: number;
  /** As electron-updater wants it (base64), computed over the checked file. */
  sha512: string;
  /** Who delivered it (the file matched either way). */
  by: string;
}

/** How getting a new version is going: downloading (so far, of total), ready, or why it failed. */
export interface UpdateState {
  version?: string;
  state: 'idle' | 'downloading' | 'ready' | 'failed';
  done?: number;
  total?: number;
  error?: string;
  ready?: UpdateReady;
}

/** How a room's handler reaches the app API on this computer (see appapi.ts): set in its environment when Weave starts it. */
export interface AppEnv {
  WEAVE_API: string;
  WEAVE_TOKEN: string;
  WEAVE_PROJECT: string;
  WEAVE_WEBSITE?: string;
}

/** A person as the app API shows them to an app. */
export interface AppPerson {
  did: Did;
  name?: string;
  /** The host: whoever runs the app on this computer. */
  host: boolean;
  member: boolean;
  maintainer: boolean;
}

export interface WebsiteInfo {
  id: string;
  project: SpaceRef;
  name: string;
  host: Person;
  /** A service offers it (its key and name): the room is there while that service runs. */
  offeredBy?: { did: Did; name?: string };
  /** The release it runs, when it was launched from one: its project's artifact (its name, if that project is known here). */
  from?: { project: { id: string; name?: string }; release: string; tag: string; name?: string };
  /** Yours, running the release's program on this computer with your rights: the consent that lets it (withdrawProgramConsent ends it). */
  program?: { file: string; sha256: string; consent: string };
  /** Your room service runs it on this device. */
  mine: boolean;
  open: boolean;
  /** You are invited (every participant, or named people). */
  mayJoin: boolean;
  /** A ticketed room: the show whose ticket holders get in while it's on, and tiers whose members do. */
  show?: string;
  groups?: Array<{ id: string; name?: string }>;
  /** You joined it (players) or are hosting it right now (host). */
  joined: boolean;
  /** Players: accepted by the host. Host: listening for players. */
  connected: boolean;
  /** Who is in it right now, as far as you can see (only once you're in). */
  peers: Person[];
  /** The label of your ▶ button, and (where it runs) whether what answers it answers on its port. */
  service?: { id: string; label: string; ready: boolean };
  /** What ▶ opens, once there is something to open. */
  url?: string;
  time: string;
}

/** A message in a room's chat: never stored, gone when the room ends. */
export interface WebsiteChatMessage {
  id: string;
  by: Person;
  text: string;
  time: string;
  mine: boolean;
}

/** A direct chat with a friend. */
export interface ChatInfo {
  /** The chat as a space: use its id with messages, say and react. */
  space: SpaceInfo;
  peer: Person;
  /** Still friends; if not, the chat is read-only. */
  friend: boolean;
  last?: { text: string; time: string; mine: boolean };
}

/** Someone a project's maintainers are asked about. */
export interface Admission {
  project: SpaceRef;
  did: Did;
  name?: string;
  group: SpaceRef;
  /** join: they joined an invited group · leave: they left the group they came through. */
  change: 'join' | 'leave';
}

export interface MemberInfo {
  did: Did;
  name?: string;
  invitedBy?: Did;
  invitedByName?: string;
  /** The invite they came in with (its id): which of your links brought them. */
  invite?: string;
  /** Project participants who came in through a group. */
  via?: SpaceRef;
  maintainer?: true;
  since: string;
  /** Time of their latest event in the space. */
  lastActive?: string;
  /** Names of their agents seen acting in the space. */
  agents: string[];
  /** In a space with a company attestor: who the company says they are, until when (and from which company computer). */
  attested?: { subject: string; email?: string; groups: string[]; until: string; device?: { subject: string; serial: string; validTo?: string } };
  /** A company-owned identity: its company's name. */
  company?: string;
}

export interface Person {
  did: Did;
  name?: string;
}

/** Someone's hub (their profile page) as this node sees it. */
export interface Profile {
  did: Did;
  name?: string;
  /**
   * Their web address, like a post's: http://weave.localhost:7710/@phil~fP5Q3XPCFjz1.
   * Wherever Weave takes a person, it takes this too, so it names them exactly.
   */
  url: string;
  theme: Theme;
  /** Their avatar (Weave avatar): their figure as parts and numbers; none, and they show as the figure their key makes. */
  avatar?: Record<string, number>;
  /** Their agents' avatars, by the agent's name (a screen for a head); the others show as their default. */
  agentAvatars?: Record<string, Record<string, number>>;
  me: boolean;
  /** I follow them. */
  following: boolean;
  /** They follow me. */
  followsMe: boolean;
  blocked: boolean;
  muted: boolean;
  /** In your address book (added by contact link). */
  contact: boolean;
  /** Number of public posts. */
  posts: number;
  /** Projects they show publicly. */
  projects: PublicProject[];
  /** Accounts elsewhere they show on their hub, checked (one whose proof doesn't hold isn't shown). */
  accounts?: Array<{ platform: string; handle: string; url?: string; verified?: true }>;
  /** A company-owned identity: the company that holds it (unconfirmed: it says so, but this node can't see the company vouch for it). */
  company?: { did: Did; name?: string; frozen?: true; unconfirmed?: true };
  /** Their other identities, where both sides say so. */
  links: LinkInfo[];
}

/**
 * Someone's imprint (Impressum): who is behind their hub, as the law where they live asks them to say it. Kept by the
 * person themself, public like their profile; the latest version counts.
 */
export interface ImprintInfo {
  did: Did;
  /** The imprint's text (Markdown). */
  text: string;
  /** When this version was set. */
  time: string;
}

/** What the address book picker found: a person, or a post (projects and issues are posts too). */
export type Found = { person: Profile; post?: undefined } | { post: PostInfo; person?: undefined };

/** The picker's tabs: people, projects, or the other posts (issues, ideas, proposals). */
export type FoundKind = 'people' | 'projects' | 'posts';

/** Where the company's node streams its audit (stage 12), without secrets. */
export interface AuditStreamInfo {
  id: string;
  kind: AuditSinkInput['kind'];
  target: string;
  /** Lines sent so far (of the last 31 days). */
  sent: number;
  lastSent?: string;
  problem?: string;
}

/** One event of a space, for a legal search (stage 12). */
export interface ExportLine {
  id: string;
  time: string;
  kind: string;
  by: Did;
  byName?: string;
  signer: Did;
  agent?: string;
  body: Json;
  /** A post deleted (hidden) later, and when. */
  deleted?: string;
  /** A post edited later: the times of its edits. */
  edited?: string[];
}

/** A company account's sign-in (stage 13). */
export interface SignInStatus {
  /** It is a company account. */
  company: boolean;
  name?: string;
  /** The company account it signed in with. */
  account?: string;
  tokenUntil?: string;
  /** It renews by itself (a refresh token). */
  renews?: boolean;
  /** The company vouches for it until then. */
  vouchedUntil?: string;
  problem?: string;
}

/** The admin console (stage 12). */
export interface ConsoleInfo {
  on: boolean;
  url?: string;
  port?: number;
  clientId?: string;
  /** Right after turning it on: a link that lets one person in once, before sign-in is set up. */
  operatorLink?: string;
}

/** The company's SCIM directory (stage 12). */
export interface ScimInfo {
  on: boolean;
  port?: number;
  /** People the user management adds get their invitation by email. */
  invite?: boolean;
  /** Only right after turning it on: the bearer token for the user management's settings. */
  token?: string;
  users: Array<{ userName: string; displayName?: string; active: boolean; groups: string[]; did?: Did; name?: string }>;
  groups: Array<{ name: string; members: number }>;
}

/** One identity's link to another (stage 10). */
export interface LinkInfo {
  did: Did;
  name?: string;
  /** linked: both say so · waiting: only this side so far · asked: only the other side · refused: a company doesn't allow it. */
  state: 'linked' | 'waiting' | 'asked' | 'refused';
  since: string;
  /** When it stopped counting going forward: the company froze one side (it stays as history). */
  until?: string;
  /** The other side is company-owned (unconfirmed: as it says, not seen vouched for here). */
  company?: { did: Did; name?: string; unconfirmed?: true };
  /** Sealed into this space rather than public. */
  space?: string;
}

export interface CreateCompanyInput {
  name: string;
  provider: { kind: 'local' } | { kind: 'vault'; address: string; key: string; mount?: string; jwt?: { mount?: string; role: string } } | { kind: 'azure'; vault: string; key: string; tenant?: string; clientId?: string; authority?: string } | { kind: 'aws'; region: string; key: string; role?: string; endpoint?: string; sts?: string } | { kind: 'gcp'; key: string; workload?: string; endpoint?: string; sts?: string };
  /** The company's sign-in (OIDC): the issuer, and the audience its tokens name. */
  issuer: string;
  audience: string;
  /** The sign-in group whose members administer the company. */
  admins: string;
  hours?: number;
  ttlMinutes?: number;
  graceHours?: number;
}

export interface CompanyInfo {
  did: Did;
  name: string;
  /** The company group: everyone the company vouches for. */
  group: { id: string; name: string };
  /** This node is the company's own. */
  runsHere: boolean;
  /** You administer it (or are it). */
  admin: boolean;
  admins?: string;
  /** Sign-in groups of the console's auditors (read everything) and helpdesk (set people up), stage 15. */
  auditors?: string;
  helpdesk?: string;
  links: boolean;
  /** What the company's accounts may do (published, so every node holds them to it). */
  policy: CompanyPolicy;
  /** How long company spaces keep things, in days. */
  retention: { minDays?: number; maxDays?: number };
  /** Projects and groups with their own retention (stage 15): space id → days. */
  spaceRetention: Record<string, { minDays?: number; maxDays?: number }>;
  /** Company chats between colleagues. */
  chats: Array<{ space: string; name: string; people: string[] }>;
  maps: Array<{ group: string; space: string; spaceName: string; role: 'member' | 'maintainer' }>;
  /** Contacts a new account starts with. */
  start: string[];
  spaces: Array<{ id: string; kind: SpaceKind; name: string }>;
  requests: Array<{ id: string; by: Did; byName?: string; time: string; action: string; done: boolean; error?: string }>;
}

/** What someone may do in the admin console (stage 15). */
export type ConsoleRole = 'admin' | 'auditor' | 'helpdesk';

/** An agent of one of the company's people, and where it may act (stage 15). */
export interface CompanyAgentInfo {
  did: Did;
  name: string;
  person: Did;
  personName?: string;
  spaces: Array<{ id: string; name: string; approved: boolean }>;
}

/** A person's company computer as the company last saw it (stage 15). */
export interface CompanyDeviceInfo {
  did: Did;
  name?: string;
  /** The company vouches only for sign-ins from its computers. */
  required: boolean;
  device?: { subject: string; serial: string; validTo?: string };
  vouched: boolean;
  vouchedUntil?: string;
  /** Why their last sign-in wasn't vouched for. */
  problem?: string;
  problemTime?: string;
}

/** An account elsewhere someone said is theirs, as its platform's verifier finds it. */
/** One of your accounts elsewhere, and where you said it's yours: on your hub (everyone sees it), in spaces (their members). */
export interface MyAccountInfo {
  platform: string;
  handle: string;
  proof: string;
  url?: string;
  verified?: boolean;
  hub: boolean;
  spaces: SpaceRef[];
}

export interface AccountInfo {
  who: Actor;
  platform: string;
  handle: string;
  proof: string;
  /** Its page there, if its verifier says where. */
  url?: string;
  /** The proof holds (true) or doesn't (false); missing when it couldn't be checked (yet). */
  verified?: boolean;
}

import type { PlatformInfo } from './verifiers.ts';
export type { PlatformInfo };
export interface ProfileInput {
  name?: string;
  theme?: Partial<Theme>;
  /** Your avatar's figure (Weave avatar), or null for the one your key makes. */
  avatar?: Record<string, number> | null;
  /** Your agents' avatars, by name: a figure, or null for their default again. Agents not named keep theirs. */
  agentAvatars?: Record<string, Record<string, number> | null>;
}

/** Who did something: the person, and the agent if one acted for them. */
export interface Actor {
  did: Did;
  name?: string;
  agent?: string;
  /** The session the agent wrote it in, by its name (the session itself stays its person's). */
  session?: { name: string };
}

export interface ReactionInfo {
  emoji: string;
  count: number;
  /** You (or one of your agents) reacted with this. */
  mine: boolean;
  /** Display names of who reacted, agents as "Martin · forge". */
  by: string[];
}

export interface ChannelInfo {
  name: string;
  topic: string;
  last?: string;
}

export interface ReplyInfo {
  id: string;
  by: Actor;
  text: string;
  time: string;
}

export interface ThreadInfo {
  id: string;
  /** First characters of the id; enough to refer to it in the CLI. */
  short: string;
  by: Actor;
  title: string;
  text: string;
  time: string;
  active: string;
  replies: ReplyInfo[];
}

export interface MessageInfo {
  id: string;
  short: string;
  by: Actor;
  text: string;
  time: string;
  channel: string;
  /** The message this one answers, if it is still known. */
  replyTo?: { id: string; by: Actor; text: string };
  reactions: ReactionInfo[];
  /** It announces something live: a website opened (its id, or the service hosting it) or a version offered (its artifact id). */
  announce?: { kind: 'website' | 'release'; id: string };
  /** A file or image attached: its blob (wblob: reference, read with blob) and its name, size and media type. The text may be empty then. */
  file?: Attachment;
  /** It sends a widget (weave.widget): this message is one instance of it (widgetView). Its text is empty. */
  widget?: { title: string; name: string; app: { project: string; release: string; tag: string }; height: number };
}

export interface IssueInfo {
  id: string;
  short: string;
  by: Actor;
  title: string;
  text: string;
  labels: string[];
  status: IssueStatus;
  assignee?: Actor;
  time: string;
  replies: ReplyInfo[];
}

export interface ProposalInfo {
  id: string;
  short: string;
  by: Actor;
  title: string;
  text: string;
  deadline: string;
  time: string;
  yes: number;
  no: number;
  abstain: number;
  voted: number;
  eligible: number;
  quorum: number;
  quorumReached: boolean;
  closed: boolean;
  passed: boolean;
  /** How your vote counts: directly, or through the participant you delegated to. */
  myVote?: { choice: Choice; via?: Actor };
  replies: ReplyInfo[];
}

/** Anything you can say in a group or project: where, and optionally an agent to sign with. */
export interface InSpace {
  space: string;
  as?: string;
}

/** Work that only happens in projects. */
export interface InProject {
  project: string;
  as?: string;
}

export interface Social {
  following: Person[];
  followers: Person[];
  friends: Person[];
  blocked: Person[];
  muted: Person[];
}

export type Edge = 'follow' | 'block' | 'mute';

export interface EdgeInput {
  edge: Edge;
  /** A did:key or a known profile name. */
  who: string;
  on: boolean;
  /** Seal the edge so only your own nodes can read it. Default: public for follow, private for block and mute. */
  private?: boolean;
}

/**
 * What the CLI, the desktop app and agents can do with a node. Implemented
 * locally by WeaveNode and remotely, over the daemon's HTTP API, by ApiClient.
 *
 * A group is a collection of people with its own chat. A project is something
 * being built: participants (people and whole groups) chat, discuss, vote and
 * work on issues, and maintainers decide who takes part.
 */
export interface Backend {
  whoami(): Promise<Whoami>;
  publish(input: PublishInput): Promise<FeedItem>;
  feed(query?: FeedQuery): Promise<FeedItem[]>;
  addAgent(name: string, permissions: string[]): Promise<AgentInfo>;
  join(topic: string): Promise<void>;
  status(): Promise<Status>;
  /** Calls `onItem` for every newly accepted event this node can read, until `signal` aborts. */
  watch(onItem: (item: FeedItem) => void, signal: AbortSignal): Promise<void>;

  // groups and projects
  spaces(kind?: SpaceKind): Promise<SpaceInfo[]>;
  createGroup(name: string): Promise<SpaceInfo>;
  /** A new project, yours (you found it). An agent (as) may start one for you with the weave.space.create permission. */
  createProject(input: { name: string; description?: string; as?: string }): Promise<ProjectInfo>;
  /** An invite link for a group (any member) or a project (maintainers), valid for `hours`. */
  invite(space: string, hours?: number, options?: InviteOptions): Promise<string>;
  /** Join with an invite link; with a link that needs the inviter's OK, ask to be let in (`note` goes with the request). */
  joinSpace(invite: string, note?: string): Promise<SpaceInfo>;
  /** What an invite or knock link says and where you stand with its space, without joining: for the card and the "Join?" dialog. */
  lookAtInvite(link: string): Promise<InviteLook>;
  /**
   * Onboarding links (idea bZFDCQNT): one short link that makes the account, the friendship and the memberships, and opens
   * the project. Make one for a project you may invite to; its plan goes sealed to a storage node, with an open preview.
   */
  createOnboardLink(input: OnboardLinkInput): Promise<OnboardLinkInfo>;
  /** Your onboarding links, newest first, with their uses. */
  onboardLinks(): Promise<OnboardLinkInfo[]>;
  /** Take one back: it stops, and its invites close (who came in stays). */
  revokeOnboardLink(code: string): Promise<void>;
  /** What an onboarding link holds, before following it: who invites, to what, and what's done already. */
  lookAtOnboardLink(link: string, storage?: string): Promise<OnboardLook>;
  /** Your quick starts: links you followed or made, each to its project and its game (/play/<code>, My games). */
  playLinks(): Promise<PlayLinkInfo[]>;
  /** No longer a quick start; the link and your memberships stay. */
  removePlayLink(code: string): Promise<void>;
  /** Follow an onboarding link with the Weave you have: the creator as a contact, its spaces joined; the space to open comes back. */
  followOnboardLink(link: string, storage?: string, options?: { counted?: boolean }): Promise<{ open?: SpaceInfo; target?: OpenTarget; joined: SpaceInfo[]; welcome?: string; play?: true }>;
  /** People asking to join with your links that need your OK. */
  knocks(): Promise<KnockInfo[]>;
  /** Let someone in (or turn them away) who asked with your link. */
  answerKnock(input: { knock: string; accept: boolean }): Promise<void>;
  /** Maintainers: limit who reads and writes a board, by name or did:key, and groups as "group:<name>"; null opens it to everyone. */
  setBoardAccess(input: { project: string; board: string; read?: string[] | null; write?: string[] | null }): Promise<BoardInfo[]>;
  members(space: string): Promise<MemberInfo[]>;
  /** A pairing code (for a QR code) that lets a phone use this node; valid for ten minutes, once. Needs the node online. */
  pairPhone(): Promise<{ link: string; expires: string }>;
  /** Phones paired with this node, and whether each is connected right now. */
  phones(): Promise<Array<{ key: string; name: string; paired: string; lastSeen?: string }>>;
  /** Unpair a phone: it's disconnected at once and refused from then on. */
  unpairPhone(key: string): Promise<void>;
  /** Follow a project's board, or stop: its posts come to your Home and notify you. Private, like Home visibility. */
  followBoard(input: { project: string; board: string; on: boolean }): Promise<BoardInfo[]>;
  /** Show a community or project on your Home, or not. Private: sealed to you, it follows you to your other devices. */
  setHomeVisibility(input: { space: string; visible: boolean }): Promise<SpaceInfo>;
  /** Leave a group, project or community: you stop receiving it, and its key rotates. The owner hands it over first. */
  leave(space: string): Promise<void>;
  /** The owner makes another member the owner (in projects and communities also a maintainer). */
  handOver(input: { space: string; to: string }): Promise<SpaceInfo>;
  /** Owner (groups) or maintainers: close a space (kept, read-only) or open it again. */
  closeSpace(input: { space: string; closed: boolean }): Promise<SpaceInfo>;
  /** Maintainers or moderators: how long a board's posts stay after their last activity (keepDays), and how much it may hold (maxMB); null for no limit. */
  setBoardRule(input: { space: string; board: string; keepDays?: number | null; maxMB?: number | null }): Promise<BoardInfo[]>;
  /** The owner: from now on, a company's key service holds half of every key of this space (it rotates the key now). */
  manageSpace(input: {
    space: string;
    provider: { kind: 'local' } | { kind: 'vault'; address: string; key: string; mount?: string; jwt?: { mount?: string; role: string } } | { kind: 'azure'; vault: string; key: string; tenant?: string; clientId?: string; authority?: string } | { kind: 'aws'; region: string; key: string; role?: string; endpoint?: string; sts?: string } | { kind: 'gcp'; key: string; workload?: string; endpoint?: string; sts?: string };
    ttlMinutes?: number;
    graceHours?: number;
    attestor?: string;
    /** A company space: the company group whose attestations count here (stage 10). */
    company?: string;
  }): Promise<SpaceInfo>;
  /** A space's governance, oldest first: who joined, left or was removed, keys, settings, attestations, shreds, escrows opened. No content, no secrets. */
  audit(input: { space: string; since?: string; until?: string }): Promise<AuditLine[]>;
  /** An employee: leave your recovery words with the company (sealed; only its key service opens them). */
  escrowRecovery(input: { space: string; words: string }): Promise<void>;
  /**
   * Those who manage a company space: open an employee's escrowed words (through the key service; it's in the audit).
   * With `for` (a new computer's recovery request), the words are boxed to it and only it opens them: a recovery
   * answer. For a company-owned identity that's the only way.
   */
  openEscrow(input: { space: string; person: string; for?: string }): Promise<string>;
  /** On the company's own node: create the company (its group, under its key service, vouching through its sign-in). */
  createCompany(input: CreateCompanyInput): Promise<CompanyInfo>;
  /** The company this node runs, or the one you belong to. */
  company(): Promise<CompanyInfo | undefined>;
  /** The company does it; an admin asks the company to (it's carried out by the company's node, and in the audit). */
  companyAction(action: CompanyAction): Promise<CompanyInfo>;
  /** The company or an admin: a link that sets up a new company account (default: valid 30 days). */
  enrollLink(input?: { days?: number }): Promise<string>;
  /** Say this identity is also that one (a person, or a contact link); both have to. Public, or sealed into a space. `on: false` ends it. */
  link(input: { who: string; space?: string; on?: boolean }): Promise<LinkInfo[]>;
  /** A person's links to other identities (yours by default), as this node can see them. */
  links(who?: string): Promise<LinkInfo[]>;
  /** On the company's node: send the audit of the company's spaces, as it happens, to the company's security tools. */
  addAuditStream(input: AuditSinkInput): Promise<AuditStreamInfo[]>;
  removeAuditStream(id: string): Promise<AuditStreamInfo[]>;
  auditStreams(): Promise<AuditStreamInfo[]>;
  /** Those who manage a space: everything it holds, as JSON lines, deleted and edited posts included (marked): for legal searches. */
  exportSpace(input: { space: string; since?: string; until?: string }): Promise<ExportLine[]>;
  /** On the company's node: serve SCIM to the company's user management (the token is shown once), or stop. */
  setScim(input: { on: boolean; port?: number; invite?: boolean }): Promise<ScimInfo>;
  /** On the company's node: send a new colleague their invitation by email (stage 14). */
  inviteByEmail(input: { to: string; by?: string; days?: number }): Promise<{ to: string; joinUrl: string }>;
  /** The company's directory as its user management provisioned it. */
  scim(): Promise<ScimInfo>;
  /** A company account: sign in with your company account again, in the browser (stage 13). */
  companySignIn(): Promise<SignInStatus>;
  /** A company account: whether it's signed in, until when, and whether it renews by itself. */
  signInStatus(): Promise<SignInStatus>;
  /** A backup of this home into an empty folder: its files and a consistent copy of its database (stage 14). */
  backup(input: { to: string }): Promise<{ to: string; files: number; bytes: number; keystore: KeystoreKind; note?: string }>;
  /** Save your Weave as one encrypted file, into a folder (or as a file ending in .weavebackup): only your recovery words open it. */
  saveBackup(input: { to: string }): Promise<BackupInfo>;
  /**
   * Answer an always-on node's request (stage 18): its key may host your rooms, and it gets your encryption keys and
   * spaces (but direct chats), boxed to it. The answer goes back to the node (weave node join).
   */
  linkNode(input: { request: string }): Promise<{ answer: string; key: Did; name: string }>;
  linkBrowser(input: { url: string; storage?: string; name?: string }): Promise<{ link: string; name: string; key: Did }>;
  /** Where this computer can keep the home key (stage 17): the operating system's keystore and the hardware ones it has. */
  keystores(): Promise<Array<{ keystore: KeystoreKind; name: string; ready: boolean; why?: string; current: boolean }>>;
  /** Keep the home key somewhere else (stage 17): `os` for the operating system's keystore. */
  moveHomeKey(input: { to: 'os' | Exclude<KeystoreKind, 'kms'> }): Promise<{ from: KeystoreKind; to: KeystoreKind }>;
  /** On the company's node: a new one-time link into the admin console, for an operator. */
  consoleOperatorLink(): Promise<string>;
  /** On the company's node: serve the admin console (a web app for the company's admins), or stop. Gives a one-time operator link. */
  setConsole(input: { on: boolean; port?: number; url?: string; clientId?: string; clientSecret?: string }): Promise<ConsoleInfo>;
  consoleInfo(): Promise<ConsoleInfo>;
  /** Those who manage a space: approve an agent or service to act there (person/name, or its key), or no longer. */
  approveAgent(input: { space: string; agent: string; on?: boolean }): Promise<SpaceInfo>;
  /** What people's agents and services may do in a space (those who manage it): who counts, and which kinds they may write. */
  setVisitors(input: { space: string; agents?: VisitorRule; services?: VisitorRule }): Promise<SpaceInfo>;
  /** Company spaces this agent of yours may not see (not approved there). The MCP server keeps them out of its answers. */
  agentBlocked(agent: string): Promise<Array<{ id: string; name: string }>>;
  /** The owner: a legal hold until a date (nothing shredded or forgotten); a past date lifts it. */
  setHold(input: { space: string; until: string; reason?: string }): Promise<SpaceInfo>;
  /** Keep a place only on your computers: no browser of yours or always-on node gets it, so no storage node learns of it. */
  setDevicesOnly(input: { space: string; on: boolean }): Promise<SpaceInfo>;
  /** Who holds a space for others: everyone, or its maintainers alone (those who manage it decide; everyone sees it). */
  setServing(input: { space: string; who: 'everyone' | 'maintainers' }): Promise<SpaceInfo>;
  /** Maintainers: who gets the project's releases as a guest, through the lenses of it pinned elsewhere (channels.ts). */
  lensGuests(project: string): Promise<LensGuestsInfo>;
  /** Maintainers: let a guest in to the project's releases, or take them off (no new key: they get nothing new). */
  setLensGuest(input: { project: string; did: string; on: boolean }): Promise<LensGuestsInfo>;
  /** Maintainers: guests wait for an OK (ask) or are let in as they knock. */
  setGuestsAskFirst(input: { project: string; ask: boolean }): Promise<LensGuestsInfo>;
  /** Whether this node holds a space (or, without one, every space) for others, or only looks up its meeting points. */
  setQuiet(input: { space?: string; on: boolean }): Promise<SpaceInfo | undefined>;
  /** Sign in with your company: hand an OIDC ID token to the space's attestor (and use it for the key service). */
  signIn(input: { space: string; idToken: string }): Promise<void>;
  /** Unlock a managed space's keys with its key service now (they unlock by themselves too). */
  unlockSpace(space: string): Promise<SpaceInfo>;
  /** The owner: destroy the company key: every copy of everything sealed under it becomes unreadable. */
  destroyCompanyKey(space: string): Promise<void>;
  /** Whoever manages the space: carry forward what its rules still keep, then have everyone delete the keys of the epochs that ended before `before`. */
  shred(input: { space: string; before: string }): Promise<{ epochs: number[]; carried: number }>;
  /** "Keep this": counts as activity on the post, so its time starts again (its author, or those who manage the space). */
  keepPost(target: string): Promise<PostInfo>;
  /** Your posts that others will forget within the next 14 days. */
  fading(): Promise<PostInfo[]>;
  /** The copies from before: who still holds one of yours, and what you hold for others. */
  keepers(): Promise<KeepersInfo>;
  /** The copies friends hold of yours go, all of them or one person's: each is told when you next meet. Save a backup first. */
  letCopiesGo(input?: { who?: string }): Promise<KeepersInfo>;
  /** Let go of what you hold for one person, or for everyone. It may be their only copy. */
  dropKept(input?: { who?: string }): Promise<KeepersInfo>;
  /** A space whose members hold its content between them: ask them for the 30 days before `before` (default: before the oldest post held). */
  fetchOlder(input: { space: string; before?: string }): Promise<{ since: string; until: string }>;
  /** Owner (groups) or maintainers: what newcomers get to read (all, 30d, joining). */
  setHistory(input: { space: string; history: HistorySetting }): Promise<SpaceInfo>;
  /** Group founder or project maintainer: remove someone and rotate the key. */
  removeMember(space: string, who: string): Promise<void>;

  // GitHub: repositories that follow a space's membership
  // services: code you run under keys of their own, with exactly the rights their contracts declare
  /** Run a new service on this node: its own key, its contract's rights, in these spaces, started with `command`. */
  /**
   * A service: your code under a key of its own, an applet (a project's release, `artifact`, with the contract its
   * manifest declares; running it needs `approve`), or one Weave ships (`builtin: 'website'`).
   */
  addService(input: { name?: string; description?: string; icon?: string; spaces?: string[]; node?: string; builtin?: Builtin; artifact?: { project: string; tag?: string }; from?: { catalog: string; app: string }; approve?: boolean; settings?: Record<string, string>; settingsIn?: string; shipped?: string }): Promise<ServiceInfo>;
  /** A project's releases, newest first: what a room can run. */
  artifacts(project: string): Promise<ArtifactInfo[]>;
  /**
   * A website of your website service in one of its projects, reaching what already answers `port` on this device
   * (services announce their own). Who visits: every participant, or `invite`d people, a `show`'s ticket holders, members of `groups` (tiers).
   */
  openWebsite(input: { service?: string; project: string; name: string; port?: number; invite?: string[]; show?: string; groups?: string[]; pages?: RoomPages }): Promise<WebsiteInfo>;
  /** The services this node runs. */
  services(): Promise<ServiceInfo[]>;
  /** A space's catalog: the Weave services its maintainers list there, newest first. */
  catalog(space: string): Promise<CatalogEntryInfo[]>;
  /** List a Weave service in a catalog (its maintainers): a release of a project you're in. */
  listInCatalog(input: { catalog: string; artifact: { project: string; tag?: string }; summary?: string; as?: string }): Promise<CatalogEntryInfo>;
  /** What installing a catalog entry would run, read from its image (shown before approving it); `released` is who listed it. */
  catalogArtifact(input: { catalog: string; app: string }): Promise<ArtifactInfo>;
  /** Take an app off a catalog (its maintainers). */
  unlistFromCatalog(input: { catalog: string; app: string; as?: string }): Promise<void>;
  /** Change a service: its spaces, command, settings (null removes one), whether it runs. */
  /** Change a service; `artifact: {tag}` moves an applet to another release (the latest without a tag), which needs `approve`. */
  setService(input: { name: string; spaces?: string[]; settings?: Record<string, string | null>; spaceSettings?: Record<string, Record<string, string | null>>; enabled?: boolean; description?: string; artifact?: { tag?: string }; approve?: boolean }): Promise<ServiceInfo>;
  /** Stop a service for good: its key is revoked, so nothing it signs counts any more. */
  removeService(name: string): Promise<void>;
  /** Services people run, from their public profiles. */
  serviceProfiles(): Promise<ServiceProfileInfo[]>;
  /** The services in a space: those whose people added them there. */
  servicesIn(space: string): Promise<ServiceProfileInfo[]>;
  /** The services this Weave ships, to add with addService({shipped}). */
  shippedServices(): Promise<ShippedServiceInfo[]>;
  /** A service's settings in a space, kept there by its maintainers. */
  serviceSettings(input: { space: string; service: string }): Promise<ServiceSettingsInfo>;
  /** Set (or with null remove) a service's setting in a space, as a maintainer; a secret is boxed to the service, readable by it alone. */
  setServiceSetting(input: { space: string; service: string; name: string; value?: string | null; secret?: boolean }): Promise<ServiceSettingsInfo>;
  /** Start signing a service in (a setting that is a sign-in): open the url in the browser, then finishServiceSignIn. */
  startServiceSignIn(input: { space: string; service: string; name: string }): Promise<{ id: string; url: string; code?: string }>;
  /** Wait until the provider came back (5 minutes at most): the service's settings with the sign-in. */
  finishServiceSignIn(input: { id: string }): Promise<ServiceSettingsInfo>;
  /** Ask a service something in a space: a request it reads (it must be in that space). */
  askService(input: { space: string; service: string; text: string; data?: Json; action?: string; as?: string }): Promise<ServiceRequestInfo>;
  /** What you may ask a service to do in a space: its actions, who may use each there, and whether you may. */
  serviceActions(input: { space: string; service: string }): Promise<ServiceActionInfo[]>;
  /** A service's own pages for its card in a space (a shipped service's), each for whoever may see it. */
  servicePanels(input: { space: string; service: string }): Promise<ServicePanelInfo[]>;
  /** A service's lists in a space (those you may see), with which of their buttons are yours. */
  serviceLists(input: { space: string; service: string }): Promise<ServiceListInfo[]>;
  /** Maintainers: tighten who may use one of a service's actions in a space (null: as its contract says). */
  setServicePolicy(input: { space: string; service: string; action: string; who: ActionWho | null }): Promise<ServiceActionInfo[]>;
  /** Maintainers: who may get one of the project's artifacts (null: everyone there). Providers' nodes refuse the rest. */
  setArtifactAccess(input: { project: string; artifact: string; who: ActionWho | null }): Promise<ArtifactInfo[]>;
  /** Maintainers: withdraw a release. It's no longer listed, launched or handed out; who got it keeps what they have. */
  withdrawArtifact(input: { project: string; artifact: string }): Promise<ArtifactInfo[]>;
  /**
   * Launch a website artifact as a running website of a project you host websites in: Weave runs it here (after you
   * approve it, as any code from others) and your website service hosts it, in Live. Closing it ends it.
   */
  launchWebsite(input: { project: string; artifact: { project: string; id: string }; approve?: boolean; consent?: boolean; settings?: Record<string, string>; invite?: string[]; show?: string; groups?: string[]; announce?: boolean }): Promise<ServiceInfo>;
  /** The programs from releases you let run on this computer (the warning accepted), and what runs under each now. */
  programConsents(): Promise<ProgramConsentInfo[]>;
  /** Take a consent back: its websites close, and the program runs again only after a new warning. */
  withdrawProgramConsent(consent: string): Promise<void>;
  /** Maintainers: hand out a file of a GitHub release as an artifact of the project (a document, a dataset), fingerprinted. */
  releaseFile(input: { project: string; tag: string; file: string; repo?: string; name?: string; type?: string; as?: string }): Promise<ArtifactInfo>;
  /** Get a file artifact: from its project's provider (and your fetcher), checked against its fingerprint. Where it is now. */
  getArtifactFile(input: { project: string; artifact: string }): Promise<{ path: string; by: string }>;
  /** How far getting a file artifact got (bytes so far, and its size when the release says it), or why it failed; nothing when it isn't being got or is here. */
  artifactFileJob(input: { project: string; artifact: string }): Promise<{ progress?: { state: 'downloading' | 'unpacking'; done: number; total?: number }; error?: string } | undefined>;
  /** Your fetchers, and those this Weave ships that you haven't added. */
  fetchers(): Promise<FetcherInfo[]>;
  /** Add a fetcher Weave ships, for these projects (names or ids) or all; added again, for more of them. */
  addFetcher(input: { shipped: string; projects: string[] | 'all' }): Promise<FetcherInfo>;
  /** Change what a fetcher of yours fetches for, or your settings for it (null: take one out). */
  setFetcher(input: { name: string; projects?: string[] | 'all'; settings?: Record<string, string | null> }): Promise<FetcherInfo>;
  removeFetcher(name: string): Promise<void>;
  /** Your keyvaults (what each holds, what you handed which project, which services use it, its log), and those this Weave ships that you haven't added. */
  keyvaults(): Promise<KeyvaultInfo[]>;
  /** Add a keyvault Weave ships: an app you made for a service before moves into it. */
  addKeyvault(input: { shipped: string }): Promise<KeyvaultInfo>;
  /** Remove a keyvault: its apps taken off everything first (uninstalled), and where to delete each on its platform. */
  removeKeyvault(name: string): Promise<{ forgotten: ForgottenAppInfo[] }>;
  /**
   * Add a keyvault or fetcher someone released in a project (its release by id or tag, or its latest): approved once,
   * its component fetched, checked against what was released and pinned. It then shows in Keys & devices, beside
   * Weave's own, and runs as they do. Without approve, what it would run is said and nothing happens.
   */
  addClientApp(input: { project: string; artifact?: string; approve?: boolean }): Promise<KeyvaultInfo | FetcherInfo>;
  /** Take out one added from a release (a keyvault or fetcher): what it holds or fetches for is forgotten. */
  removeClientApp(name: string): Promise<void>;
  /** Setup packs this Weave ships: steps it walks you through, like adding GitHub to a project (a keyvault, its app, services). */
  setupPacks(): Promise<Pack[]>;
  /** Make your app for a keyvault (GitHub's App manifest flow): the page to open, and an id to wait on (finishKeyvaultApp). */
  startKeyvaultApp(input: { name: string; setting: string; owner?: string }): Promise<{ id: string; url: string }>;
  /** Whom you may make one of a keyvault's apps for: your account there, and organizations it shows you're in. */
  keyvaultOwners(input: { name: string }): Promise<{ login?: string; owners: Array<{ value: string; note?: string }> }>;
  finishKeyvaultApp(input: { id: string }): Promise<KeyvaultInfo>;
  /** What one of a keyvault's apps reaches (its only one, unless named), to hand to projects. */
  keyvaultReachable(input: { name: string; app?: string }): Promise<Array<{ value: string; note?: string }>>;
  /** Forget one of a keyvault's apps, and what it handed out: it stays on the provider until you delete it there. */
  removeKeyvaultApp(input: { name: string; app: string }): Promise<KeyvaultInfo & { forgotten: ForgottenAppInfo }>;
  /** Hand a project (name or id) these resources (repositories) of one of a keyvault's apps, instead of what it had: yours alone to say. */
  handKeyvault(input: { name: string; app?: string; project: string; resources: string[] }): Promise<KeyvaultInfo>;
  /** Requests to services in a space, with their answers (optionally for one service). */
  serviceRequests(input: { space: string; service?: string }): Promise<ServiceRequestInfo[]>;
  // accounts elsewhere: yours on other platforms, proven, checked by each platform's verifier
  /** The platforms accounts can be proven on here (a verifier checks each), and how. */
  platforms(): Promise<PlatformInfo[]>;
  /** What a proof of an account must hold (your Weave id), and how to make one there. */
  accountProof(input: { platform: string }): Promise<{ text: string; howto?: string }>;
  /** Say an account elsewhere is yours, with its proof (on: false takes it back): on your hub, or in a space for its members. Checked first. */
  linkAccount(input: { platform: string; handle?: string; proof?: string; space?: string; on?: boolean; as?: string }): Promise<AccountInfo[]>;
  /** Prove an account elsewhere in one go (where its verifier can): a code to enter there; finishAccountProof waits for it. */
  startAccountProof(input: { platform: string; space?: string }): Promise<{ id: string; url: string; code: string }>;
  finishAccountProof(input: { id: string }): Promise<AccountInfo[]>;
  /** Accounts elsewhere people said are theirs: on their hubs (who), or in a space; each checked by its platform's verifier. */
  accounts(input?: { space?: string; who?: string }): Promise<AccountInfo[]>;
  /** Your accounts elsewhere, proven once: each with where it shows (your hub, and the spaces you shared it with). */
  myAccounts(): Promise<MyAccountInfo[]>;

  // communities
  createCommunity(input: { name: string; description?: string }): Promise<CommunityInfo>;
  community(ref: string): Promise<CommunityInfo>;
  /** Moderators: change the description. */
  /** Moderators: its description, icon and banner (wblob: references). Left out stays; an empty icon or banner removes it. */
  setCommunity(input: { community: string; description?: string; icon?: string; banner?: string; as?: string }): Promise<CommunityInfo>;
  setModerator(input: { community: string; who: string; on: boolean }): Promise<void>;

  // posts, boards and upvotes
  posts(query?: PostsQuery): Promise<PostInfo[]>;
  /** One post by id (full or short), including projects. */
  post(ref: string): Promise<PostInfo>;
  /** Post into a community or into a project's board; in an issues or proposals board this opens an issue or a proposal. */
  /** `with`: co-authors to name (people by name or did:key, your agents by name, others' as "person·agent"); each confirms before showing. */
  /** prompt: as a work item, what a session should do with it (its starting prompt). */
  submit(input: { space: string; board?: string; title: string; text?: string; link?: string; image?: string; scene?: string; with?: string[]; prompt?: string; as?: string; session?: SessionRef }): Promise<PostInfo>;
  /** Confirm (or decline) being a co-author of a post that names you, or (with `as`) your agent. */
  confirmCoauthor(input: { post: string; on: boolean; as?: string }): Promise<PostInfo>;
  /** Posts that name you or one of your agents as co-author and wait for an answer. */
  coauthorRequests(): Promise<CoauthorRequest[]>;
  /** Agent harnesses installed on this computer, and whether you've been asked once to connect them. */
  harnesses(): Promise<{ offered: boolean; harnesses: HarnessInfo[] }>;
  /**
   * Tell a harness about Weave (on) or take Weave out of it (off): its MCP config gets an entry "weave"
   * running this installation's CLI as the harness's agent, which is created if missing (it may post,
   * reply, chat and react). The file is backed up first. Also marks the offer as answered.
   */
  connectHarness(input: { harness: string; on: boolean }): Promise<{ offered: boolean; harnesses: HarnessInfo[] }>;
  /** Not now: don't offer connecting harnesses again (Keys & devices still can). */
  dismissHarnesses(): Promise<void>;
  /**
   * An agent on one of your always-on nodes (by its name or key): its key is made here and sealed to that node, never
   * kept here; it signs there under its own name, with exactly these rights. `directChats`: it reads and answers your
   * direct chats there too (the node then takes them). Revoke it like any agent; the node drops its key.
   */
  addNodeAgent(input: { name: string; permissions: string[]; node: string; directChats?: boolean }): Promise<AgentInfo>;
  /**
   * A token for one of the agents this node holds, for a harness that reaches this node through its agent API (weave
   * daemon --agent-api): it acts as that agent only. `revoke`: all of that agent's tokens stop working.
   */
  agentToken(input: { name: string; revoke?: boolean; machine?: string }): Promise<{ agent: string; token?: string; revoked?: number }>;
  /** Where your agents' tokens are in use: one line per agent and machine (never a token). The Sessions view draws a frame for each. */
  agentTokens(): Promise<AgentTokenInfo[]>;
  /** End one machine's tokens for an agent (its frame's Disconnect); the agent and its other machines stay. */
  revokeAgentMachine(input: { name: string; machine: string }): Promise<{ revoked: number }>;
  /** The spaces an agent key may use through its tokens, with what it may read and write there; undefined: every space. */
  agentScope(name: string): Promise<AgentScope | undefined>;
  /**
   * Give an agent key a space (a project, a group, a person's direct chat) with these rights, change them, or take it
   * away (access null). The first space given scopes the key: from then on its tokens reach only the spaces listed.
   * `all: true` lifts the scope again.
   */
  setAgentScope(input: { name: string; space?: string; access?: { read: string[]; write: string[] } | null; all?: true }): Promise<AgentScope | undefined>;
  /** Change what one of your agents may sign (e.g. add weave.post.coauthor to let it confirm co-authorships); for one on an always-on node, also whether it reads your direct chats. */
  updateAgent(input: { name: string; permissions: string[]; directChats?: boolean }): Promise<AgentInfo>;
  /** An agent asks its person to let it sign more kinds; the request waits in their Inbox (or is already answered). */
  requestPermission(input: { as: string; kinds: string[]; reason?: string }): Promise<PermissionRequest>;
  /** An agent asks its person to hand a project repositories from their keyvault for a platform (github): waits in their Inbox, like a permission. */
  requestHand(input: { as: string; project: string; resources: string[]; platform?: string; reason?: string }): Promise<PermissionRequest>;
  /** Bring the Weave app on this computer to the front, at a space, its Link a repository dialog or the Inbox: for steps only the person can take. */
  openInApp(input: { what: AppOpen['what']; space?: string; repo?: string; post?: string; who?: string; keyvault?: string; service?: string; website?: string; from?: string; as?: string }): Promise<AppOpen>;
  /** Show posts to your person in Weave's Mentions panel, newest first, with an optional note. Nothing is posted. */
  showPosts(input: { posts: string[]; note?: string; as?: string }): Promise<MentionInfo[]>;
  /** The Mentions panel: posts agents pointed to on this computer, newest first. */
  mentions(): Promise<MentionInfo[]>;
  /** Follow your Claude Code sessions for links to posts (reads the agent's answers in its transcripts, here only), or stop. */
  followClaudeCode(input: { on: boolean }): Promise<ClaudeCodeFollow>;
  claudeCode(): Promise<ClaudeCodeFollow>;
  /** Sessions with work items, the latest changed first. */
  sessions(): Promise<SessionInfo[]>;
  /**
   * The sessions pane: sessions with work items, and the ones that did something in the last `hours`
   * (default 12) even without, the most recently active first.
   */
  activeSessions(input?: { hours?: number }): Promise<SessionInfo[]>;
  /** The session the Claude app shows right now (while Follow Claude Code is on), with its stack. */
  focusedSession(): Promise<SessionInfo | null>;
  /** One session and its stack (an empty stack if it has none yet). */
  session(input: SessionRef): Promise<SessionInfo>;
  /**
   * Put a work item on top of a session's stack: an existing post, or a new one (`create`, posted in its
   * project or community). Whatever was on top waits below until this one is done.
   */
  workOn(input: { session: SessionRef; post?: string; create?: { space: string; board?: string; title: string; text?: string; prompt?: string }; as?: string }): Promise<SessionInfo>;
  /** Take a work item off a session's stack (the top one if none is named); the next one comes back up. `close` marks an issue done. */
  doneWith(input: { session: SessionRef; post?: string; close?: boolean; as?: string }): Promise<SessionInfo>;
  /** Where to work on an item (Ctrl+click): its latest session or the folders known for its project, and the message to start with. */
  workTarget(input: { post: string; session?: SessionRef }): Promise<WorkTarget>;
  /** Your desk, once it's set up. */
  desk(): Promise<DeskInfo | null>;
  /** Where your desk's folder is, or goes unless you choose another. */
  deskFolder(): Promise<string>;
  /**
   * Set up your desk (once): a private project with Journal and Ideas boards, the folder where your daily
   * driver works (with a CLAUDE.md for it), and the first routines. Running it again changes nothing that exists.
   */
  setupDesk(input: { name?: string; folder?: string }): Promise<DeskInfo>;
  /** A project's routines (your desk's by default). */
  routines(input?: { space?: string }): Promise<RoutineInfo[]>;
  /** Add or change a routine (maintainers). Without an id, a new one. */
  setRoutine(input: { space?: string; id?: string; name: string; on?: boolean; trigger: RoutineInfo['trigger']; create: RoutineInfo['create'] }): Promise<RoutineInfo>;
  removeRoutine(input: { space?: string; id: string }): Promise<void>;
  /** Run a routine now: its item for today (or its first start), unless that exists already. */
  runRoutine(input: { space?: string; id: string }): Promise<PostInfo>;
  /**
   * A new session is about to open in the Claude app (Ctrl+click, or New session on the Sessions page): the next
   * session you look at there that has no work items and no job yet, within 15 minutes, gets the item on its stack
   * and the job (with its projects) once the app says which session it is.
   */
  expectSession(input: { post?: string; folder?: string; role?: 'driver' | 'worker'; projects?: string[] }): Promise<void>;
  /** The folders you worked on a space in, latest first (rememberFolder). */
  folders(input: { space: string }): Promise<string[]>;
  /** Remember a folder on this computer for a project (or community), for the next new session there. */
  rememberFolder(input: { space: string; folder: string }): Promise<string[]>;
  /** Rearrange a session's stack: these posts first, in this order; `remove` takes posts off. */
  restack(input: { session: SessionRef; posts?: string[]; remove?: string[] }): Promise<SessionInfo>;
  /**
   * Give a session its job: your daily driver (only one: it also becomes your desk's driver) or a worker, the
   * projects whose items it takes (none: any) and whether it takes new ones now. `role: null` takes the job away.
   */
  setSessionRole(input: { session: SessionRef; role?: 'driver' | 'worker' | null; projects?: string[]; available?: boolean }): Promise<SessionInfo>;
  /**
   * Who can take an item (or any item of a project): your available workers that take its project, and your
   * driver; those with nothing on their stack first, then the most recently active.
   */
  workers(input?: { post?: string; space?: string }): Promise<SessionInfo[]>;
  /**
   * Hide a session from your sessions and workers (or show it again): your own setting, on all your devices; nothing
   * changes in the session, and its name stays taken.
   */
  hideSession(input: { session: SessionRef; hidden: boolean }): Promise<SessionInfo>;
  /** Show every session you hid again. */
  unhideSessions(): Promise<SessionInfo[]>;
  /** Hand an item to one of your workers (or the driver): it goes on top of that session's stack. */
  assign(input: { post: string; session: SessionRef; as?: string }): Promise<SessionInfo>;
  /**
   * Name a session, once: a short pronounceable name no session of yours, nobody around you and none of your
   * agents has; it's permanent, and only you rename it (`rename: true`, from the app). `about` (one line on
   * what it specializes in) and `description` (its job at length) can change any time; empty removes them.
   */
  nameSession(input: { session: SessionRef; name?: string; about?: string; description?: string; rename?: boolean }): Promise<SessionInfo>;
  /** Your agents' requests waiting for your answer. */
  permissionRequests(): Promise<PermissionRequest[]>;
  /** Allow (adds the kinds to the agent, or hands the project the repositories) or decline an agent's request. */
  answerPermission(input: { id: string; allow: boolean }): Promise<PermissionRequest>;
  /** Your own post: change its title, text, link or image (empty removes a link or image), or name its co-authors anew (`with`, as in submit; [] for none). Leave out what stays. */
  editPost(input: { post: string; title?: string; text?: string; link?: string; image?: string; scene?: string; with?: string[]; prompt?: string; as?: string }): Promise<PostInfo>;
  /** Take a post down: your own, or any in a space you maintain or moderate. It stays in the logs, out of sight. */
  deletePost(input: { post: string; as?: string }): Promise<void>;
  /** 1 up, -1 down, 0 to take your vote back. */
  upvote(input: { target: string; value: number; as?: string }): Promise<PostInfo>;
  /** Save a post for later, pin it to the top of your home, or (null) forget it. Only you can see this. */
  save(input: { target: string; mode: SaveMode | null }): Promise<void>;
  /** Share a post into a community or group you're in; projects can also go to your followers when their page is public. */
  share(input: { post: string; to: string; text?: string }): Promise<PostInfo>;
  boards(space: string): Promise<BoardInfo[]>;
  /** Maintainers: add, rename, re-sort, move (position) or drop (on: false) a board. */
  setBoard(input: { project: string; name: string; title?: string; type?: BoardType; sort?: PostSort; position?: number; on?: boolean }): Promise<BoardInfo[]>;
  /** Maintainers or moderators: pin posts to the top of a board, in this order (empty unpins all). */
  curate(input: { space: string; board?: string; pinned: string[] }): Promise<BoardInfo[]>;
  /** Maintainers: show a board through a client service (a project's release, or a catalog's), suggested or required; off takes it away. */
  setBoardLens(input: { space: string; board: string; from?: { project: string; tag?: string } | { catalog: string; app: string }; mode?: 'suggest' | 'require'; off?: boolean; as?: string }): Promise<BoardViewInfo>;
  /**
   * Take the lens of a board you see along: a new, empty board in a group you own (`group`) or in a new group (`name`),
   * shown through the same lens (required). The board it came from stays as it is. Invite people to the group afterwards.
   */
  shareLens(input: { space: string; board: string; group?: string; name?: string; title?: string }): Promise<LensShareInfo>;
  /** A board as its client service shows it (use: with a suggested one, too). */
  boardView(input: { space: string; board: string; use?: boolean }): Promise<BoardViewInfo>;
  /** Do one of the actions a board's client service offers: what it proposes is signed by you (or your agent), with your rights. */
  boardAction(input: { space: string; board: string; action: string; input?: Json; as?: string }): Promise<{ published: FeedItem[]; view: BoardViewInfo }>;
  /**
   * A file of a board's client service's view (its site), for the app to show in a sandboxed frame (LENS_CSP): the
   * desktop, the phone and the web preview each serve it their own way. Only of lenses pinned to a board you're in.
   */
  lensFile(input: { release: string; path: string }): Promise<{ type: string; data: string; net?: string[] }>;
  /** The kinds the lenses of your boards write themselves (tiles.move of a game, kanban.move): what an agent may be allowed beside Weave's kinds. */
  lensKinds(): Promise<LensKindInfo[]>;
  /**
   * The hosts a view's site may load from here (lensFile's net: what its manifest names and this member allowed), and
   * what it asks for. Weave Web's frame takes its CSP from this.
   */
  lensNet(input: { release: string }): Promise<LensNetInfo>;
  /** Allow a board's lens's site to load from the hosts its manifest names (or, off, no longer): on this node, for that app of that project, as long as it asks for no other hosts. */
  allowLensNet(input: { release: string; off?: boolean }): Promise<LensNetInfo>;
  /** The boards you closed to your agents (kept on this node): they neither read nor write there, and get none of its files. */
  agentBoards(): Promise<AgentBoardInfo[]>;
  /** Close a board to your agents, or (off) open it again. */
  closeBoardToAgents(input: { space: string; board: string; off?: boolean }): Promise<AgentBoardInfo[]>;
  /** Let a lens's site know where you are (as closely as it asks), or (`off`) no longer: on this node only. */
  allowLensLocation(input: { release: string; off?: boolean }): Promise<LensLocationInfo>;
  /** All of a view's files at once (each as lensFile gives it): for Weave Web, whose sandboxed frame builds the view's page from them. */
  lensSite(input: { release: string }): Promise<Array<{ path: string; type: string; data: string }>>;

  // group widgets (docs/group-widgets.md)
  /** The widget releases of the projects you're in (the latest of each app): what you can send into a chat. */
  widgetReleases(): Promise<WidgetReleaseInfo[]>;
  /** Send a widget into a chat (a channel of a space, or a post's chat): a release of a project you're in. Sending it approves it for you (not when an agent sends). */
  sendWidget(input: { space?: string; channel?: string; post?: string; project: string; tag?: string; title?: string; replyTo?: string; as?: string }): Promise<WidgetViewInfo>;
  /** A widget instance (its message): who sent which release, whether you approved it, and once you did, its state and actions. */
  widgetView(input: { message: string }): Promise<WidgetViewInfo>;
  /** Do one of a widget's actions: what it proposes (its own kinds, about this instance only) is signed by you (or your agent), with your rights. */
  widgetAction(input: { message: string; action: string; input?: Json; as?: string }): Promise<{ published: FeedItem[]; view: WidgetViewInfo }>;
  /** Approve the release a widget message sends (by its fingerprint, kept on this node), or with off take that back. */
  approveWidget(input: { message: string; off?: boolean }): Promise<WidgetViewInfo>;

  // marks (stage 19)
  /** What the mark services you and the space chose say about these subjects ({did}, {space} or {post}) at a slot, with who says so. */
  marks(input: { slot: string; space?: string; subjects: unknown[] }): Promise<MarksAnswer[]>;
  /** Your own mark services, or (space) the ones a project or community pinned. */
  markServices(input?: { space?: string; off?: boolean }): Promise<MarkServiceInfo[]>;
  /** Take a project's mark service into your own domain (approve: your yes to exactly that release), or one Weave ships back after turning it off (shipped), or as a maintainer pin a project's to a space. */
  addMarks(input: { project?: string; shipped?: string; app?: string; tag?: string; space?: string; settings?: Json; approve?: boolean; gate?: boolean; as?: string }): Promise<MarkServiceInfo>;
  /** Take a mark service out of your own domain, or unpin it from a space. */
  removeMarks(input: { service: string; space?: string; as?: string }): Promise<void>;
  /** Maintainers of the Weave project: say that something comes from Weave (on: false, no longer). From Weave shows it. */
  setOfficial(input: { subject: unknown; note?: string; on?: boolean; as?: string }): Promise<FeedItem>;
  /** What your hint services say about these places ({space}, {board: {space, name}}, {channel: {space, name}}): unread counts, say. */
  hints(input: { slot: string; subjects: unknown[] }): Promise<HintsAnswer[]>;
  /** Your hint services (off: also the ones Weave ships you turned off). */
  hintServices(input?: { off?: boolean }): Promise<HintServiceInfo[]>;
  /** Take a project's hint service in (approve: your yes to exactly that release), or one Weave ships back (shipped). */
  addHints(input: { project?: string; shipped?: string; app?: string; tag?: string; settings?: Json; approve?: boolean }): Promise<HintServiceInfo>;
  /** Change a hint service's settings (Unread's rules): sealed to you, so every device of yours has them. */
  setHints(input: { service: string; settings: Json }): Promise<HintServiceInfo>;
  /** Take a hint service out (one Weave ships: turn it off). */
  removeHints(input: { service: string }): Promise<void>;
  /** You opened a place (a whole chat or space, a channel, a board, a post): what waited there counts no more, on every device of yours. */
  seen(input: { space: string; view?: 'all' | 'channel' | 'board' | 'post'; name?: string }): Promise<void>;

  // projects
  project(ref: string): Promise<ProjectInfo>;
  setProjectPage(input: { project: string; as?: string } & Partial<ProjectPage>): Promise<ProjectInfo>;
  /** Store an image (base64) encrypted; returns its wblob: reference to put in a post or page. */
  putBlob(input: { data: string; type: string }): Promise<string>;
  /** Store a file of any type (base64, at most 2 MB) encrypted, to attach to a chat message (say's file): its reference, name, size and type. */
  putFile(input: { data: string; name: string; type: string }): Promise<Attachment>;
  /** An image or file by its wblob: reference, from disk or fetched from peers (fails after a while when nobody online has it); base64. */
  blob(ref: string): Promise<{ data: string; type: string }>;
  /** Start a large file (up to 2 GB, a video say) to attach to a chat message: its bytes follow with fileAppend. */
  fileBegin(input: { size: number; type: string }): Promise<{ id: string }>;
  /** More of a large file being made: base64, at most 1 MB at a time, in order. */
  fileAppend(input: { id: string; data: string }): Promise<void>;
  /** The large file made: its wfile: reference, name, size and type, for say's file. */
  fileEnd(input: { id: string; name: string }): Promise<Attachment>;
  /** Bytes from..to (inclusive, at most 4 MB) of a large file of this size, base64: from disk, or fetched from peers. */
  fileRange(input: { ref: string; size: number; from: number; to: number }): Promise<{ data: string }>;
  /** How far a large file made here got to this node's storage node (Weave Web: others fetch it from there); null where nothing is handed on. */
  fileSent(root: string): Promise<{ sent: number; chunks: number } | null>;
  setMaintainer(input: { project: string; who: string; on: boolean }): Promise<void>;
  /** Invite a whole group into a project; its current members take part right away. */
  inviteGroup(input: { project: string; group: string }): Promise<void>;
  /** Stop inviting a group's newcomers; people already in stay. */
  uninviteGroup(input: { project: string; group: string }): Promise<void>;
  /** Admit (or stop admitting) a group's newcomers without asking. */
  setRule(input: { project: string; group: string; auto: boolean }): Promise<void>;
  /** People the maintainers are asked about: newcomers to invited groups, and those who left them. */
  admissions(project?: string): Promise<Admission[]>;
  /** Let a group newcomer in; `always` also admits the group's future newcomers, in every project you maintain that invited it. */
  admit(input: { project: string; who: string; group: string; always?: boolean }): Promise<void>;
  decline(input: { project: string; who: string; group: string }): Promise<void>;

  // people
  setEdge(input: EdgeInput): Promise<void>;
  social(): Promise<Social>;
  /** A person's hub; defaults to your own. */
  profile(who?: string): Promise<Profile>;
  /** Update your name and/or theme. */
  setProfile(input: ProfileInput): Promise<Profile>;
  /** A person's imprint (Impressum), none when they have none; defaults to your own. */
  imprint(who?: string): Promise<ImprintInfo | null>;
  /** Set your imprint (Markdown, at most TEXT_LIMITS.imprint characters); an empty text takes it back. */
  setImprint(input: { text: string }): Promise<ImprintInfo | null>;
  /** A space's photo (a picture of its own, or '' for everyone's avatars), its banner's text ('' for its name) and the background behind it. */
  setSpacePhoto(input: { space: string; photo?: string; banner?: string; background?: string; members?: boolean; order?: string[]; poses?: Record<string, string>; list?: boolean; as?: string }): Promise<SpaceInfo>;
  /** The avatars of these people (did) and agents ("did·agent"): those who have one. */
  avatars(people: string[]): Promise<Record<string, Record<string, number>>>;
  /** A session's avatar, so you know it again; null for the one its name makes. */
  setSessionAvatar(input: { session: SessionRef; avatar: Record<string, number> | null }): Promise<SessionInfo>;
  /** Everyone whose profile this node has seen and everyone in your address book, yourself excluded; `query` matches names and ids. */
  directory(query?: string): Promise<Profile[]>;
  /** The address book picker: people, projects and posts (issues, ideas, proposals) matching `query`, best first, each with its url; `only` keeps one kind. */
  find(query: string, limit?: number, only?: FoundKind): Promise<Found[]>;
  /** Your contact link: your address, to send to people however you like. Holds no keys. */
  contactLink(input?: { door?: boolean }): Promise<string>;
  /** Add someone by their contact link (or a message containing it): connect to their node, follow them, keep them in your address book. */
  addContact(link: string): Promise<Profile>;

  // identity and keys
  identityInfo(): Promise<IdentityInfo>;
  /** Your devices and agents. */
  keys(): Promise<KeyInfo[]>;
  /**
   * Revoke a device or agent (did or name): its events after `since` (a time; default now) are void.
   * Devices need your recovery words; agents can be revoked from this device. Revoking this device's
   * own key gives this computer a fresh one.
   */
  revokeKey(input: { key: string; since?: string; words?: string }): Promise<KeyInfo[]>;
  /** Rotate to the next root key from your recovery words; with `encryption`, also to a new encryption key. */
  rotateRoot(input: { words: string; encryption?: boolean }): Promise<IdentityInfo>;

  // rooms and shared apps: live, never logged (except the room announcement)
  /** The project's artifact description (its weave.app.json as last published), if a maintainer published one. */
  projectApp(project: string): Promise<AppManifest | null>;
  /** Maintainers: publish (or replace) the project's artifact description (the contents of weave.app.json). */
  publishApp(input: { project: string; manifest: unknown; texts?: unknown; as?: string }): Promise<AppManifest>;
  /** Maintainers: release an artifact from a release on GitHub (by tag); each file is fingerprinted once. `assets`: platform → file name, when names don't say. */
  releaseApp(input: { project: string; tag: string; repo?: string; assets?: Record<string, string>; as?: string }): Promise<AppManifest>;
  /** Release a Weave service (maintainers): an image, ref:tag, with its manifest in its "dev.weave.service" label; pinned to its digest. */
  releaseService(input: { project: string; image: string; as?: string }): Promise<AppManifest>;
  /** The GitHub releases a project's app can be pointed at: its repository's recent ones, newest first. */
  appReleases(project: string): Promise<AppReleases>;
  /** A project's artifacts, each a line of releases from its own source: any number of them. */
  artifactLines(project: string): Promise<ArtifactLine[]>;
  /** The releases one of a project's artifacts could publish (or a new source's), as its provider sees them. */
  artifactReleases(input: { project: string; artifact?: string; source?: string }): Promise<AppReleases>;
  /** Maintainers: release one of a project's artifacts (or a new one, from a new source), by tag: fingerprinted by its provider. `from`: a folder of this computer, released from Weave itself (its files as blobs, published by the project's Weave releases). */
  releaseArtifact(input: { project: string; tag: string; artifact?: string; source?: string; assets?: Record<string, string>; from?: string; texts?: unknown; as?: string }): Promise<AppManifest>;
  /** Maintainers: describe one of a project's artifacts (its weave.app.json): a new one, or the next description of one. */
  publishArtifact(input: { project: string; manifest: unknown; as?: string }): Promise<AppManifest>;
  /**
   * Is there a newer Weave than `current`? Looks at release posts in the Weave project, signed by its
   * maintainers (no GitHub sign-in needed), and at the repository's GitHub releases when it can reach them.
   */
  updateCheck(input: { current: string }): Promise<UpdateInfo>;
  /**
   * Get a new version the app may install itself (updateCheck's latest.install): downloaded in the background into
   * <home>/updates, refused unless its SHA-256 is the one its maintainer signed. Returns at once with how it's going;
   * updateState follows it. Managed Updates=false refuses.
   */
  updateFetch(input: { version: string }): Promise<UpdateState>;
  /** How getting a new version is going, or the one ready to install. */
  updateState(): Promise<UpdateState>;
  /** The checked file of this version, as the app installs it (the daemon serves it at GET /v1/update/<version>/…). */
  updateReady(input: { version: string }): Promise<UpdateReady | null>;
  /** Download new versions in the background, or only say there is one. */
  updateSettings(input: { auto: boolean }): Promise<{ auto: boolean }>;
  reach(): Promise<ReachInfo>;
  setReach(input: { anyone: boolean }): Promise<ReachInfo>;
  /** Where this Weave's places are held for it, if anywhere. */
  heldAt(): Promise<HeldAtInfo | null>;
  /**
   * Have this Weave's places held at a storage node (Weave Web's own unless one is named): an account there, with its
   * invitation where it asks for one. Whoever can't reach this computer gets them from there, as its members allow.
   */
  holdAt(input: { storage?: string; invite?: string }): Promise<HeldAtInfo>;
  /** Stop: the account and what it holds are deleted there. */
  stopHolding(): Promise<null>;
  /** This computer's own settings, about no space: the UI's language (absent: the system's). The main process and the daemon read the same one. */
  preferences(): Promise<Preferences>;
  setPreferences(input: { language?: LanguageSetting }): Promise<Preferences>;
  /** The app API's address and a room's token, for its handler when it runs by itself (Weave sets them for handlers it starts). */
  websiteEnv(room: string): Promise<AppEnv>;
  /** Rooms in a project (or all your projects); ended ones are left out. */
  websites(project?: string): Promise<WebsiteInfo[]>;
  closeWebsite(room: string): Promise<void>;
  /** Join a room: connect to the host and open the local tunnel; WebsiteInfo.url is what to open. */
  visitWebsite(room: string): Promise<WebsiteInfo>;
  leaveWebsite(room: string): Promise<void>;
  /** A browser tab's way to a website's host: its key, and its connections' first lines signed for the tab's key. */
  websitePass(input: { room: string; key: string; hours?: number }): Promise<{ id: string; name: string; key: string; tunnel: string; control: string }>;
  websiteChat(room: string): Promise<WebsiteChatMessage[]>;
  sayOnWebsite(input: { room: string; text: string }): Promise<void>;

  // memberships: tiers offered by creators, Patreon-style; they buy access, never votes
  /** Offer a tier: a group whose members get its chat and every project it's invited into. */
  createTier(input: { name: string; price?: number; currency?: string; description?: string; benefits?: string[]; auto?: boolean; gumroad?: GumroadLink | null; onchain?: OnchainPrice | null }): Promise<TierInfo>;
  /** Change a tier, close it to new members (open: false) or take it off your hub (hidden: true). */
  setTier(input: { tier: string; name?: string; price?: number; currency?: string; description?: string; benefits?: string[]; position?: number; open?: boolean; auto?: boolean; hidden?: boolean; gumroad?: GumroadLink | null; onchain?: OnchainPrice | null }): Promise<TierInfo>;
  /** Your Gumroad connection on this device, and one waiting for you to allow Weave. */
  gumroad(): Promise<GumroadInfo>;
  /** Start connecting Gumroad: open pending.url, allow Weave there, and ask gumroad() until it's done. */
  connectGumroad(): Promise<GumroadInfo>;
  /** Forget the Gumroad connection on this device. Tiers stay sold there; license keys don't need it. */
  disconnectGumroad(): Promise<GumroadInfo>;
  /**
   * Sell a tier through Gumroad without setting it up there by hand: makes a
   * monthly membership with license keys for it, publishes it and links the
   * tier. Through your Gumroad connection, or an access token (scope
   * edit_products) used once and not kept.
   */
  sellTierOnGumroad(input: { tier: string; token?: string }): Promise<{ tier: TierInfo; published: boolean; warning?: string }>;
  /** The tiers someone offers (default: you). */
  tiers(who?: string): Promise<TierInfo[]>;
  /** Ask a creator to let you into a tier; `note` is for them, e.g. how you paid. Only they can read it. */
  /** Ask to join a tier; for tiers sold through Gumroad, send the license key from your receipt and you're in as soon as the creator's node checked it. */
  /** Ask to join a tier; name its creator when others publish under the same id (the app always does). */
  requestMembership(input: { tier: string; creator?: string; note?: string; license?: string; payment?: string }): Promise<void>;
  /** Requests waiting for you, as a creator. */
  membershipRequests(): Promise<MembershipRequestInfo[]>;
  /** Let someone into a tier (or renew them) for some months; their node gets the tier's keys. */
  grantMembership(input: { tier: string; who: string; months: number }): Promise<TierInfo>;
  declineMembership(input: { tier: string; who: string }): Promise<void>;
  /** Tiers you're a member of, as a supporter. */
  memberships(): Promise<TierInfo[]>;

  // treasuries: people's own wallets, a Safe per project, and how income is split; Weave holds no keys or money
  /** What a wallet signs (personal_sign) to say it belongs to you. */
  walletMessage(address: string): Promise<string>;
  /** Link your wallet, with its signature over walletMessage(address); address '' unlinks it. */
  linkWallet(input: { address: string; proof?: string }): Promise<WalletInfo | undefined>;
  /** Someone's linked wallet (default: yours). */
  wallet(who?: string): Promise<WalletInfo | undefined>;
  /** A project's or community's treasury: its Safe's address, owners and split. */
  treasury(space: string): Promise<TreasuryInfo>;
  /** The project's split contract: where it is (asked from the chain), whether it exists yet, and how to put it there. */
  splitContract(project: string): Promise<SplitContractInfo>;
  // a Safe's transactions, signed together in Weave: Weave checks every signature and builds the transaction; owners sign in their own wallets
  /** Propose a transaction for a Safe you own with others (a treasury, a show's Safe). */
  proposeSafeTx(input: { safe: string; tx: { to: string; value?: string; data: string; operation?: 0 | 1 }; title: string }): Promise<SafeProposalInfo>;
  /** Add your wallet's signature over a proposal's hash (typed data, or the hash as a message). */
  signSafeTx(input: { proposal: string; signature: string }): Promise<SafeProposalInfo>;
  /** Proposals for the Safes this node knows, or one Safe's. */
  safeProposals(safe?: string): Promise<SafeProposalInfo[]>;

  /** How to pay a tier (a month) or a show (a ticket) from your linked wallet: a QR link and a transaction. */
  /** `creator`: whose tier, or whose show (its host), when others publish under the same id. */
  paymentRequest(input: { tier?: string; creator?: string; show?: string }): Promise<PaymentRequestInfo>;
  /** Look on chain for that payment from your wallets since a block; found, it is sent on (as if its hash were pasted). */
  findPayment(input: { tier?: string; creator?: string; show?: string; since: number }): Promise<{ found?: string; checkedTo: number }>;

  // ticketed events: paid into the show's Safe, paid out by its split after it, or back if it's called off
  /** Set up a show (you host it; other hosts must have linked wallets too): its Safe holds the ticket money until it's over. */
  createShow(input: { name: string; project?: string; room?: string; starts: string; ends: string; price: number; capacity?: number; hosts?: string[]; split?: Array<{ to: string; share: number }> }): Promise<ShowInfo>;
  /** Call a show off: tickets stop letting people in; pay everyone back with settleShow. */
  cancelShow(show: string): Promise<ShowInfo>;
  /** Shows this node knows, or a project's. */
  shows(project?: string): Promise<ShowInfo[]>;
  /** Ask for a ticket with the transaction that paid it, from your linked wallet; the host's node reads it on chain. */
  buyTicket(input: { show: string; host?: string; payment: string }): Promise<void>;
  /** For the host: every ticket sold and requests not let in; for others: their own ticket. */
  tickets(show: string): Promise<TicketInfo[]>;
  /**
   * The Safe transaction that pays a show out by its split (after it) or back to everyone who paid.
   * Paying out, its host may give the split then: who gets what is decided after the show, and recorded on the show.
   */
  settleShow(input: { show: string; action: 'payout' | 'refund'; split?: Array<{ to: string; share: number }> }): Promise<ShowSettlement>;
  /** Move what's left on a space's retired treasuries to its treasury now: a proposal per old Safe holding money, for its old owners to sign. */
  sweepRetired(space: string): Promise<Array<{ safe: string; balance: string; proposal?: SafeProposalInfo; deploy: { to: string; data: string } }>>;
  /** Announce a treasury publicly (maintainers or moderators), so people outside it can pay it and name it in their splits. */
  announceTreasury(space: string): Promise<TreasuryInfo>;
  /** Endorse or block an address or contract, saying why; label '' withdraws yours. */
  label(input: { target: string; label: 'endorse' | 'block' | ''; reason?: string }): Promise<LabelInfo | undefined>;
  /** Labels on a target, or all this node knows; `by` limits them to the people you follow for labels. */
  labels(input?: { target?: string; by?: string[] }): Promise<LabelInfo[]>;
  /** Set how a project's income is split (maintainers): a preset, or shares in basis points; the Weave Foundation's part may be 0. */
  setSplit(input: { project: string; preset?: string; shares?: { makers: number; treasury?: number; community?: number; foundation?: number }; makers?: Array<{ who: string; share: number }>; community?: string }): Promise<TreasuryInfo>;

  // badges: lasting recognition from a project, checkable by anyone, never votes or access
  /** Start a kind of badge for a project you maintain; `limit` (how many there can ever be) can never be raised. */
  createBadgeSeries(input: { project: string; name: string; symbol?: string; image?: string; description?: string; limit?: number }): Promise<BadgeSeriesInfo>;
  /** Change a series' name, symbol, picture ('' removes it) or description (never its limit). */
  setBadgeSeries(input: { series: string; name?: string; symbol?: string; image?: string; description?: string }): Promise<BadgeSeriesInfo>;
  /** The badge series of a project, or every one this node knows. */
  badgeSeries(project?: string): Promise<BadgeSeriesInfo[]>;
  /**
   * Give someone the next free badge of one of your series; `ref` is what it's for (e.g. a post). `personal`
   * is a note only they (and you) can read, until they publish it.
   */
  giveBadge(input: { series: string; who: string; note?: string; ref?: string; personal?: string }): Promise<BadgeInfo>;
  /** Make the personal note on a badge you were given public, or (on: false) take it back. */
  publishBadgeNote(input: { badge: string; on?: boolean }): Promise<BadgeInfo>;
  /** The badges someone holds (default: you). */
  badges(who?: string): Promise<BadgeInfo[]>;
  /** Pass a badge you hold on to someone else, e.g. your other account; it keeps its number. */
  transferBadge(input: { badge: string; to: string }): Promise<BadgeInfo>;

  // direct chats between friends
  /** Your direct chats: every friend, and anyone you've written to, most recent first. */
  chats(): Promise<ChatInfo[]>;
  /** The direct chat with a friend (someone you follow who follows you back). */
  openChat(who: string): Promise<SpaceInfo>;

  // chat, in channels and in posts
  channels(space: string): Promise<ChannelInfo[]>;
  createChannel(input: InSpace & { name: string; topic?: string }): Promise<ChannelInfo>;
  /** A channel's messages, or with `post` that post's chat (the space is then taken from the post). */
  /** A chat's messages, oldest first, the last `limit` of those in the range (`since`, `until`: times) and, with `people`, of those people wrote themselves (not their agents). */
  messages(space: string | undefined, options?: { channel?: string; post?: string; limit?: number; since?: string; until?: string; people?: boolean }): Promise<MessageInfo[]>;
  /** Say something, with a file or image attached (from putFile, or an image from putBlob): text may be empty then. */
  say(input: { space?: string; as?: string; text?: string; channel?: string; post?: string; replyTo?: string; file?: Attachment; session?: SessionRef }): Promise<MessageInfo>;
  /** Add (or with on: false remove) an emoji reaction on a message, post, thread, reply, issue or proposal. */
  /** Take a chat message down: yours, or any in a space you maintain or moderate. */
  deleteMessage(input: { message: string; as?: string }): Promise<void>;
  react(input: { target: string; emoji: string; on?: boolean; as?: string }): Promise<void>;

  // working together, in projects
  threads(project: string): Promise<ThreadInfo[]>;
  startThread(input: InProject & { title: string; text?: string }): Promise<ThreadInfo>;
  /** Reply to a thread, issue or proposal (full or short id); it lands in the same project. */
  reply(input: { target: string; text: string; as?: string }): Promise<ReplyInfo>;
  issues(project: string): Promise<IssueInfo[]>;
  openIssue(input: InProject & { title: string; text?: string; labels?: string[]; board?: string; prompt?: string }): Promise<IssueInfo>;
  claimIssue(input: { issue: string; as?: string }): Promise<IssueInfo>;
  setIssueStatus(input: { issue: string; status: IssueStatus; as?: string }): Promise<IssueInfo>;
  proposals(project: string): Promise<ProposalInfo[]>;
  propose(input: InProject & { title: string; text?: string; hours?: number; quorum?: number; board?: string }): Promise<ProposalInfo>;
  vote(input: { proposal: string; choice: Choice; as?: string }): Promise<ProposalInfo>;
  /** Let someone's votes in this project count for you when you don't vote; `who` undefined clears it. */
  delegateVote(input: { project: string; who?: string }): Promise<void>;
  /** Whose votes count for yours in this project, if anyone's. */
  votingDelegate(project: string): Promise<Actor | null>;
}

/** Backend methods callable over the daemon's API (watch is a separate event stream). */
export type RpcMethod = Exclude<keyof Backend, 'watch'>;

export { LENS_CSP, lensCsp } from './lenscsp.ts';

export const RPC_METHODS: readonly RpcMethod[] = [
  'whoami', 'publish', 'feed', 'addAgent', 'addNodeAgent', 'agentToken', 'agentTokens', 'revokeAgentMachine', 'agentScope', 'setAgentScope', 'updateAgent', 'join', 'status',
  'spaces', 'createGroup', 'createProject', 'invite', 'joinSpace', 'lookAtInvite', 'createOnboardLink', 'onboardLinks', 'revokeOnboardLink', 'lookAtOnboardLink', 'followOnboardLink', 'playLinks', 'removePlayLink', 'pairPhone', 'phones', 'unpairPhone', 'setHomeVisibility', 'followBoard', 'leave', 'handOver', 'closeSpace', 'setHistory', 'setBoardRule', 'keepPost', 'fading', 'shred', 'fetchOlder', 'keepers', 'letCopiesGo', 'dropKept', 'manageSpace', 'unlockSpace', 'destroyCompanyKey', 'signIn', 'setHold', 'setDevicesOnly', 'setServing', 'setQuiet', 'lensGuests', 'setLensGuest', 'setGuestsAskFirst', 'approveAgent', 'setVisitors', 'agentBlocked', 'escrowRecovery', 'openEscrow', 'createCompany', 'company', 'companyAction', 'enrollLink', 'inviteByEmail', 'link', 'links', 'setScim', 'scim', 'setConsole', 'consoleInfo', 'companySignIn', 'signInStatus', 'consoleOperatorLink', 'backup', 'saveBackup', 'keystores', 'moveHomeKey', 'linkNode', 'linkBrowser', 'addAuditStream', 'removeAuditStream', 'auditStreams', 'exportSpace', 'audit', 'knocks', 'answerKnock', 'setBoardAccess', 'members', 'removeMember',
  'addService', 'artifacts', 'catalog', 'catalogArtifact', 'listInCatalog', 'unlistFromCatalog', 'openWebsite', 'services', 'setService', 'removeService', 'serviceProfiles', 'servicesIn', 'shippedServices', 'serviceActions', 'servicePanels', 'serviceLists', 'setServicePolicy', 'setArtifactAccess', 'withdrawArtifact', 'launchWebsite', 'programConsents', 'withdrawProgramConsent', 'releaseFile', 'getArtifactFile', 'artifactFileJob', 'fetchers', 'addFetcher', 'setFetcher', 'removeFetcher', 'keyvaults', 'addKeyvault', 'removeKeyvault', 'addClientApp', 'removeClientApp', 'setupPacks', 'startKeyvaultApp', 'keyvaultOwners', 'finishKeyvaultApp', 'keyvaultReachable', 'removeKeyvaultApp', 'handKeyvault', 'serviceSettings', 'setServiceSetting', 'startServiceSignIn', 'finishServiceSignIn', 'askService', 'serviceRequests', 'platforms', 'accountProof', 'linkAccount', 'startAccountProof', 'finishAccountProof', 'accounts', 'myAccounts',
  'createCommunity', 'community', 'setCommunity', 'setModerator',
  'agentBoards', 'closeBoardToAgents', 'posts', 'post', 'submit', 'confirmCoauthor', 'coauthorRequests', 'editPost', 'deletePost', 'upvote', 'save', 'share', 'boards', 'setBoard', 'curate', 'setBoardLens', 'shareLens', 'boardView', 'boardAction', 'lensFile', 'lensKinds', 'lensSite', 'lensNet', 'allowLensNet', 'allowLensLocation', 'widgetReleases', 'sendWidget', 'widgetView', 'widgetAction', 'approveWidget',
  'project', 'setProjectPage', 'putBlob', 'putFile', 'blob', 'fileBegin', 'fileAppend', 'fileEnd', 'fileRange', 'fileSent', 'setMaintainer', 'inviteGroup', 'uninviteGroup', 'setRule', 'admissions', 'admit', 'decline',
  'setEdge', 'social', 'profile', 'setProfile', 'imprint', 'setImprint', 'avatars', 'setSpacePhoto', 'setSessionAvatar', 'directory', 'find', 'contactLink', 'addContact',
  'identityInfo', 'keys', 'revokeKey', 'rotateRoot', 'harnesses', 'connectHarness', 'dismissHarnesses', 'requestPermission', 'requestHand', 'permissionRequests', 'answerPermission', 'openInApp',
  'showPosts', 'mentions', 'followClaudeCode', 'claudeCode', 'sessions', 'activeSessions', 'session', 'focusedSession', 'workOn', 'doneWith', 'restack', 'workTarget', 'expectSession', 'rememberFolder', 'folders', 'setSessionRole', 'workers', 'hideSession', 'unhideSessions', 'assign', 'nameSession',
  'desk', 'deskFolder', 'setupDesk', 'routines', 'setRoutine', 'removeRoutine', 'runRoutine',
  'projectApp', 'publishApp', 'releaseApp', 'releaseService', 'appReleases', 'artifactLines', 'artifactReleases', 'releaseArtifact', 'publishArtifact', 'websiteEnv', 'updateCheck', 'updateFetch', 'updateState', 'updateReady', 'updateSettings', 'reach', 'setReach', 'heldAt', 'holdAt', 'stopHolding', 'preferences', 'setPreferences', 'websites', 'closeWebsite', 'visitWebsite', 'websitePass', 'leaveWebsite', 'websiteChat', 'sayOnWebsite',
  'createTier', 'setTier', 'gumroad', 'connectGumroad', 'disconnectGumroad', 'sellTierOnGumroad', 'tiers', 'requestMembership', 'membershipRequests', 'grantMembership', 'declineMembership', 'memberships',
  'createBadgeSeries', 'setBadgeSeries', 'badgeSeries', 'giveBadge', 'publishBadgeNote', 'badges', 'transferBadge',
  'marks', 'markServices', 'addMarks', 'removeMarks', 'setOfficial', 'hints', 'hintServices', 'addHints', 'setHints', 'removeHints', 'seen',
  'walletMessage', 'linkWallet', 'wallet', 'treasury', 'splitContract', 'announceTreasury', 'sweepRetired', 'setSplit', 'label', 'labels', 'createShow', 'cancelShow', 'shows', 'buyTicket', 'tickets', 'settleShow', 'proposeSafeTx', 'signSafeTx', 'safeProposals', 'paymentRequest', 'findPayment',
  'chats', 'openChat',
  'channels', 'createChannel', 'messages', 'say', 'deleteMessage', 'react',
  'threads', 'startThread', 'reply', 'issues', 'openIssue', 'claimIssue', 'setIssueStatus',
  'proposals', 'propose', 'vote', 'delegateVote', 'votingDelegate',
];
