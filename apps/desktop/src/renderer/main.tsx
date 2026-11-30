import { checkForUpdates, UpdatePrompt, UpdateSettings } from './update.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import { LANGUAGES, type LanguageSetting } from '@weave/core';
import { t, TextsProvider, useTexts } from './texts.tsx';
import { createRoot } from 'react-dom/client';
import type { CoauthorRequest, KnockInfo, MembershipRequestInfo, PermissionRequest, ServiceProfileInfo } from '@weave/node/client';
import type { Admission, BoardInfo, ChannelInfo, ChatInfo, MemberInfo, PostInfo, Profile, SessionInfo, WebsiteInfo, SpaceInfo, Status } from '@weave/node/client';
import { ArcadeWell, useArcade } from './arcade.tsx';
import { ChatView } from './chat.tsx';
import { InviteLinkDialog, InviteToDialog, isInviteHref, openInviteLink } from './invites.tsx';
import { mayShare, ShareAdd, ShareBar, ShareMark, startShare, stopShare, useShare } from './share.tsx';
import { joinLinkOf, ONBOARD_IN_TEXT, OnboardLinkDialog, openOnboardLink, QuickRoute, QuickStarts } from './onboardlinks.tsx';
import { AppBadge, HintSigns, NoticeSwitch, NotificationSettings, startNotifications, useHints, type Shown } from './notify.tsx';
import { MarksSettings } from './marks.tsx';
import { Elsewhere, KeysView, Onboarding, Unlock } from './keys.tsx';
import { AgentAsks, AgentsOffer } from './agents.tsx';
import { PhoneConnecting, PhoneNotConnected, PhonePairing } from './phones.tsx';
import { BackupPost, HomeFeed } from './home.tsx';
import { ProjectAvailableView, ProjectLiveView, ProjectServicesView } from './websites.tsx';
import { serviceIcon } from './addservice.tsx';
import { CatalogView } from './catalog.tsx';
import { BoardAgentsSwitch, LensFullscreenButton, LensSwitch, LensView, useLensChoice } from './lens.tsx';
import { LensShareButton } from './lensshare.tsx';
import { endFocus, focusedSpace, onFocus, takeLensFull } from './windowfill.ts';
import { MentionsPanel } from './overlay.tsx';
import { Picker } from './picker.tsx';
import { RoutinesPage, SetupDeskDialog } from './routines.tsx';
import { chooseWorker, SessionsView, WorkerChooser } from './sessions.tsx';
import { Icon, type IconName } from './icons.tsx';
import { api, applyMode, applySkin, bridge, bump, enrollLinkOpened, isActive, isUnread, loadMode, loadSkin, MODES, navigate, postRefOfHref, shortDid, SKINS, SPACE_LINK, spaceRoute, useApi, useRoute, useSeenTick, type AppState, type Mode, type Skin } from './lib.ts';
import { boardIcon, FollowButton, postHref, PostList, PostView, spaceHref, spaceLabel, SortButtons, SubmitDialog } from './posts.tsx';
import { attempt, Avatar, Menu, Modal, ProjectIcon, Sprite, toast, Toasts, WeaveMark } from './ui.tsx';
import { GroupIcon, SpacePhoto } from './avatar-editor.tsx';
import { backFrom, fitHomeScreen, rememberOutside, useBarsFolded, useFoldPlay, useIsPhone, useSwipeBack } from './phonechrome.ts';
import { AgentAvatar } from './avatar.tsx';
import { startAppOpens } from './accounts.tsx';
import { onlyAWebsite, SpaceServices } from './services.tsx';
import {
  CommunityAbout,
  GroupSettings,
  CommunityBanner,
  DelegationBar,
  InboxView,
  MembershipsView,
  InviteDialog,
  LonePost,
  NewDialog,
  NotConnected,
  Page,
  PeopleView,
  ProjectHome,
  ProjectSettings,
  SpaceView,
} from './views.tsx';

type Dialog = { kind: 'new' } | { kind: 'notify' } | { kind: 'marks' } | { kind: 'updates' } | { kind: 'desk' } | { kind: 'invite'; space: SpaceInfo } | { kind: 'link' } | { kind: 'submit'; space?: string; board?: string };

// ---------------------------------------------------------------- side panes, folded

/**
 * Places and the member list can fold to a narrow strip: Places to its icons, the members to their faces, each with
 * its counts. Remembered on this device; the View menu and the button in the pane's head both fold it.
 */
const FOLDED = 'weave-fold';
function useFolded(pane: 'places' | 'members'): [boolean, () => void] {
  const key = `weave.fold.${pane}`;
  const stored = () => {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  };
  // In focus (windowfill.ts) both fold, for now; afterwards they are as they were.
  const [folded, setFolded] = useState(() => !!focusedSpace() || stored());
  useEffect(() => onFocus(() => setFolded(!!focusedSpace() || stored())), [key]);
  useEffect(() => {
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ key: string; folded: boolean }>).detail;
      if (detail.key === key) setFolded(detail.folded);
    };
    addEventListener(FOLDED, changed);
    return () => removeEventListener(FOLDED, changed);
  }, [key]);
  const toggle = () => {
    const next = !folded;
    try {
      localStorage.setItem(key, next ? '1' : '0');
    } catch {
      // Not kept on this device: it stays folded until Weave reloads.
    }
    dispatchEvent(new CustomEvent(FOLDED, { detail: { key, folded: next } }));
  };
  return [folded, toggle];
}

/** The button in a side pane's head: it points the way the pane goes (Places sits left, the members right). */
function FoldButton({ folded, side, onClick }: { folded: boolean; side: 'left' | 'right'; onClick(): void }) {
  const { t } = useTexts();
  const label = folded ? t('pane.unfold') : t('pane.fold');
  return (
    <button className="pane-fold" title={label} aria-label={label} aria-expanded={!folded} onClick={onClick}>
      {folded === (side === 'left') ? '»' : '«'}
    </button>
  );
}

// ---------------------------------------------------------------- places tree

function TreeLink({ href, icon, sprite, image, face, group, label, on, unread, badge, hint, depth = 0, extra, mark }: { href: string; icon?: IconName; sprite?: string; image?: string; face?: boolean; group?: SpaceInfo; label: ReactNode; on: boolean; unread?: boolean; badge?: number; hint?: Shown; depth?: number; extra?: ReactNode; mark?: 'target' | 'path' | 'included' }) {
  // What your hint services say: a number (with badge, e.g. who waits to join), a tint, signs under the number.
  const count = (badge ?? 0) + (hint?.count ?? 0);
  const { t } = useTexts();
  // Share mode (share.tsx): where the link leads has a target and a check, the places above it a check (it lets them in there),
  // and so do the places the + added (their + turned check).
  const classes = [extra ? 'tree-with-extra' : '', mark ? `share-${mark}` : ''].filter(Boolean).join(' ');
  return (
    <li style={{ paddingLeft: depth * 14 }} className={classes || undefined}>
      <a className={`tree-link${on ? ' on' : ''}${unread ? ' unread' : ''}${hint?.tone ? ` tint-${hint.tone}` : ''}`} href={href} title={hint?.tooltip ?? (typeof label === 'string' ? label : undefined)}>
        {/* People (face): their avatar; groups: their photo or their people's faces; spaces: their icon or sprite. */}
        {group ? <GroupIcon space={group} size={16} /> : sprite ? face ? <Avatar did={sprite} size={16} /> : image ? <ProjectIcon id={sprite} icon={image} size={16} /> : <Sprite seed={sprite} size={16} /> : icon && <Icon name={icon} />}
        <span className="tree-label">{label}</span>

        {(!!count || !!hint?.signs.length) && (
          <span className="tree-hints">
            {!!count && <span className="badge">{count}</span>}
            {hint && <HintSigns signs={hint.signs} />}
          </span>
        )}
      </a>
      {(mark === 'target' || mark === 'path') && (
        <span className="share-marks">
          {mark === 'target' && <ShareMark kind="target" title={t('sharemode.target')} />}
          <ShareMark kind="check" title={t('sharemode.joins')} />
        </span>
      )}
      {extra}
    </li>
  );
}

/** A space in the tree; the open one shows its boards and channels underneath. */
function TreeSpace({ space, route, waiting }: { space: SpaceInfo; route: string[]; waiting: number }) {
  useSeenTick(); // unread state lives in localStorage; re-check when something was marked seen
  const { t } = useTexts();
  const base = spaceHref(space);
  const open = route[1] === space.id;
  // Its channels come with the space itself: one `spaces` answer for the whole tree, not a call per space (G5N4EzO0).
  const channels = space.channels;
  const hasBoards = space.kind === 'project' || space.kind === 'group';   // a group: the boards its owner made
  const { data: boards } = useApi(() => (open && hasBoards ? api<BoardInfo[]>('boards', space.id) : Promise.resolve([])), [space.id, open]);
  const { data: rooms } = useApi(() => (open && space.kind === 'project' ? api<WebsiteInfo[]>('websites', space.id) : Promise.resolve([])), [space.id, open]);
  const { data: services } = useApi(() => (open && space.kind === 'project' ? api<ServiceProfileInfo[]>('servicesIn', space.id).then((all) => all.filter((s) => !onlyAWebsite(s.contract))).catch(() => []) : Promise.resolve([])), [space.id, open]);
  const unread = (channels ?? []).some((c) => isUnread(`${space.id}/${c.name}`, c.last));
  const [view, arg] = [route[2], route[3]];
  // Share mode: which of these the link leads to (a board, Live with a website chosen, or the space), or that it lets them in here too.
  const share = useShare();
  const shareable = share.on && mayShare(space);
  const targetHere = shareable && open;
  const boardTarget = targetHere && view === 'b' ? arg : undefined;
  const liveTarget = targetHere && view === 'live' && !!share.website;
  const spaceMark = targetHere ? (boardTarget || liveTarget ? 'path' : 'target') : shareable && share.also.includes(space.id) ? 'included' : undefined;
  // What waits for you here (hints: Unread counts on the node), for the space and what shows of it.
  const shownBoards = open && hasBoards ? (boards ?? []) : [];
  const shownChannels = open ? (channels ?? []) : [];
  const [here, ...under] = useHints('place', [{ space: space.id }, ...shownBoards.map((b) => ({ board: { space: space.id, name: b.name } })), ...shownChannels.map((c) => ({ channel: { space: space.id, name: c.name } }))]);
  const boardHint = (name: string) => under[shownBoards.findIndex((b) => b.name === name)];
  const channelHint = (name: string) => under[shownBoards.length + shownChannels.findIndex((c) => c.name === name)];
  return (
    <>
      <TreeLink href={base} sprite={space.id} image={space.icon} group={space.kind === 'group' ? space : undefined} label={space.name} on={open && !view} unread={!open && unread} badge={waiting} hint={here} extra={<ShareAdd space={space} route={route} />} mark={spaceMark} />
      {open && (
        <>
          {hasBoards &&
            (boards ?? []).map((b) => <TreeLink key={b.name} depth={1} href={`${base}/b/${b.name}`} icon={boardIcon(b)} label={`${b.title} (${b.count})`} on={view === 'b' && arg === b.name} hint={boardHint(b.name)} mark={boardTarget === b.name ? 'target' : undefined} />)}
          {(channels ?? []).map((c) => (
            <TreeLink
              key={c.name}
              depth={1}
              href={space.kind === 'project' && c.name === 'general' ? base : `${base}/c/${c.name}`}
              icon="hash"
              label={c.name}
              on={space.kind === 'project' && c.name === 'general' ? false : view === 'c' && (arg ?? 'general') === c.name}
              unread={isUnread(`${space.id}/${c.name}`, c.last)}
              hint={channelHint(c.name)}
            />
          ))}
          {space.kind === 'project' && <TreeLink depth={1} href={`${base}/live`} icon="globe" label={rooms?.length ? t('nav.live.n', { n: rooms.length }) : t('nav.live')} on={view === 'live'} unread={!!rooms?.length} mark={liveTarget ? 'target' : undefined} />}
          {space.kind === 'project' && <TreeLink depth={1} href={`${base}/available`} icon="store" label={t('nav.available')} on={view === 'available'} />}
          {space.kind === 'project' && <TreeLink depth={1} href={`${base}/services`} icon="zap" label={t('nav.services')} on={view === 'services' && !arg} />}
          {space.kind === 'project' && (services ?? []).map((s) => <TreeLink key={s.did} depth={2} href={`${base}/services/${s.did}`} icon={serviceIcon(s)} label={s.name} on={view === 'services' && arg === s.did} />)}
          <TreeLink depth={1} href={`${base}/catalog`} icon="bookmark" label={t('nav.catalog')} on={view === 'catalog'} />
          {space.kind === 'project' && !bridge.web && <TreeLink depth={1} href={`${base}/routines`} icon="clock" label={t('nav.routines')} on={view === 'routines'} />}
          {space.kind === 'project' && <TreeLink depth={1} href={`${base}/settings`} icon="gear" label={t('nav.settings')} on={view === 'settings'} badge={waiting} />}
          {space.kind === 'community' && <TreeLink depth={1} href={`${base}/about`} icon="gear" label={t('nav.about')} on={view === 'about'} />}
          {space.kind === 'group' && <TreeLink depth={1} href={`${base}/settings`} icon="gear" label={t('nav.settings')} on={view === 'settings'} />}
        </>
      )}
    </>
  );
}

/**
 * Weave Web: how far this browser is, in a thin bar over everything: connecting to its storage node, content coming in
 * (with how much), or no connection. Just linked to a computer: where the content comes from, and to leave Weave open
 * there. Gone a few seconds after things go quiet.
 */
function WebSyncBar() {
  const { t } = useTexts();
  const [progress, setProgress] = useState(() => bridge.web!.progress());
  const [, setNow] = useState(0);
  useEffect(() => bridge.web!.onProgress(setProgress), []);
  // While it shows, look again each second: it goes when nothing new came for a while.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const recent = Date.now() - progress.at < 4000;
  const waitingForComputer = progress.linked && progress.state === 'connected' && progress.received === 0;
  let text: string | undefined;
  if (progress.state === 'start' || progress.state === 'connecting') text = t('websync.connecting');
  else if (progress.state === 'offline') text = t('websync.offline');
  else if (recent) text = t('websync.receiving', { n: progress.received.toLocaleString() });
  else if (waitingForComputer) text = t('websync.waiting');
  if (!text) return null;
  return (
    <div className={`web-sync${progress.state === 'offline' ? ' offline' : ''}`} role="status" title={progress.detail}>
      <span className="web-sync-dot" aria-hidden="true" />
      <span>{text}</span>
      {progress.linked && progress.state !== 'offline' && <span className="web-sync-hint">{t('websync.computer')}</span>}
    </div>
  );
}

/** In the places tree's head: share mode on, or off again. */
function ShareToggle() {
  const { t } = useTexts();
  const { on } = useShare();
  return (
    <button className={`pane-share${on ? ' on' : ''}`} title={t('sharemode.button.title')} aria-pressed={on} onClick={on ? stopShare : startShare}>
      <Icon name="share" /> {t('sharemode.button')}
    </button>
  );
}

function Places({ spaces, chats, route, waiting, inbox, onNew }: { spaces: SpaceInfo[]; chats: ChatInfo[]; route: string[]; waiting: Admission[]; inbox: number; onNew(): void }) {
  useSeenTick(); // unread state lives in localStorage
  const [folded, fold] = useFolded('places');
  const { t } = useTexts();
  const chatHints = useHints('place', chats.map((c) => ({ space: c.space.id })));
  const section = (kind: SpaceInfo['kind'], title: string, icon: IconName) => {
    const list = spaces.filter((s) => s.kind === kind && !s.closed);
    return (
      <>
        <li className="tree-head">
          <Icon name={icon} /> {title}
        </li>
        {list.map((s) => (
          <TreeSpace key={s.id} space={s} route={route} waiting={waiting.filter((a) => a.project.id === s.id).length} />
        ))}
        {list.length === 0 && <li className="tree-none">{t('tree.none')}</li>}
      </>
    );
  };
  return (
    <aside className={`places${folded ? ' folded' : ''}`}>
      <ArcadeWellIfOn />
      <header className="pane-head">
        <b>{t('tree.places')}</b>
        <ShareToggle />
        <FoldButton folded={folded} side="left" onClick={fold} />
      </header>
      <ul className="tree-view">
        <TreeLink href="#/" icon="home" label={t('nav.home')} on={route.length === 0} />
        <TreeLink href="#/saved" icon="bookmark" label={t('nav.saved')} on={route[0] === 'saved'} />
        <TreeLink href="#/inbox" icon="inbox" label={inbox ? t('nav.inbox.n', { n: inbox }) : t('nav.inbox')} on={route[0] === 'inbox'} />
        <TreeLink href="#/people" icon="users" label={t('nav.people')} on={route[0] === 'people'} />
        <TreeLink href="#/memberships" icon="star" label={t('nav.memberships')} on={route[0] === 'memberships'} />
        {bridge.workOn && <TreeLink href="#/sessions" icon="code" label={t('nav.sessions')} on={route[0] === 'sessions'} />}
        <QuickStarts route={route} />
        <li className="tree-head">
          <Icon name="message" /> {t('tree.chats')}
        </li>
        {chats.map((c, i) => (
          <TreeLink
            key={c.space.id}
            href={`#/d/${c.space.id}`}
            sprite={c.peer.did}
            face
            label={c.peer.name ?? shortDid(c.peer.did)}
            on={route[0] === 'd' && route[1] === c.space.id}
            unread={!!c.last && !c.last.mine && route[1] !== c.space.id && isUnread(`${c.space.id}/general`, c.last.time)}
            hint={chatHints[i]}
          />
        ))}
        {chats.length === 0 && <li className="tree-none">{t('tree.chats.none')}</li>}
        {section('community', t('tree.communities'), 'community')}
        {section('project', t('tree.projects'), 'zap')}
        {section('group', t('tree.groups'), 'users')}
        {spaces.some((s) => s.closed) && (
          <>
            <li className="tree-head">
              <Icon name="lock" /> {t('tree.closed')}
            </li>
            {spaces
              .filter((s) => s.closed)
              .map((s) => (
                <TreeSpace key={s.id} space={s} route={route} waiting={0} />
              ))}
          </>
        )}
      </ul>
      <button className="new-btn" onClick={onNew} title={t('tree.new')}>
        <Icon name="plus" /> {t('tree.new')}
      </button>
    </aside>
  );
}

// ---------------------------------------------------------------- member list

function MemberList({ space, members, meDid }: { space: SpaceInfo; members: MemberInfo[]; meDid: string }) {
  const { t } = useTexts();
  const [folded, fold] = useFolded('members');
  const online = members.filter((m) => m.did === meDid || isActive(m.lastActive));
  const offline = members.filter((m) => !online.includes(m));
  const crown = space.kind === 'project' ? 'maintainer' : space.kind === 'community' ? 'moderator' : 'founder';
  const row = (m: MemberInfo, on: boolean) => {
    const how = m.via
      ? m.invitedByName
        ? t('member.how.via.letin', { group: m.via.name, name: m.invitedByName })
        : t('member.how.via', { group: m.via.name })
      : m.invitedByName
        ? t('member.how.invited', { name: m.invitedByName })
        : t('role.founder');
    const crowned = m.maintainer || (space.kind !== 'project' && m.did === space.founder);
    const name = m.did === meDid ? t('member.you', { name: m.name ?? t('word.you') }) : (m.name ?? shortDid(m.did));
    return (
      <div key={m.did} className={`member${on ? '' : ' away'}`}>
        <a className="member-main" href={`#/space/${encodeURIComponent(m.did)}`} title={`${name}\n${how}`}>
          <Avatar did={m.did} size={24} status={on ? 'online' : 'offline'} />
          <span className="member-name">
            {name}
            {crowned && (
              <span className="crown" title={t(`role.${crown}`)}>
                ★
              </span>
            )}
          </span>
        </a>
        {m.via && <div className="member-sub">{t('member.via.group', { group: m.via.name })}</div>}
        {m.agents.map((agent) => (
          <div key={agent} className="member-sub agent" title={m.name ? t('member.agent.title', { name: m.name }) : t('member.agent.title.theirs')}>
            <AgentAvatar person={m.did} agent={agent} size={14} /> {agent} <span className="agent-tag">{t('word.agent')}</span>
          </div>
        ))}
      </div>
    );
  };
  return (
    <aside className={`members${folded ? ' folded' : ''}`}>
      <ArcadeWellIfOn />
      <header className="pane-head">
        <FoldButton folded={folded} side="right" onClick={fold} />
        <b>{t(space.kind === 'project' ? 'members.participants' : 'members.members', { n: members.length })}</b>
      </header>
      <div className="members-list sunken">
        {/* Its photo: its own picture, or everyone together holding up its banner (those online first). */}
        {space.photoInList && <SpacePhoto space={space} dids={[...online, ...offline].map((m) => m.did)} />}
        {online.length > 0 && <h4>{t('members.online', { n: online.length })}</h4>}
        {online.map((m) => row(m, true))}
        {offline.length > 0 && <h4>{t('members.away', { n: offline.length })}</h4>}
        {offline.map((m) => row(m, false))}
        <SpaceServices space={space} />
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- spaces

/** A project's chat is its channel named general: a name, not a text. */
const GENERAL = 'general';

/** The bars on a phone: folded while reading on (phonechrome.ts), and how to bring them back. */
type Bars = { folded: boolean; unfold(): void };

/**
 * On a phone, the head of a place (a project, group, community or direct chat), and the only bar there: back, the
 * place's icon, its boards as chips (those with something new first, then Live when it has websites), and a menu
 * with the rest, which a tap on the icon opens too: a popover in sections (all its boards, its services, sharing it,
 * how the list is sorted). Folded away while reading on, it leaves the place's icon alone; a tap on it, or pulling the
 * page down, brings it back.
 */
function SpaceBar({ space, chat, route, boards, bars, open, onInviteTo, sorting }: { space?: SpaceInfo; chat?: ChatInfo; route: string[]; boards: BoardInfo[]; bars: Bars; open(d: Dialog): void; onInviteTo?(): void; sorting?: ReactNode }) {
  const { t } = useTexts();
  useSeenTick(); // unread channels live in localStorage
  const [menu, setMenu] = useState(false);
  const routeKey = route.join('/');
  useEffect(() => setMenu(false), [routeKey]);
  const id = space?.id ?? chat?.space.id ?? '';
  const project = space?.kind === 'project';
  const { data: rooms } = useApi(() => (project ? api<WebsiteInfo[]>('websites', id) : Promise.resolve([])), [id]);
  const hints = useHints('place', project ? boards.map((b) => ({ board: { space: id, name: b.name } })) : []);
  const [view, arg] = [route[2], route[3]];
  const base = space ? spaceHref(space) : `#/d/${id}`;
  const name = chat ? (chat.peer.name ?? shortDid(chat.peer.did)) : (space?.name ?? '');
  const icon = (size: number) =>
    chat ? <Avatar did={chat.peer.did} size={size} /> : space?.kind === 'group' ? <GroupIcon space={space} size={size} /> : space?.icon ? <ProjectIcon id={space.id} icon={space.icon} size={size} /> : <Sprite seed={id} size={size} />;

  type Chip = { href: string; icon: IconName; label: string; on: boolean; count?: number; fresh?: boolean };
  let chips: Chip[] = [];
  if (project) {
    const ordered = boards
      .map((b, i) => ({ b, hint: hints[i] }))
      .sort((x, y) => (y.hint?.count ?? 0) - (x.hint?.count ?? 0) || (y.b.active ?? '').localeCompare(x.b.active ?? ''));
    chips = [
      { href: base, icon: 'hash', label: GENERAL, on: !view },
      ...ordered.map(({ b, hint }): Chip => ({ href: `${base}/b/${b.name}`, icon: boardIcon(b), label: b.title, on: view === 'b' && arg === b.name, count: hint?.count })),
      ...(rooms?.length ? [{ href: `${base}/live`, icon: 'globe' as IconName, label: t('nav.live.n', { n: rooms.length }), on: view === 'live', fresh: true }] : []),
    ];
  } else if (space?.kind === 'group') {
    const here = view === 'c' ? (arg ?? 'general') : view ? undefined : 'general';
    chips = [...(space.channels ?? [])]
      .map((c) => ({ c, fresh: isUnread(`${space.id}/${c.name}`, c.last) }))
      .sort((x, y) => Number(y.fresh) - Number(x.fresh) || (y.c.name === 'general' ? 1 : 0) - (x.c.name === 'general' ? 1 : 0))
      .map(({ c, fresh }) => ({ href: c.name === 'general' ? base : `${base}/c/${c.name}`, icon: 'hash', label: c.name, on: here === c.name, fresh: fresh && here !== c.name }));
  }
  const boardItems = chips;
  if (chips.length < 2) chips = [];

  // Folding plays the bar away first, then shows the place's icon (with back beside it); unfolding plays it back in.
  const play = useFoldPlay(bars.folded);

  if (play.away && !menu)
    return (
      <div className="space-float mobile-only">
        <button className="space-float-back" onClick={() => backFrom(route)} title={t('nav.back')} aria-label={t('nav.back')}>
          ‹
        </button>
        <button className="space-dot" onClick={bars.unfold} title={name} aria-label={name}>
          {icon(40)}
        </button>
      </div>
    );

  type Item = { icon: IconName; label: string; go: string | (() => void); on?: boolean; count?: number };
  const page = (path: string) => view === path;
  const services: Item[] = chat
    ? [{ icon: 'user', label: t('chat.hub'), go: `#/space/${encodeURIComponent(chat.peer.did)}` }]
    : project
      ? [
          { icon: 'notes', label: t('space.page'), go: `${base}/page`, on: page('page') },
          { icon: 'store', label: t('nav.available'), go: `${base}/available`, on: page('available') },
          { icon: 'zap', label: t('nav.services'), go: `${base}/services`, on: page('services') },
          { icon: 'bookmark', label: t('nav.catalog'), go: `${base}/catalog`, on: page('catalog') },
          ...(!bridge.web ? [{ icon: 'clock' as IconName, label: t('nav.routines'), go: `${base}/routines`, on: page('routines') }] : []),
          { icon: 'gear', label: t('nav.settings'), go: `${base}/settings`, on: page('settings') },
        ]
      : space?.kind === 'community'
        ? [
            { icon: 'info', label: t('nav.about'), go: `${base}/about`, on: page('about') },
            { icon: 'bookmark', label: t('nav.catalog'), go: `${base}/catalog`, on: page('catalog') },
          ]
        : [
            { icon: 'bookmark', label: t('nav.catalog'), go: `${base}/catalog`, on: page('catalog') },
            { icon: 'gear', label: t('nav.settings'), go: `${base}/settings`, on: page('settings') },
          ];
  const share: Item[] = chat
    ? onInviteTo
      ? [{ icon: 'userPlus', label: t('chat.invite.to'), go: onInviteTo }]
      : []
    : [
        ...(project || space?.kind === 'community' ? [{ icon: 'pencil' as IconName, label: t('word.post'), go: () => open({ kind: 'submit', space: id }) }] : []),
        { icon: 'userPlus', label: t('space.invite'), go: () => space && open({ kind: 'invite', space }) },
      ];
  const boardsList: Item[] = boardItems.map((c) => ({ icon: c.icon, label: c.label, go: c.href, on: c.on, count: c.count }));
  // One list as Places has it: a head per section, a row per thing, the one you're at marked.
  const item = (it: Item) => (
    <li key={it.label}>
      {typeof it.go === 'string' ? (
        <a className={`tree-link space-menu-item${it.on ? ' on' : ''}`} href={it.go} onClick={() => setMenu(false)}>
          <Icon name={it.icon} /> <span className="tree-label">{it.label}</span>
          {!!it.count && <span className="badge">{it.count}</span>}
        </a>
      ) : (
        <button className="tree-link space-menu-item" onClick={() => (setMenu(false), (it.go as () => void)())}>
          <Icon name={it.icon} /> <span className="tree-label">{it.label}</span>
        </button>
      )}
    </li>
  );
  const section = (title: string, body: ReactNode) => (
    <>
      <li className="tree-head">{title}</li>
      {body}
    </>
  );

  return (
    <header className={`space-bar mobile-only${menu ? ' open' : ''}${menu ? '' : play.className}`}>
      <div className="space-bar-row">
        <button className="space-back" onClick={() => backFrom(route)} title={t('nav.back')} aria-label={t('nav.back')}>
          ‹
        </button>
        <button className="space-id" onClick={() => setMenu(!menu)} aria-expanded={menu} title={name}>
          {icon(32)}
          {(chips.length === 0 || menu) && <b>{name}</b>}
        </button>
        {chips.length > 0 && !menu && (
          <nav className="space-chips">
            {chips.map((c) => (
              <a key={c.href} className={`space-chip${c.on ? ' on' : ''}${c.fresh || c.count ? ' fresh' : ''}`} href={c.href}>
                <Icon name={c.icon} /> {c.label}
                {!!c.count && <span className="badge">{c.count}</span>}
              </a>
            ))}
          </nav>
        )}
        <button className="space-menu-btn" onClick={() => setMenu(!menu)} aria-expanded={menu} title={t('space.menu')} aria-label={t('space.menu')}>
          {menu ? '✕' : '☰'}
        </button>
      </div>
      {menu && (
        <>
          <div className="space-menu-scrim" onClick={() => setMenu(false)} />
          <div className="space-menu window" role="menu">
            <ul className="tree-view">
              {boardsList.length > 1 && section(t(project ? 'space.menu.boards' : 'space.menu.channels'), boardsList.map(item))}
              {services.length > 0 && section(t('space.menu.services'), services.map(item))}
              {section(
                t('space.menu.share'),
                <>
                  {share.map(item)}
                  <li className="space-menu-notify">{chat ? <NoticeSwitch who={chat.peer.did} /> : <NoticeSwitch space={id} />}</li>
                </>,
              )}
              {sorting && section(t('space.menu.sort'), <li className="space-menu-tools">{sorting}</li>)}
            </ul>
          </div>
        </>
      )}
    </header>
  );
}

function SpaceScreen({ space, spaces, route, me, waiting, open, bars }: { space: SpaceInfo; spaces: SpaceInfo[]; route: string[]; me: Profile; waiting: Admission[]; open(d: Dialog): void; bars: Bars }) {
  const [view, arg, postId] = [route[2], route[3], route[4]];
  const { data: members } = useApi(() => api<MemberInfo[]>('members', space.id), [space.id]);
  const { data: boards } = useApi(() => (space.kind === 'project' || space.kind === 'group' ? api<BoardInfo[]>('boards', space.id) : Promise.resolve([])), [space.id]);
  const prefix = space.kind === 'group' ? 'g/' : 'p/';
  const { data: info } = useApi(() => (space.kind === 'project' ? api<{ maintainer: boolean }>('project', space.id) : space.kind === 'community' ? api<{ moderator: boolean }>('community', space.id).then((c) => ({ maintainer: c.moderator })) : Promise.resolve({ maintainer: false })), [space.id]);
  const list = members ?? [];
  const mine = waiting.filter((a) => a.project.id === space.id);
  const lensBoard = view === 'b' && arg ? boards?.find((b) => b.name === arg) : undefined;
  const [lensOn, chooseLens] = useLensChoice(space, lensBoard);
  // The lens's view filling the screen (lens.tsx): left again when the board changes.
  // A newcomer's link to it (windowfill.ts) starts it filling Weave's window.
  const [lensFull, setLensFull] = useState(false);
  useEffect(() => setLensFull(!!lensBoard && takeLensFull(space.id, lensBoard.name)), [lensBoard?.name, space.id]);
  const common = { meDid: me.did, meName: me.name, spaces, members: list };
  // A space's own Invite buttons make a Weave link, in share mode (share.tsx); the toolbar's Invite has the plain invite link.
  const invite = startShare;
  const { t } = useTexts();

  let body: ReactNode;
  if (view === 'catalog') {
    // Groups: their founder lists; projects and communities: their maintainers and moderators.
    body = <CatalogView space={space} maintainer={!!info?.maintainer || (space.kind === 'group' && space.founder === me.did)} />;
  } else if (space.kind === 'group' && view === 'settings') {
    body = <GroupSettings group={space} members={list} meDid={me.did} />;
  } else if (space.kind === 'group' && view !== 'b') {
    const channel = view === 'c' ? (arg ?? 'general') : 'general';
    body = (
      <section className="pane-main">
        <header className="pane-head not-mobile">
          <b># {channel}</b>
          <span className="pane-tools">
            <NoticeSwitch space={space.id} />
            <button onClick={invite}>
              <Icon name="userPlus" /> {t('space.invite')}
            </button>
          </span>
        </header>
        <ChatView space={space} channel={channel} meDid={me.did} meName={me.name} members={list} />
      </section>
    );
  } else if (view === 'c') {
    body = (
      <section className="pane-main">
        <header className="pane-head">
          <b># {arg ?? 'general'}</b>
        </header>
        <ChatView space={space} channel={arg ?? 'general'} meDid={me.did} meName={me.name} members={list} />
      </section>
    );
  } else if (space.kind === 'community') {
    if (view === 'post' && arg) body = <PostView id={arg} space={space} {...common} moderator={!!info?.maintainer} back={{ href: spaceHref(space), label: `r/${space.name}` }} />;
    else if (view === 'about') body = <CommunityAbout community={space} members={list} meDid={me.did} />;
    else
      body = (
        <PostList
          title={`r/${space.name}`}
          query={{ space: space.id }}
          spaces={spaces}
          meDid={me.did}
          canCurate={!!info?.maintainer}
          board={undefined}
          above={<CommunityBanner community={space} onInvite={invite} onSubmit={() => open({ kind: 'submit', space: space.id })} />}
          empty={<>{t('posts.none.first')}</>}
        />
      );
  } else if (view === 'b' && arg) {
    const board = boards?.find((b) => b.name === arg);
    if (postId) body = <PostView id={postId} space={space} {...common} moderator={!!info?.maintainer} back={{ href: `${spaceHref(space)}/b/${arg}`, label: board?.title ?? arg }} />;
    // Its client service's view: required by its maintainers, or suggested and chosen here.
    else if (board?.lens && lensOn)
      body = (
        <section className="pane-main">
          <header className="pane-head">
            <b>
              {prefix}{space.name} · {board.title}
            </b>
            <span className="pane-tools">
              <LensShareButton space={space} board={board} meDid={me.did} />
              <BoardAgentsSwitch space={space} board={board} />
              <LensFullscreenButton full={lensFull} setFull={setLensFull} />
              <LensSwitch board={board} on={lensOn} choose={chooseLens} />
            </span>
          </header>
          <LensView space={space} board={board} meDid={me.did} onOpen={(post) => navigate(`${spaceHref(space)}/b/${arg}/${post}`)} full={lensFull} setFull={setLensFull} />
        </section>
      );
    else
      body = (
        <PostList
          title={
            <>
              {prefix}{space.name} · {board?.title ?? arg}
            </>
          }
          query={{ space: space.id, board: arg }}
          spaces={spaces}
          meDid={me.did}
          board={board}
          canCurate={!!info?.maintainer}
          toolbar={
            <>
              {board && <LensSwitch board={board} on={lensOn} choose={chooseLens} />}
              <button className="not-mobile" onClick={() => open({ kind: 'submit', space: space.id, board: arg })}>
                <Icon name="pencil" /> {t(board?.type === 'issues' ? 'board.open.issue' : board?.type === 'proposals' ? 'board.propose' : 'board.post')}
              </button>
            </>
          }
          above={board?.type === 'proposals' ? <DelegationBar project={space} members={list} meDid={me.did} /> : undefined}
          empty={<>{t('board.empty', { board: board?.title ?? arg })}</>}
        />
      );
  } else if (view === 'live') {
    body = <ProjectLiveView project={space} members={list} meDid={me.did} />;
  } else if (view === 'available') {
    body = <ProjectAvailableView project={space} />;
  } else if (view === 'services') {
    body = <ProjectServicesView project={space} members={list} meDid={me.did} focus={arg} />;
  } else if (view === 'routines') {
    body = <RoutinesPage project={space} />;
  } else if (view === 'settings') {
    body = <ProjectSettings project={space} spaces={spaces} members={list} meDid={me.did} tab={arg} />;
  } else {
    body = <ProjectHome project={space} members={list} meDid={me.did} meName={me.name} spaces={spaces} onInvite={invite} pageView={view === 'page'} />;
  }
  // On a phone, posting to a board is a button of its own, low on the right, and only in boards.
  const board = view === 'b' && arg && !postId && !(lensBoard?.lens && lensOn) ? boards?.find((b) => b.name === arg) : undefined;
  // How a list of posts is sorted (and following it, its lens): on a phone in the bar's menu, not over the list.
  const sorting = board ? (
    <>
      <SortButtons query={{ space: space.id, board: board.name }} board={board} />
      <FollowButton space={space.id} board={board} row />
      <LensSwitch board={board} on={lensOn} choose={chooseLens} className="tree-link" />
    </>
  ) : space.kind === 'community' && !view ? (
    <SortButtons query={{ space: space.id }} />
  ) : undefined;
  const fab = board && (
    <button className="fab mobile-only" onClick={() => open({ kind: 'submit', space: space.id, board: board.name })}>
      <Icon name="pencil" /> {t(board.type === 'issues' ? 'board.open.issue' : board.type === 'proposals' ? 'board.propose' : 'board.post')}
    </button>
  );

  return (
    <>
      <div className="center">
        <SpaceBar space={space} route={route} boards={boards ?? []} bars={bars} open={open} sorting={sorting} />
        {mine.length > 0 && view !== 'settings' && (
          <a className="notice" href={`${spaceHref(space)}/settings/people`}>
            <Icon name="inbox" /> {t('space.waiting', { name: mine[0].name ?? t('word.someone'), group: mine[0].group.name, more: mine.length - 1 })}
          </a>
        )}
        {body}
        {fab}
      </div>
      <MemberList space={space} members={list} meDid={me.did} />
    </>
  );
}

/** A direct chat with a friend: just the chat, Discord-DM style. */
function DirectScreen({ chat, me, route, bars, open }: { chat: ChatInfo; me: Profile; route: string[]; bars: Bars; open(d: Dialog): void }) {
  const { data: members } = useApi(() => api<MemberInfo[]>('members', chat.space.id), [chat.space.id]);
  const { t } = useTexts();
  const name = chat.peer.name ?? shortDid(chat.peer.did);
  const [inviting, setInviting] = useState(false);
  return (
    <div className="center">
      <SpaceBar chat={chat} route={route} boards={[]} bars={bars} open={open} onInviteTo={chat.friend ? () => setInviting(true) : undefined} />
      {inviting && <InviteToDialog chat={chat.space} peerName={name} onClose={() => setInviting(false)} />}
      {!chat.friend && (
        <div className="notice">
          <Icon name="lock" /> {t('chat.readonly', { name })}
        </div>
      )}
      <section className="pane-main">
        <header className="pane-head not-mobile">
          <b>
            <Icon name="message" /> @{name}
          </b>
          <span className="pane-tools">
            <NoticeSwitch who={chat.peer.did} />
            {chat.friend && (
              <button onClick={() => setInviting(true)} title={t('chat.invite.title', { name })}>
                <Icon name="userPlus" /> {t('chat.invite.to')}
              </button>
            )}
            <button onClick={() => navigate(`#/space/${encodeURIComponent(chat.peer.did)}`)}>
              <Icon name="user" /> {t('chat.hub')}
            </button>
          </span>
        </header>
        <ChatView space={chat.space} channel="general" meDid={me.did} meName={me.name} members={members ?? []} />
      </section>
    </div>
  );
}

/** A post by its id alone, as a post link opens it: shown where it lives when that's one of your places. */
function PublicPost({ id, me, spaces }: { id: string; me: Profile; spaces: SpaceInfo[] }) {
  const { data, error, errorName } = useApi(() => api<PostInfo>('post', id), [id]);
  const { t } = useTexts();
  const home = data && postHref(data);
  useEffect(() => {
    if (home && home !== `#/post/${data.id}`) location.replace(home); // no back step into this redirect
  }, [home]);
  if (error) return <Page title={t('word.post')}>{errorName === 'daemon.post.not.found' || errorName === 'daemon.post.not.found.address' ? t('post.not.here') : error}</Page>;
  return data && home === `#/post/${data.id}` ? <LonePost post={data} meDid={me.did} spaces={spaces} /> : null;
}

/** Where a Weave link goes: this window, or, from the side panel, the main window. */
const go = (hash: string) => (location.hash.startsWith('#/overlay') && bridge.route ? void bridge.route(hash) : navigate(hash));

/** Weave links: clicked in a message, or handed over by the OS when clicked elsewhere. Post addresses open here, not in a browser. */
function openLink(link: string): void {
  const ref = postRefOfHref(link);
  const space = SPACE_LINK.exec(link);
  if (space) return go(spaceRoute(space[1], space[2]));
  if (link.startsWith('weave:enroll:')) {
    if (document.querySelector('.welcome')) enrollLinkOpened(link);
    else toast(t('link.enroll.taken'));
    return;
  }
  if (isInviteHref(link)) return openInviteLink(link);
  if (ONBOARD_IN_TEXT.test(link)) return openOnboardLink(ONBOARD_IN_TEXT.exec(link)![0]);
  // Weave Web's "Open in the Weave app": the link it was opened with, handed over by the OS.
  const joined = joinLinkOf(link);
  if (joined) return openOnboardLink(joined);
  if (!ref) return toast(t('link.paste'));
  if (!ref.startsWith('http')) return go(`#/post/${ref}`);
  api<PostInfo>('post', ref).then(
    (post) => go(postHref(post)),
    () => toast(t('link.post.not.here'), 'error'),
  );
}
bridge.onLink(openLink);

const CONTACT_LINK = /weave:contact:[A-Za-z0-9_-]+/;
const INVITE_IN_TEXT = /weave:(?:invite|knock):[A-Za-z0-9_-]+/;

/** Paste a link someone sent, or the whole message it came in: an invite asks to join, a contact link adds them, a post or space opens. */
function OpenLinkDialog({ onClose }: { onClose(): void }) {
  const { t } = useTexts();
  const [text, setText] = useState('');
  const open = async () => {
    const onboard = ONBOARD_IN_TEXT.exec(text)?.[0];
    if (onboard) {
      onClose();
      return openOnboardLink(onboard);
    }
    const invite = INVITE_IN_TEXT.exec(text)?.[0];
    if (invite) {
      onClose();
      return openInviteLink(invite);
    }
    const contact = CONTACT_LINK.exec(text)?.[0];
    if (contact) {
      const p = await attempt(() => api<Profile>('addContact', contact), t('contact.added'));
      if (!p) return;
      bump();
      onClose();
      return navigate(`#/space/${encodeURIComponent(p.did)}`);
    }
    const link = text.trim();
    if (!postRefOfHref(link) && !SPACE_LINK.test(link) && !link.startsWith('weave:enroll:')) return toast(t('link.open.unknown'), 'error');
    onClose();
    openLink(link);
  };
  return (
    <Modal title={t('link.open.title')} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void open();
        }}
      >
        <p className="small">{t('link.open.about')}</p>
        <textarea className="wide" required autoFocus rows={4} placeholder={t('link.open.placeholder')} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="buttons">
          <button type="button" onClick={onClose}>
            {t('button.cancel')}
          </button>
          <button className="default">{t('inv.open')}</button>
        </div>
      </form>
    </Modal>
  );
}
// The side panel's links open here.
bridge.onRoute?.(navigate);

/**
 * A post in a list (and a line in the side panel) opens anywhere you click or tap it, not only on its title: a
 * plain click outside its buttons and links follows its title link. Selecting text doesn't count as a click.
 */
document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const target = event.target as Element | null;
  const row = target?.closest?.<HTMLElement>('.post-row, .panel-line');
  if (!row || target!.closest('a, button, input, textarea, select, label, summary, [role="button"], .votes')) return;
  if (getSelection()?.toString()) return;
  row.querySelector<HTMLAnchorElement>('a.post-title, .panel-line > a')?.click();
});

/** Ctrl+click (Cmd+click on a Mac) on a post: work on it in the Claude app. */
document.addEventListener(
  'click',
  (event) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    const post = (event.target as Element | null)?.closest?.<HTMLElement>('[data-post]')?.dataset.post;
    if (!post) return;
    event.preventDefault();
    event.stopPropagation();
    if (!bridge.workOn) return toast(t('work.desktop.only'));
    // Your available workers for it, to pick from; without any, it goes where it was last.
    const pick = async () => {
      const [item, workers] = await Promise.all([api<PostInfo>('post', post), api<SessionInfo[]>('workers', { post })]);
      return workers.length ? chooseWorker(item.title, workers) : { usual: true as const };
    };
    pick()
      .then((choice) => (choice ? bridge.workOn!(post, 'usual' in choice ? undefined : choice) : { how: 'cancelled' as const }))
      .then(
      (r) => {
        if (r.how === 'cancelled') return;
        if (r.delivered === 'clipboard') toast(t('work.clipboard'));
        else toast(t(r.how === 'new' ? 'work.new' : 'work.back', { where: r.where }));
      },
      (error: Error) => toast(error.message, 'error'),
    );
  },
  true,
);
document.addEventListener('click', (event) => {
  const anchor = (event.target as Element | null)?.closest?.('a[href^="weave:"], a[href^="http://weave.localhost"]');
  if (!anchor) return;
  event.preventDefault();
  openLink(anchor.getAttribute('href')!);
});

// ---------------------------------------------------------------- window

/** Minimize, Maximize/Restore and Close for the app's own title bar (Windows and Linux; macOS has its traffic lights). */
function WindowButtons() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    bridge.onWindowState?.((state) => {
      setMaximized(state.maximized);
      document.documentElement.classList.toggle('window-inactive', !state.focused);
    });
  }, []);
  const { t } = useTexts();
  if (!bridge.windowControl || bridge.platform === 'darwin') return null;
  const control = (action: 'minimize' | 'maximize' | 'close') => () => void bridge.windowControl!(action).then((state) => setMaximized(state.maximized));
  return (
    <div className="title-bar-controls">
      <button aria-label={t('window.minimize')} tabIndex={-1} onClick={control('minimize')} />
      <button aria-label={t(maximized ? 'window.restore' : 'window.maximize')} tabIndex={-1} onClick={control('maximize')} />
      <button aria-label={t('window.close')} tabIndex={-1} onClick={control('close')} />
    </div>
  );
}

/** The Arcade look's well of tetrominoes behind a side panel. */
function ArcadeWellIfOn() {
  return useArcade() ? <ArcadeWell /> : null;
}

function ToolButton({ icon, label, onClick, href, on, className = '' }: { icon: IconName; label: string; onClick?(): void; href?: string; on?: boolean; className?: string }) {
  const inner = (
    <>
      <Icon name={icon} size={24} />
      <span>{label}</span>
    </>
  );
  return href ? (
    <a className={`tool${on ? ' on' : ''} ${className}`} href={href} aria-label={label}>
      {inner}
    </a>
  ) : (
    <button className={`tool${on ? ' on' : ''} ${className}`} onClick={onClick} aria-label={label}>
      {inner}
    </button>
  );
}

/**
 * On a phone, what the menu bar and the toolbar's other buttons are on a computer: your hub (your avatar, links and
 * theme are there), Keys & devices, a link, something new, and how Weave looks here.
 */
function MeView({ me, open, look }: { me: Profile; open(dialog: Dialog): void; look: { skin: Skin; mode: Mode; language: LanguageSetting; setSkin(s: Skin): void; setMode(m: Mode): void; setLanguage(l: LanguageSetting): void } }) {
  const { t } = useTexts();
  const row = (icon: IconName, label: string, to: string | (() => void)) =>
    typeof to === 'string' ? (
      <a className="me-row" href={to}>
        <Icon name={icon} /> {label}
      </a>
    ) : (
      <button className="me-row" onClick={to}>
        <Icon name={icon} /> {label}
      </button>
    );
  return (
    <Page title={t('nav.me')}>
      <a className="me-row me-hub" href="#/space">
        <Avatar did={me.did} size={40} />
        <span>
          <b>{me.name ?? t('word.you')}</b>
          <br />
          <small className="muted">{t('me.hub')}</small>
        </span>
      </a>
      <div className="me-rows">
        {row('lock', t('nav.keys'), '#/keys')}
        {row('link', t('tool.link'), () => open({ kind: 'link' }))}
        {row('plus', t('tool.new'), () => open({ kind: 'new' }))}
        {row('megaphone', t('menu.view.notifications'), () => open({ kind: 'notify' }))}
        {row('star', t('menu.view.marks'), () => open({ kind: 'marks' }))}
      </div>
      <h3>{t('me.look')}</h3>
      <div className="field-row-stacked">
        <select
          aria-label={t('me.look')}
          value={look.skin}
          onChange={(e) => {
            applySkin(e.target.value as Skin);
            look.setSkin(e.target.value as Skin);
          }}
        >
          {(Object.keys(SKINS) as Skin[]).map((s) => (
            <option key={s} value={s}>
              {t(`look.${s}`)}
            </option>
          ))}
        </select>
        {/* Light or dark: the Clean look has both; Arcade is always dark, Windows 95 and Cozy always light. */}
        {look.skin === 'clean' && (
          <select
            aria-label={t('me.mode')}
            value={look.mode}
            onChange={(e) => {
              applyMode(e.target.value as Mode);
              look.setMode(e.target.value as Mode);
            }}
          >
            {(Object.keys(MODES) as Mode[]).map((m) => (
              <option key={m} value={m}>
                {t(`mode.${m}`)}
              </option>
            ))}
          </select>
        )}
        <select aria-label={t('me.language')} value={look.language} onChange={(e) => look.setLanguage(e.target.value as LanguageSetting)}>
          {(['system', ...LANGUAGES] as LanguageSetting[]).map((l) => (
            <option key={l} value={l}>
              {t(`language.${l}`)}
            </option>
          ))}
        </select>
      </div>
    </Page>
  );
}

function Shell() {
  const route = useRoute();
  const { data: me } = useApi(() => api<Profile>('profile'), []);
  const { data: spaces } = useApi(() => api<SpaceInfo[]>('spaces'), []);
  const { data: status } = useApi(() => api<Status>('status'), []);
  const { data: laterWords } = useApi(() => bridge.web?.laterWords().catch(() => undefined) ?? Promise.resolve(undefined), []);
  const { data: waiting } = useApi(() => api<Admission[]>('admissions'), []);
  const { data: chats } = useApi(() => api<ChatInfo[]>('chats'), []);
  const { data: requests } = useApi(() => api<MembershipRequestInfo[]>('membershipRequests'), []);
  const { data: knocks } = useApi(() => api<KnockInfo[]>('knocks'), []);
  const { data: coauthors } = useApi(() => api<CoauthorRequest[]>('coauthorRequests'), []);
  const { data: asks } = useApi(() => api<PermissionRequest[]>('permissionRequests').catch(() => []), []);
  const { data: fading } = useApi(() => api<PostInfo[]>('fading').catch(() => []), []);
  const inbox = (waiting?.length ?? 0) + (requests?.length ?? 0) + (knocks?.length ?? 0) + (coauthors?.length ?? 0) + (asks?.length ?? 0) + (fading?.length ?? 0);
  const [dialog, setDialog] = useState<Dialog>();
  const [skin, setSkin] = useState<Skin>(loadSkin);
  const [mode, setMode] = useState<Mode>(loadMode);
  const { t, setting: language, setLanguage } = useTexts();
  // On a phone the places tree is a screen of its own (#/places), left again by picking something or going back.
  const placesOpen = route[0] === 'places';
  const [placesFolded, foldPlaces] = useFolded('places');
  const [membersFolded, foldMembers] = useFolded('members');
  const routeKey = route.join('/');
  const sharing = useShare().on;
  // On a phone: in a place there's only its own bar (SpaceBar), elsewhere the tabs; both fold while reading on.
  const phone = useIsPhone();
  const inPlace = ['p', 'g', 'r', 'd'].includes(route[0]);
  // Home starts folded: its icon floats at the top and the tabs at the bottom are only Places; a tap on the icon, or
  // pulling the page down, brings the title back and widens the tabs.
  // Places, Inbox, People and My hub keep their title and tabs as they are: nothing folds there.
  const atHome = route.length === 0;
  const [barsFolded, setBarsFolded] = useBarsFolded(phone && (inPlace || atHome), routeKey, atHome);
  const bars: Bars = { folded: barsFolded, unfold: () => setBarsFolded(false) };
  const titlePlay = useFoldPlay(barsFolded);
  // A quick start (#/play/<code>) only passes on to where its link leads: back from there must not lead to it again (it
  // would go straight back), so it isn't where one came from.
  useEffect(() => {
    if (!inPlace && route[0] !== 'play') rememberOutside(location.hash);
  }, [routeKey]);
  // Focus (windowfill.ts): on the place a link led to, while one stays there (its posts too); elsewhere it ends.
  const [focus, setFocus] = useState(focusedSpace);
  useEffect(() => onFocus(() => setFocus(focusedSpace())), []);
  useEffect(() => {
    const on = focusedSpace();
    if (on && route[0] !== 'play' && route[0] !== 'post' && route[1] !== on) endFocus();
  }, [routeKey]);
  // Back: out of a place to where it was opened from; from Places, Inbox, People or a hub to Home.
  const back = () => (inPlace ? backFrom(route) : navigate('#/'));
  useSwipeBack(phone && route.length > 0, back);
  if (!me || !spaces) return <div className="desktop" />;

  const space = ['p', 'g', 'r'].includes(route[0]) ? spaces.find((s) => s.id === route[1]) : undefined;
  const chat = route[0] === 'd' ? chats?.find((c) => c.space.id === route[1]) : undefined;
  const whereName = ({ places: 'tree.places', saved: 'nav.saved', inbox: 'nav.inbox', people: 'nav.people', memberships: 'nav.memberships', keys: 'nav.keys', me: 'nav.me', space: route[1] ? 'nav.hub.theirs' : 'nav.hub', post: 'word.post' } as Record<string, string>)[route[0]] ?? 'nav.home';
  const where = space ? spaceLabel(space) : chat ? spaceLabel(chat.space) : t(whereName);
  const close = () => setDialog(undefined);
  const online = !!status && status.peers > 0;

  let body: ReactNode;
  if (space) body = <SpaceScreen space={space} spaces={spaces} route={route} me={me} waiting={waiting ?? []} open={setDialog} bars={bars} />;
  else if (chat) body = <DirectScreen chat={chat} me={me} route={route} bars={bars} open={setDialog} />;
  else {
    let center: ReactNode;
    if (route[0] === 'd') center = <Page title={t('page.chat')}>{chats ? t('chat.not.here') : null}</Page>;
    else if (['p', 'g', 'r'].includes(route[0])) center = <Page title={t('page.not.here')}>{t('space.not.in', { kind: { p: 'project', g: 'group', r: 'community' }[route[0]] })}</Page>;
    else if (route[0] === 'space') center = <SpaceView who={route[1]} meDid={me.did} />;
    else if (route[0] === 'people') center = <PeopleView />;
    else if (route[0] === 'inbox') center = <InboxView admissions={waiting ?? []} knocks={knocks ?? []} />;
    else if (route[0] === 'keys') center = <KeysView />;
    else if (route[0] === 'me') center = <MeView me={me} open={setDialog} look={{ skin, mode, language, setSkin, setMode, setLanguage }} />;
    else if (route[0] === 'sessions') center = <SessionsView />;
    else if (route[0] === 'memberships') center = <MembershipsView meDid={me.did} meName={me.name} />;
    else if (route[0] === 'post' && route[1]) center = <PublicPost id={route[1]} me={me} spaces={spaces} />;
    else if (route[0] === 'play' && route[1]) center = <QuickRoute code={route[1]} />;
    else if (route[0] === 'saved')
      center = <PostList title={<>{t('nav.saved')}</>} query={{ saved: true }} spaces={spaces} meDid={me.did} empty={t('saved.empty')} />;
    // Nobody else can bring a person's data back: a post pinned on Home until a backup was saved, and again when the
    // last one is a month old.
    else center = <HomeFeed spaces={spaces} meDid={me.did} above={status?.backupDue && !bridge.web && <BackupPost due={status.backupDue} />} />;
    // Keys anyone could copy: said everywhere but on Keys & devices, which explains it.
    const unprotected = status?.keystoreWarning && route[0] !== 'keys' && (
      <a className="notice alarm" href="#/keys">
        <Icon name="lock" /> {t('keys.unprotected')}
      </a>
    );
    // A daemon without the services Weave ships (a checkout that didn't build them): no counts, no websites, no releases.
    const shippedMissing = status?.shippedMissing && (
      <div className="notice alarm">
        <Icon name="plug" /> {t('status.shipped.missing')}
      </div>
    );
    // Weave Web: an account made with a passkey came straight in; its words wait on Keys & devices until written down.
    const wordsDue = laterWords && routeKey !== 'keys' && (
      <a className="notice" href="#/keys">
        <Icon name="lock" /> {t('words.later.notice')}
      </a>
    );
    body = (
      <div className="center">
        <DesktopHint />
        {unprotected}
        {wordsDue}
        {shippedMissing}
        {center}
      </div>
    );
  }

  return (
    <div className={`window app-window${placesOpen ? ' places-open' : ''}${space || chat ? ' phone-place' : ''}${barsFolded ? ' bars-folded' : ''}${titlePlay.away ? ' bars-away' : ''}${route.length === 0 ? ' at-home' : ''}${sharing ? ' sharing' : ''}${focus ? ' focus' : ''}${bridge.platform === 'darwin' ? ' mac' : ''}`}>
      {phone && !inPlace && titlePlay.away && (
        <div className="space-float home-float mobile-only">
          {route.length > 0 && (
            <button className="space-float-back" onClick={back} title={t('nav.back')} aria-label={t('nav.back')}>
              ‹
            </button>
          )}
          <button className="space-dot" onClick={() => setBarsFolded(false)} title={t('tabs.show')} aria-label={t('tabs.show')}>
            <WeaveMark size={40} />
          </button>
        </div>
      )}
      <div className={`title-bar app-title${phone && !inPlace ? titlePlay.className : ''}`} onDoubleClick={() => bridge.platform !== 'darwin' && void bridge.windowControl?.('maximize')}>
        <div className="title-bar-text">
          {route.length > 0 && (
            <button className="title-back mobile-only" onClick={back} title={t('nav.back')} aria-label={t('nav.back')}>
              ‹
            </button>
          )}
          <WeaveMark size={14} /> {t('window.title', { where })}
        </div>
        <WindowButtons />
      </div>
      <nav className="menubar">
        <Menu
          label={t('menu.file')}
          items={[
            { label: t('menu.file.new'), onClick: () => setDialog({ kind: 'new' }) },
            { label: t('menu.file.join'), onClick: () => setDialog({ kind: 'new' }) },
            { label: t('menu.file.link'), onClick: startShare },
            ...(bridge.web ? [] : [{ label: t('menu.file.desk'), onClick: () => setDialog({ kind: 'desk' as const }) }]),
            'sep',
            { label: t('menu.file.close'), onClick: () => window.close() },
          ]}
        />
        <Menu
          label={t('menu.view')}
          items={[
            { label: t('nav.home'), onClick: () => navigate('#/') },
            { label: t('nav.saved'), onClick: () => navigate('#/saved') },
            { label: t('nav.inbox'), onClick: () => navigate('#/inbox') },
            { label: t('nav.people'), onClick: () => navigate('#/people') },
            { label: t('nav.hub'), onClick: () => navigate('#/space') },
            { label: t('nav.keys'), onClick: () => navigate('#/keys') },
            ...(bridge.mentions ? [{ label: t('menu.view.mentions'), onClick: () => void bridge.mentions!('show') }] : []),
            'sep',
            { label: `${placesFolded ? '' : '● '}${t('menu.view.places')}`, onClick: foldPlaces },
            { label: `${membersFolded ? '' : '● '}${t('menu.view.members')}`, onClick: foldMembers },
            'sep',
            { label: t('menu.view.refresh'), onClick: bump },
            { label: t('menu.view.notifications'), onClick: () => setDialog({ kind: 'notify' }) },
            { label: t('menu.view.marks'), onClick: () => setDialog({ kind: 'marks' }) },
            ...(bridge.update ? [{ label: t('menu.view.updates'), onClick: () => setDialog({ kind: 'updates' as const }) }] : []),
            'sep',
            ...(Object.keys(SKINS) as Skin[]).map((s) => ({
              label: `${s === skin ? '● ' : ''}${t(`look.${s}`)}`,
              onClick: () => {
                applySkin(s);
                setSkin(s);
              },
            })),
            'sep',
            // Light or dark: the Clean look has both; Arcade is always dark, Windows 95 and Cozy always light.
            ...(Object.keys(MODES) as Mode[]).map((m) => ({
              label: `${m === mode ? '● ' : ''}${t(`mode.${m}`)}`,
              disabled: skin !== 'clean',
              onClick: () => {
                applyMode(m);
                setMode(m);
              },
            })),
            'sep',
            // The language of this device: the system's, or one Weave ships. Names of languages stay in their own language.
            ...(['system', ...LANGUAGES] as LanguageSetting[]).map((l) => ({
              label: `${l === language ? '● ' : ''}${t(`language.${l}`)}`,
              onClick: () => setLanguage(l),
            })),
          ]}
        />
        <Menu
          label={t('menu.posts')}
          items={[
            { label: t('menu.posts.submit'), onClick: () => setDialog({ kind: 'submit', space: space?.kind !== 'group' || route[2] === 'b' ? space?.id : undefined, board: route[2] === 'b' ? route[3] : undefined }) },
            { label: t('menu.posts.invite'), disabled: !space, onClick: () => space && setDialog({ kind: 'invite', space }) },
          ]}
        />
        <Menu
          label={t('menu.help')}
          items={[
            { label: t('menu.help.updates'), onClick: checkForUpdates },
            { label: t('menu.help.about'), onClick: () => alert(t('about.text', { version: WEAVE_VERSION })) },
          ]}
        />
      </nav>
      <div className="toolbar">
        {/* On a phone the toolbar is a tab bar at the bottom; "mobile-only" and "not-mobile" pick its buttons. */}
        <ToolButton icon="notes" label={t('tree.places')} className="mobile-only" href="#/places" on={placesOpen} />
        <ToolButton icon="home" label={t('nav.home')} href="#/" on={route.length === 0} className="not-mobile" />
        <ToolButton icon="bookmark" label={t('nav.saved')} href="#/saved" on={route[0] === 'saved'} className="not-mobile" />
        <ToolButton icon="inbox" label={inbox ? t('nav.inbox.n', { n: inbox }) : t('nav.inbox')} href="#/inbox" on={route[0] === 'inbox' && !placesOpen} />
        <ToolButton icon="users" label={t('nav.people')} href="#/people" on={route[0] === 'people' && !placesOpen} />
        <ToolButton icon="user" label={t('nav.hub')} href="#/space" on={route[0] === 'space' && !route[1]} className="not-mobile" />
        <ToolButton icon="user" label={t('nav.hub')} href="#/space" on={(route[0] === 'me' || route[0] === 'keys' || (route[0] === 'space' && !route[1])) && !placesOpen} className="mobile-only" />
        <span className="tool-sep" />
        <ToolButton icon="pencil" label={t('tool.submit')} className="not-mobile" onClick={() => setDialog({ kind: 'submit', space: space?.kind !== 'group' || route[2] === 'b' ? space?.id : undefined, board: route[2] === 'b' ? route[3] : undefined })} />
        <ToolButton icon="plus" label={t('tool.new')} onClick={() => setDialog({ kind: 'new' })} className="not-mobile" />
        {space && <ToolButton icon="userPlus" label={t('space.invite')} onClick={() => setDialog({ kind: 'invite', space })} className="not-mobile" />}
        {/* A link someone sent (an invite, a contact link, a post): one place for all of them, one click away. */}
        <ToolButton icon="link" label={t('tool.link')} onClick={() => setDialog({ kind: 'link' })} className="not-mobile" />
        <div className="brand">
          <WeaveMark size={40} />
          <div>
            <b>Weave</b>
            <small>{t('brand.tagline')}</small>
          </div>
          <small className="brand-side">
            {t('brand.build')}
            <br />
            {t('brand.share')}
            <br />
            {t('brand.belong')}
          </small>
        </div>
      </div>
      {bridge.web && <WebSyncBar />}
      <div className="panes">
        <Places spaces={spaces} chats={chats ?? []} route={route} waiting={waiting ?? []} inbox={inbox} onNew={() => setDialog({ kind: 'new' })} />
        {body}
      </div>
      <ShareBar route={route} spaces={spaces} />
      <div className="status-bar">
        <p className="status-bar-field">
          <Avatar did={me.did} size={12} /> {me.name ?? t('word.you')}
        </p>
        <p className="status-bar-field">{status ? (online ? t('status.peers', { n: status.peers }) : t('status.peers.none')) : t('status.connecting')}</p>
        {status?.olderPeers ? (
          <p className="status-bar-field" title={t('status.older.title')}>
            {t('status.older', { n: status.olderPeers })}
          </p>
        ) : null}
        {status?.newerPeers ? (
          <p className="status-bar-field" title={t('status.newer.title')}>
            {t('status.newer', { n: status.newerPeers })}
          </p>
        ) : null}
        <p className="status-bar-field">
          <Icon name="lock" size={12} /> {t('status.encrypted')}
        </p>
      </div>
      {dialog?.kind === 'new' && <NewDialog onClose={close} />}
      {dialog?.kind === 'invite' && <InviteDialog space={dialog.space} spaces={spaces ?? []} onClose={close} />}
      {dialog?.kind === 'link' && <OpenLinkDialog onClose={close} />}
      {dialog?.kind === 'submit' && <SubmitDialog spaces={spaces} space={dialog.space} board={dialog.board} onClose={close} />}
      {dialog?.kind === 'notify' && <NotificationSettings onClose={close} />}
      {dialog?.kind === 'marks' && <MarksSettings onClose={close} />}
      {dialog?.kind === 'updates' && <UpdateSettings onClose={close} />}
      {dialog?.kind === 'desk' && <SetupDeskDialog onClose={close} />}
    </div>
  );
}

function App() {
  const [state, setState] = useState<AppState>();
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    bridge.state().then(setState, () => setState({ home: '?', hasIdentity: true, connected: false }));
  }, [nonce]);
  const refresh = () => {
    setNonce((n) => n + 1);
    bump();
  };
  return (
    <>
      {!state ? (
        bridge.phone && <PhoneConnecting />
      ) : bridge.phone && !state.hasIdentity ? (
        <PhonePairing onDone={refresh} />
      ) : bridge.phone && !state.connected ? (
        <PhoneNotConnected name={state.home} onRetry={refresh} />
      ) : state.elsewhere ? (
        <Elsewhere />
      ) : !state.hasIdentity ? (
        <Onboarding onDone={refresh} />
      ) : state.locked ? (
        <Unlock onDone={refresh} />
      ) : !state.connected ? (
        <NotConnected home={state.home} error={state.error} onRetry={refresh} />
      ) : location.hash.startsWith('#/overlay') ? (
        <MentionsPanel />
      ) : location.hash.startsWith('#/picker') ? (
        <Picker />
      ) : (
        <>
          <Shell />
          {bridge.web && <AppBadge />}
          <InviteLinkDialog />
          <OnboardLinkDialog />
          {/* Connecting agents is about the computer they run on, not this phone. */}
          {!bridge.phone && <AgentsOffer />}
          <AgentAsks />
          <WorkerChooser />
          {/* A phone app is updated with the app itself, not from Weave's desktop releases. */}
          {!bridge.phone && <UpdatePrompt />}
        </>
      )}
      <Toasts />
    </>
  );
}

applySkin(loadSkin());
applyMode(loadMode());
fitHomeScreen();
startNotifications();
startAppOpens();
createRoot(document.getElementById('root')!).render(
  <TextsProvider>
    <App />
  </TextsProvider>,
);

const DESKTOP_DOWNLOAD = 'https://github.com/martl-projects/Weave/releases/latest';
const DESKTOP_HINT_KEY = 'weave.desktopHint.hidden';

/** In Weave Web on a computer (not a phone): the desktop app does more; say so until it is hidden. */
function DesktopHint() {
  const { t } = useTexts();
  const onComputer = typeof matchMedia === 'function' && matchMedia('(min-width: 900px) and (pointer: fine)').matches;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(DESKTOP_HINT_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (!bridge.web || !onComputer || hidden) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(DESKTOP_HINT_KEY, '1');
    } catch {
      // Not kept: it shows again next time.
    }
  };
  return (
    <div className="notice desktop-hint">
      <Icon name="download" /> <span className="desktop-hint-text">{t('web.desktop.hint')}</span>
      <a className="desktop-hint-get" href={DESKTOP_DOWNLOAD} target="_blank" rel="noopener noreferrer">
        {t('web.desktop.get')}
      </a>
      <button className="link" title={t('web.desktop.dismiss')} aria-label={t('web.desktop.dismiss')} onClick={hide}>
        ✕
      </button>
    </div>
  );
}
