"use client";

import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type SyntheticEvent } from "react";
import { describeDecision } from "@luxe/typelex";
import {
  Badge,
  BrandMark,
  Button,
  ChatComposer,
  ConnectionBanner,
  CreateRoomForm,
  DisplayNameForm,
  EmptyRoom,
  JoinRoomForm,
  MessageRecord,
  MobileNavDrawer,
  MobileNavTrigger,
  PresenceSummary,
  RoomManagePanel,
  RoomNavItem,
  RoomStatusNotice,
  Skeleton,
  Switch,
  TypelexGlance,
  TypelexInspector,
  TypelexOverride,
  ThemeSelector,
  TypingIndicator,
  type CreateRoomValues,
} from "@luxe/ui";
import { createDirectoryClient, type DirectoryClient } from "./lib/directory";
import { defaultDisplayName, loadStoredDisplayName, saveDisplayName } from "./lib/identity";
import { useNetworkedRooms } from "./useNetworkedRooms";
import { createDefaultFacesStore, type FacesStore } from "./lib/faces";
import { createDefaultThemeStore, DEFAULT_THEME, type ThemeStore } from "./lib/theme";
import { createTypelexCoordinator, type TypelexCoordinator } from "./lib/typelex-coordinator";
import {
  createDefaultPreferencesStore,
  overrideKey,
  SERVER_PREFERENCES,
  type OverrideChoice,
  type PreferencesStore,
} from "./lib/typelex-preferences";
import { faceFor, OFF_VIEW, OVERRIDE_OPTIONS, readingView } from "./lib/typelex-view";
import { createDefaultRoomRepository, createInMemoryRoomRepository } from "./lib/room-repository";
import { attachSoftScrollEnds } from "./lib/soft-scroll-ends";
import { seedRoomIfEmpty } from "./lib/seed";
import {
  createLocalTransport,
  createWebSocketTransport,
  getOrCreateClientId,
  loadClientIdentity,
  saveClientIdentity,
  LOCAL_IDENTITY,
  type RoomSnapshot,
  type Transport,
  type TransportStatus,
} from "./lib/transport";

interface DemoRoom {
  readonly code: string;
  readonly label: string;
  readonly description: string;
  readonly participantCount: number;
  readonly locked?: boolean;
  /** Networked mode: a password-protected room, reached by code. */
  readonly privateRoom?: boolean;
}

const ROOMS: readonly DemoRoom[] = [
  {
    code: "01",
    label: "Velvet Lobby",
    description: "A low-noise room for the work that continues after hours.",
    participantCount: 8,
  },
  {
    code: "02",
    label: "Northbound",
    description: "A quiet room for cross-team handoffs. No messages yet.",
    participantCount: 3,
  },
  {
    code: "03",
    label: "Archive",
    description: "Restricted. Elevated access required.",
    participantCount: 0,
    locked: true,
  },
  {
    code: "04",
    label: "After Hours",
    description: "Informal, off-the-record conversation. No messages yet.",
    participantCount: 12,
  },
];

// First-visit demo content for room "01" (R3) — seeded once into the local repository, never
// re-seeded once any real message exists there. Fixed local-time timestamps (no "Z" suffix, so
// they parse as local time everywhere) rather than `Date.now()`, so the demo transcript always
// reads the same way regardless of when a fresh browser first visits.
//
// A release night that exercises the engine, each line chosen for what it shows (readings as of
// Typelex 0.4.0-dev.2; message 02 must stay the negation, the e2e tests inspect it):
//   01 joy (a reviewed cue, "relieved")          02 withheld: "not" negates "happy"
//   03 anger                                     04 sadness
//   05 fear, with another speaker's quoted anger excluded
//   06 surprise                                  07 no reading: "happy to help" is conventional
//   08 strong joy: "thrilled" plus "!!!"         09 affection
const SEED_MESSAGES = [
  { authorLabel: "Mika Sato", authorHandle: "mika.01", text: "The deployment window moved to 01:30. I am honestly relieved.", sentAt: new Date("2024-01-01T23:41:00").getTime() },
  { authorLabel: "Aoi Mercer", authorHandle: "aoi.signal", text: "I am not happy about the access change.", sentAt: new Date("2024-01-01T23:42:00").getTime() },
  { authorLabel: "Theo Lane", authorHandle: "theo.ops", text: "I’m so annoyed about the outage.", sentAt: new Date("2024-01-01T23:44:00").getTime() },
  { authorLabel: "Mika Sato", authorHandle: "mika.01", text: "I’m sad we lost the staging data.", sentAt: new Date("2024-01-01T23:46:00").getTime() },
  { authorLabel: "Aoi Mercer", authorHandle: "aoi.signal", text: "Blake said “I’m furious,” but honestly I’m just worried about Friday.", sentAt: new Date("2024-01-01T23:49:00").getTime() },
  { authorLabel: "Theo Lane", authorHandle: "theo.ops", text: "Wow, I’m shocked the backups held up.", sentAt: new Date("2024-01-01T23:51:00").getTime() },
  { authorLabel: "Mika Sato", authorHandle: "mika.01", text: "Happy to help with the rollback.", sentAt: new Date("2024-01-01T23:53:00").getTime() },
  { authorLabel: "Aoi Mercer", authorHandle: "aoi.signal", text: "I’m thrilled the migration passed!!!", sentAt: new Date("2024-01-01T23:56:00").getTime() },
  { authorLabel: "Theo Lane", authorHandle: "theo.ops", text: "I love this team.", sentAt: new Date("2024-01-01T23:58:00").getTime() },
];
const SEED_DRAFT = "I really love the restraint in this direction.";

function formatTime(epochMs: number): string {
  const date = new Date(epochMs);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export interface LuxeChatDemoProps {
  /**
   * Initial-state overrides, used only to render fixed scenarios for the design gallery
   * (see docs/DESIGN_GALLERY.md) and visual verification — not a real app feature. Omitting all
   * of these (the normal `<LuxeChatDemo />` usage in `page.tsx`) reproduces the exact normal
   * startup behavior: `LocalTransport` with the seeded room "01" transcript above.
   */
  readonly initialRoomCode?: string;
  readonly initialInspectorExpanded?: boolean;
  readonly initialSelectedMessageId?: string | null;
  readonly initialSelectedEvidenceIndex?: number | null;
  readonly initialFullTraceOpen?: boolean;
  readonly initialDrawerOpen?: boolean;
  /**
   * Extra demo message texts appended to room "01"'s seed content at first mount — fixture-only,
   * for the gallery's long-conversation density screenshot. Not used by the real `<LuxeChatDemo
   * />` call site, and only takes effect on a genuinely first-ever visit (an empty repository) —
   * same as the base seed content it extends.
   */
  readonly initialExtraMessages?: readonly string[];
}

interface Setup {
  readonly transport: Transport;
  /** Networked mode only. */
  readonly directory: DirectoryClient | null;
  /** Networked mode only: the name this browser's user chose, if they chose one. */
  readonly displayName: string | null;
}

function localStorageOrNull(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function createInitialSetup(initialExtraMessages: readonly string[]): Setup {
  const gatewayHttpUrl = typeof window === "undefined" ? undefined : process.env.NEXT_PUBLIC_CHAT_GATEWAY_URL;
  if (gatewayHttpUrl) {
    const identity = loadClientIdentity();
    // Only a name the user chose is sent. Without one the server names this browser "Guest" plus
    // the start of its id, and on a first visit the id here is a placeholder the server replaces:
    // a default built from it named the user one thing here and another to everyone else.
    const displayName = loadStoredDisplayName(localStorageOrNull());
    return {
      transport: createWebSocketTransport({
        gatewayHttpUrl,
        ...identity,
        onIdentity: saveClientIdentity,
        ...(displayName ? { displayName } : {}),
        authorLabel: displayName ?? defaultDisplayName(identity.clientId),
        authorHandle: LOCAL_IDENTITY.handle,
      }),
      directory: createDirectoryClient({ gatewayHttpUrl }),
      displayName,
    };
  }
  return { transport: createInitialTransport(initialExtraMessages), directory: null, displayName: null };
}

function createInitialTransport(initialExtraMessages: readonly string[]): Transport {
  // The server-side render pass of this client component must not touch the network or
  // `localStorage` — it runs in Node, where "real" here would mean something different than
  // what the browser will actually do once it hydrates. A throwaway in-memory transport
  // produces inert initial markup; `useSyncExternalStore`'s `getServerSnapshot` (below) is what
  // actually keeps this from mismatching on hydration.
  if (typeof window === "undefined") {
    return createLocalTransport(createInMemoryRoomRepository());
  }

  const gatewayHttpUrl = process.env.NEXT_PUBLIC_CHAT_GATEWAY_URL;
  if (gatewayHttpUrl) {
    return createWebSocketTransport({
      gatewayHttpUrl,
      clientId: getOrCreateClientId(),
      authorLabel: LOCAL_IDENTITY.label,
      authorHandle: LOCAL_IDENTITY.handle,
    });
  }

  const repository = createDefaultRoomRepository();
  const extraSeedMessages = initialExtraMessages.map((text, index) => ({
    authorLabel: "Mika Sato",
    authorHandle: "mika.01",
    text,
    sentAt: SEED_MESSAGES[SEED_MESSAGES.length - 1]!.sentAt + (index + 1) * 60_000,
  }));
  seedRoomIfEmpty(repository, "01", [...SEED_MESSAGES, ...extraSeedMessages], SEED_DRAFT);
  return createLocalTransport(repository);
}

const EMPTY_ROOM_SNAPSHOT: RoomSnapshot = { messages: [], draft: "" };

/**
 * Opening another room closes one connection and opens the next. When that takes less than
 * this, the status keeps saying "Connected" instead of blinking through "Connecting…".
 */
const SWITCH_GRACE_MS = 300;
/** How near the bottom of the messages counts as "at the bottom", in CSS pixels. */
const PINNED_SLACK_PX = 64;

export function LuxeChatDemo({
  initialRoomCode = "01",
  initialInspectorExpanded = false,
  initialSelectedMessageId = null,
  initialSelectedEvidenceIndex = null,
  initialFullTraceOpen = false,
  initialDrawerOpen = false,
  initialExtraMessages = [],
}: LuxeChatDemoProps = {}) {
  const setupRef = useRef<Setup | null>(null);
  if (setupRef.current === null) {
    setupRef.current = createInitialSetup(initialExtraMessages);
  }
  const { transport, directory } = setupRef.current;
  // Every engine call goes through the coordinator (Slice 4): one compact analysis per message,
  // full traces only for what the inspector shows. Created once per mounted demo.
  const coordinatorRef = useRef<TypelexCoordinator | null>(null);
  if (coordinatorRef.current === null) coordinatorRef.current = createTypelexCoordinator();
  const coordinator = coordinatorRef.current;
  const preferencesRef = useRef<PreferencesStore | null>(null);
  if (preferencesRef.current === null) preferencesRef.current = createDefaultPreferencesStore();
  const preferences = preferencesRef.current;
  const themeRef = useRef<ThemeStore | null>(null);
  if (themeRef.current === null) themeRef.current = createDefaultThemeStore();
  const themeStore = themeRef.current;
  const theme = useSyncExternalStore(themeStore.subscribe, themeStore.getSnapshot, () => DEFAULT_THEME);
  const facesRef = useRef<FacesStore | null>(null);
  if (facesRef.current === null) facesRef.current = createDefaultFacesStore();
  const facesStore = facesRef.current;
  const facesOn = useSyncExternalStore(facesStore.subscribe, facesStore.getSnapshot, () => false);
  const isNetworked = typeof process.env.NEXT_PUBLIC_CHAT_GATEWAY_URL === "string" && process.env.NEXT_PUBLIC_CHAT_GATEWAY_URL.length > 0;

  const [activeRoomCode, setActiveRoomCode] = useState<string>(initialRoomCode);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(initialSelectedMessageId);
  const [selectedEvidenceIndex, setSelectedEvidenceIndex] = useState<number | null>(initialSelectedEvidenceIndex);
  const [inspectorExpanded, setInspectorExpanded] = useState(initialInspectorExpanded);
  const [scoresOpen, setScoresOpen] = useState(false);
  const [fullTraceOpen, setFullTraceOpen] = useState(initialFullTraceOpen);
  const [drawerOpen, setDrawerOpen] = useState(initialDrawerOpen);
  // Networked mode: what the main area shows, and the state of the room forms.
  const [mainView, setMainView] = useState<"room" | "create" | "join" | "manage">("room");
  const [formPending, setFormPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [unlockPending, setUnlockPending] = useState(false);
  const [chosenName, setChosenName] = useState(setupRef.current.displayName);

  const subscribeRoom = useCallback((onChange: () => void) => transport.subscribe(onChange), [transport]);
  const getRoomSnapshot = useCallback(() => transport.getSnapshot(activeRoomCode), [transport, activeRoomCode]);
  const getServerRoomSnapshot = useCallback(() => EMPTY_ROOM_SNAPSHOT, []);
  // Connecting is a side effect, so it lives in an effect: `getSnapshot` must stay pure.
  // `started` is false until the first one runs: until then nothing has been tried, so the
  // status is "Connecting…", not the transport's initial "disconnected".
  const [started, setStarted] = useState(false);
  useEffect(() => {
    transport.activate(activeRoomCode);
    setStarted(true);
  }, [transport, activeRoomCode]);
  const { messages: snapshotMessages, draft, access, participants, typing, pending, role, admin, moderationResult, heldKey, historyLoaded } = useSyncExternalStore(subscribeRoom, getRoomSnapshot, getServerRoomSnapshot);
  const networkedRooms = useNetworkedRooms(directory, transport, activeRoomCode, access);
  // An answer from the server ends the wait on a password form.
  useEffect(() => setUnlockPending(false), [access]);

  const subscribeStatus = useCallback(
    (onChange: () => void) => transport.subscribeStatus(() => onChange()),
    [transport],
  );
  const getStatus = useCallback(() => transport.status, [transport]);
  // The server-rendered page hasn't connected to anything (the local demo has nothing to connect to).
  const getServerStatus = useCallback((): TransportStatus => (isNetworked ? "connecting" : "connected"), [isNetworked]);
  const transportStatus = useSyncExternalStore(subscribeStatus, getStatus, getServerStatus);
  const status: TransportStatus = isNetworked && !started ? "connecting" : transportStatus;
  // The status as shown. A real drop ("Reconnecting…", "Not connected") always shows at once.
  const [hasConnected, setHasConnected] = useState(false);
  const [connectingIsSlow, setConnectingIsSlow] = useState(false);
  useEffect(() => {
    if (status === "connected") setHasConnected(true);
    if (status !== "connecting") {
      setConnectingIsSlow(false);
      return;
    }
    const timer = setTimeout(() => setConnectingIsSlow(true), SWITCH_GRACE_MS);
    return () => clearTimeout(timer);
  }, [status]);
  const shownStatus: TransportStatus = status === "connecting" && hasConnected && !connectingIsSlow ? "connected" : status;

  // Without a chosen name, the same default the server gives this browser's id. Read on every
  // render: the id changes once, when the server issues it, and the room's snapshot changes then too.
  const displayName = chosenName ?? (isNetworked && transport.clientId ? defaultDisplayName(transport.clientId) : LOCAL_IDENTITY.label);

  const prefs = useSyncExternalStore(preferences.subscribe, preferences.getSnapshot, () => SERVER_PREFERENCES);
  const analysisEnabled = prefs.enabled;

  // IME: while a composition is in progress, analysis keeps reading the text committed before it
  // started. The textarea itself is never held back.
  const [composing, setComposing] = useState(false);
  const [compositionBase, setCompositionBase] = useState("");
  const committedDraft = composing ? compositionBase : draft;
  // The keystroke paints first. The reading follows in a deferred render, which React runs
  // straight after when the main thread is idle (no timer, no artificial delay).
  const analyzedDraft = useDeferredValue(committedDraft);

  const listedRooms = networkedRooms.rooms ?? [];
  const pendingRoom = networkedRooms.pending && !listedRooms.some((r) => r.roomId === networkedRooms.pending!.roomId) ? [networkedRooms.pending] : [];
  const rooms: readonly DemoRoom[] = isNetworked
    ? [...listedRooms, ...pendingRoom].map((r) => ({
        code: r.roomId,
        label: r.name,
        description: r.description,
        participantCount: 0,
        privateRoom: r.private,
      }))
    : ROOMS;
  const listedRoom = rooms.find((room) => room.code === activeRoomCode);
  // Networked: the room's name comes with the room list, which may still be loading.
  const roomNamePending = isNetworked && !listedRoom && networkedRooms.rooms === null && !networkedRooms.directoryError;
  const activeRoom: DemoRoom = listedRoom ?? (isNetworked ? { code: activeRoomCode, label: "Room", description: "", participantCount: 0 } : ROOMS[0]!);
  // Networked mode: the room's access decides whether the conversation or a form is shown.
  const locked = isNetworked && (access === "password_required" || access === "password_rejected" || access === "password_changed" || (access === "rate_limited" && activeRoom.privateRoom === true));
  const missing = isNetworked && access === "not_found";
  // Moderation outcomes that end access: shown in words in place of the room.
  const halted = isNetworked && (access === "banned" || access === "locked" || access === "removed" || access === "key_rejected");
  const manager = isNetworked && (role === "owner" || role === "moderator") && !locked && !missing && !halted;
  const showManage = mainView === "manage" && manager;
  const typingNames = (typing ?? []).map((t) => t.displayName);
  const pendingMessages = pending ?? [];
  const connectionLabel = locked
    ? "Password needed"
    : missing
      ? "Not found"
      : access === "banned"
        ? "Banned"
        : access === "locked"
          ? "Room locked"
          : access === "removed"
            ? "Removed"
            : access === "key_rejected"
              ? "Key not accepted"
      : shownStatus === "connected"
        ? "Connected"
        : shownStatus === "connecting"
          ? "Connecting…"
          : shownStatus === "reconnecting"
            ? "Reconnecting…"
            : "Not connected";
  const activeMessages = useMemo(
    () =>
      snapshotMessages.map((message) => {
        const key = overrideKey(activeRoomCode, message.id);
        const override = prefs.overrides.get(key);
        return {
          ...message,
          key,
          override,
          // No engine call at all while analysis is off.
          view: analysisEnabled ? readingView(coordinator.compactFor(key, message.text), override) : OFF_VIEW,
        };
      }),
    [snapshotMessages, activeRoomCode, analysisEnabled, prefs.overrides, coordinator],
  );
  const draftView = analysisEnabled ? readingView(coordinator.draftCompact(analyzedDraft), undefined) : OFF_VIEW;

  // What the area under the top bar shows.
  const body = showManage
    ? "manage"
    : mainView === "create"
      ? "create"
      : mainView === "join"
        ? "join"
        : locked
          ? "locked"
          : missing
            ? "missing"
            : halted
              ? "halted"
              : activeRoom.locked
                ? "restricted"
                : "conversation";
  const messageCount = activeMessages.length + pendingMessages.length;
  // Networked: the room's history hasn't arrived yet, so "No messages yet." would be a guess.
  const loading = isNetworked && body === "conversation" && !historyLoaded && messageCount === 0 && status !== "disconnected";

  // The messages scroll inside the shell. A room opens at its newest message and stays there as
  // messages arrive, unless the reader has scrolled up to read earlier ones.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pinnedRef = useRef(true);
  const scrollToNewest = useCallback(() => {
    const el = scrollRef.current;
    if (el && pinnedRef.current) el.scrollTop = el.scrollHeight;
  }, []);
  useLayoutEffect(() => {
    pinnedRef.current = true;
    if (body !== "conversation" && scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [activeRoomCode, body]);
  useLayoutEffect(() => {
    if (body === "conversation") scrollToNewest();
  }, [activeRoomCode, body, messageCount, loading, scrollToNewest]);
  // The region's own height changes with the window and with the composer under it. Its
  // scrollbar's width (0 when scrollbars overlay the content) goes to the CSS, which takes it
  // off the right padding so the messages line up with the top bar and the composer.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const sync = () => {
      el.style.setProperty("--luxe-scrollbar", `${el.offsetWidth - el.clientWidth}px`);
      scrollToNewest();
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollToNewest]);
  // Scrolling past the first or the newest message gives a little and settles, instead of
  // stopping dead. Wheel and trackpad only; a touch screen has the browser's own edge effect.
  const scrollExtentRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const [scroller, extent, content] = [scrollRef.current, scrollExtentRef.current, scrollBodyRef.current];
    if (scroller && extent && content) return attachSoftScrollEnds({ scroller, extent, content });
  }, []);

  // The cursor goes back to the message box after a send, and into it on opening a room with a
  // mouse or trackpad, so typing always lands there. Not on touch: that would raise the keyboard.
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const focusComposerRef = useRef(false);
  useEffect(() => {
    if (!focusComposerRef.current) return;
    focusComposerRef.current = false;
    if (body === "conversation") composerRef.current?.focus({ preventScroll: true });
  }, [activeRoomCode, body]);
  function trackScroll() {
    const el = scrollRef.current;
    if (el) pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < PINNED_SLACK_PX;
  }
  const selectedMessage = analysisEnabled ? activeMessages.find((message) => message.id === selectedMessageId) : undefined;

  const showInspector = analysisEnabled && inspectorExpanded;
  // The full trace is computed only while the inspector is open, for the one text it shows. The
  // source text is exactly the analyzed text, so evidence spans always index into it.
  const inspectorSourceText = selectedMessage ? selectedMessage.text : analyzedDraft;
  const inspectorResult = showInspector
    ? selectedMessage
      ? coordinator.fullFor(selectedMessage.key, selectedMessage.text)
      : coordinator.draftFull(analyzedDraft)
    : null;
  const glanceView = selectedMessage ? selectedMessage.view : draftView;
  // Label by the message's room position (matching what's printed on the message itself), not
  // its internal `id` — ids are opaque (locally a random UUID; from a server, a server-minted
  // id), neither of which is a meaningful position for a reader.
  const selectedMessageIndex = selectedMessage ? activeMessages.indexOf(selectedMessage) : -1;
  const inspectorTargetLabel = selectedMessage
    ? `Message ${String(selectedMessageIndex + 1).padStart(2, "0")}`
    : "Draft";

  // Below 1161px the analysis sits under the conversation, off screen: bring it into view when
  // it opens or changes subject. On a wide window it's already visible, and this does nothing.
  const inspectorRef = useRef<HTMLElement | null>(null);
  const inspectorOpen = inspectorResult !== null;
  useEffect(() => {
    if (inspectorOpen) inspectorRef.current?.scrollIntoView({ block: "nearest" });
  }, [inspectorOpen, selectedMessageId]);

  function updateDraft(value: string) {
    transport.setDraft(activeRoomCode, value);
    transport.setTyping(activeRoomCode, value.trim().length > 0);
    // An evidence selection is only meaningful against the result it came from. Editing the
    // draft recomputes the draft's reading, whose `evidence` array can be a different length or
    // order — without this, a stale `selectedEvidenceIndex` could silently point at the wrong
    // entry, or one that no longer exists.
    if (!selectedMessage) setSelectedEvidenceIndex(null);
  }

  function selectRoom(code: string) {
    if (code !== activeRoomCode) transport.setTyping(activeRoomCode, false);
    focusComposerRef.current = typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    // Already showing this room's conversation: no effect will run, so move the cursor now.
    if (code === activeRoomCode && body === "conversation" && focusComposerRef.current) composerRef.current?.focus({ preventScroll: true });
    setActiveRoomCode(code);
    setMainView("room");
    setFormError(null);
    setSelectedMessageId(null);
    setSelectedEvidenceIndex(null);
    setScoresOpen(false);
    setFullTraceOpen(false);
    setDrawerOpen(false);
  }

  function inspectMessage(id: string) {
    setSelectedMessageId((current) => {
      const next = current === id ? null : id;
      // Inspecting a message opens the inspector immediately — without this, the user would
      // also have to find and click the separate "Show analysis" control, so the first click
      // on a message would appear to do nothing.
      if (next !== null) setInspectorExpanded(true);
      return next;
    });
    setSelectedEvidenceIndex(null);
  }

  function resetToDraft() {
    setSelectedMessageId(null);
    setSelectedEvidenceIndex(null);
  }

  function toggleAnalysis() {
    if (analysisEnabled) {
      // Turning analysis off closes everything that shows a reading.
      setInspectorExpanded(false);
      setSelectedMessageId(null);
      setSelectedEvidenceIndex(null);
    }
    preferences.setEnabled(!analysisEnabled);
  }

  function changeOverride(value: string | null) {
    if (!selectedMessage) return;
    if (value === null) preferences.clearOverride(selectedMessage.key);
    else if (OVERRIDE_OPTIONS.some((o) => o.value === value)) preferences.setOverride(selectedMessage.key, value as OverrideChoice);
  }

  function startComposition() {
    setCompositionBase(draft);
    setComposing(true);
  }

  function openForm(view: "create" | "join") {
    setMainView(view);
    setFormError(null);
    setFormPending(false);
    setDrawerOpen(false);
  }

  async function createRoom(values: CreateRoomValues) {
    setFormPending(true);
    setFormError(null);
    const r = await networkedRooms.create(values);
    setFormPending(false);
    if (!r.ok) return setFormError(r.message);
    selectRoom(r.roomId);
  }

  async function joinByCode({ code, password, roomKey }: { code: string; password: string; roomKey: string }) {
    setFormPending(true);
    setFormError(null);
    const r = await networkedRooms.joinByCode(code, password, roomKey || undefined);
    setFormPending(false);
    if (!r.ok) return setFormError(r.message);
    selectRoom(r.roomId);
  }

  function unlock({ password }: { password: string }) {
    setUnlockPending(true);
    transport.setRoomPassword(activeRoomCode, password);
  }

  function saveName(name: string) {
    saveDisplayName(localStorageOrNull(), name);
    setChosenName(name);
    transport.setDisplayName(name);
  }

  function sendMessage(event: SyntheticEvent<HTMLFormElement | HTMLTextAreaElement>) {
    event.preventDefault();
    if (activeRoom.locked) return;
    if (!draft.trim()) return;
    pinnedRef.current = true;
    transport.sendMessage(activeRoomCode, draft);
    // The Send button disables itself once the draft is empty, which would drop the focus.
    composerRef.current?.focus({ preventScroll: true });
  }

  const channelNavigation = (
    <>
      <BrandMark />
      <div className="luxe-app__sidebar-section">
        <span className="luxe-kicker">Rooms</span>
        <nav className="luxe-app__sidebar-nav">
          {rooms.map((room, index) => (
            <RoomNavItem
              active={room.code === activeRoomCode}
              // Networked room codes are 10 characters: the list shows the position, and the room
              // header shows a private room's code for sharing.
              code={isNetworked ? String(index + 1).padStart(2, "0") : room.code}
              key={room.code}
              label={room.label}
              locked={room.locked}
              note={room.privateRoom ? "Private room" : undefined}
              onClick={() => selectRoom(room.code)}
              // About to be opened: fetch its pass now, so the click doesn't wait for it.
              onFocus={room.privateRoom ? undefined : () => transport.prepare?.(room.code)}
              onPointerEnter={room.privateRoom ? undefined : () => transport.prepare?.(room.code)}
            />
          ))}
        </nav>
        {isNetworked && networkedRooms.directoryError ? (
          <p className="luxe-app__sidebar-note" role="status">
            {networkedRooms.directoryError}
          </p>
        ) : null}
        {isNetworked && networkedRooms.rooms === null && !networkedRooms.directoryError ? (
          <p className="luxe-app__sidebar-note" role="status">
            Loading rooms…
          </p>
        ) : null}
      </div>
      {isNetworked ? (
        <div className="luxe-app__sidebar-section">
          <Button fullWidth onClick={() => openForm("create")} tone="quiet" type="button">
            Create room
          </Button>
          <Button fullWidth onClick={() => openForm("join")} tone="quiet" type="button">
            Join with a code
          </Button>
        </div>
      ) : null}
      <div className="luxe-app__sidebar-footer">
        <div className="luxe-app__identity">
          {isNetworked ? <DisplayNameForm onSave={saveName} value={displayName} /> : <strong>{LOCAL_IDENTITY.label}</strong>}
        </div>
        <ThemeSelector onChange={themeStore.set} value={theme} />
        <Switch checked={facesOn} label="Comic faces" onChange={facesStore.set} />
      </div>
    </>
  );

  return (
    <main className="luxe-app">
      <div className="luxe-app__grid">
        <aside aria-label="Channel navigation" className="luxe-app__sidebar">
          {channelNavigation}
        </aside>

        <MobileNavDrawer label="Channel navigation" onClose={() => setDrawerOpen(false)} open={drawerOpen}>
          {channelNavigation}
        </MobileNavDrawer>

        <section aria-label={`${activeRoom.label} conversation`} className="luxe-app__main">
          <header className="luxe-app__topbar">
            <MobileNavTrigger onClick={() => setDrawerOpen(true)} />
            <div className="luxe-app__room-title">
              {/* The top bar always names the room you're connected to, even while a form is open. */}
              {isNetworked && activeRoom.privateRoom ? <span>Private room</span> : null}
              <h1 className={roomNamePending ? undefined : "luxe-app__enter"} data-pending={roomNamePending || undefined} key={roomNamePending ? "pending" : activeRoom.label}>
                {activeRoom.label}
              </h1>
            </div>
            <div className="luxe-app__topbar-meta">
              {isNetworked ? (
                <Badge dot live={connectionLabel === "Connected"} plain tone={shownStatus === "connected" && !locked && !missing ? "success" : "warning"}>
                  {connectionLabel}
                </Badge>
              ) : (
                <Badge dot plain tone="success">
                  Local session
                </Badge>
              )}
              {isNetworked && participants && !locked ? <PresenceSummary count={participants.length} label="here" names={participants.map((p) => p.displayName)} /> : null}
            </div>
          </header>

          {isNetworked && (mainView === "room" || showManage) && !locked && !missing && !halted && status === "disconnected" ? <ConnectionBanner state="disconnected" /> : null}
          {isNetworked && (mainView === "room" || showManage) && !locked && !missing && !halted && status === "reconnecting" ? <ConnectionBanner state="reconnecting" /> : null}

          <div className="luxe-app__view">
            <div
              aria-label={body === "conversation" ? "Conversation history" : undefined}
              className="luxe-app__scroll"
              onScroll={trackScroll}
              ref={scrollRef}
              role={body === "conversation" ? "group" : undefined}
              // Keyboard scrolling when nothing inside takes focus (analysis off).
              tabIndex={body === "conversation" ? 0 : undefined}
            >
              {/* Soft scroll ends (lib/soft-scroll-ends.ts): the inner one moves, the outer one keeps the scroll height. */}
              <div className="luxe-app__scroll-extent" ref={scrollExtentRef}>
                <div className="luxe-app__scroll-body" ref={scrollBodyRef}>
                  {mainView === "room" && (activeRoom.description || (isNetworked && activeRoom.privateRoom && !locked && !halted) || manager) ? (
                    <section aria-label="About this room" className="luxe-app__context luxe-app__enter" key={`context:${activeRoomCode}`}>
                      {activeRoom.description ? <h2>{activeRoom.description}</h2> : null}
                      {isNetworked && activeRoom.privateRoom && !locked && !halted ? (
                        <p className="luxe-app__share-code">
                          Code <strong className="luxe-numeric">{activeRoom.code}</strong>
                        </p>
                      ) : null}
                      {manager ? (
                        <div className="luxe-app__manage">
                          <Button onClick={() => setMainView("manage")} size="small" tone="quiet">
                            Manage room
                          </Button>
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  {/* Keyed, so a room or form that replaces another fades in instead of swapping. */}
                  <div className="luxe-app__enter" key={`${activeRoomCode}:${body}:${loading ? "loading" : "ready"}`}>
                    {showManage ? (
                      <RoomManagePanel
                        onBan={(clientId) => transport.moderate(activeRoomCode, { action: "ban", clientId })}
                        onChangePassword={(password) => transport.moderate(activeRoomCode, { action: "set_password", password })}
                        onClose={() => setMainView("room")}
                        onCreateModeratorKey={(label) => transport.moderate(activeRoomCode, { action: "create_moderator_key", ...(label ? { label } : {}) })}
                        onRemove={(clientId) => transport.moderate(activeRoomCode, { action: "remove", clientId })}
                        onRevokeModeratorKey={(keyId) => transport.moderate(activeRoomCode, { action: "revoke_moderator_key", keyId })}
                        onSetLocked={(lock) => transport.moderate(activeRoomCode, { action: lock ? "lock" : "unlock" })}
                        onUnban={(clientId) => transport.moderate(activeRoomCode, { action: "unban", clientId })}
                        ownerKey={heldKey?.startsWith("o_") ? heldKey : undefined}
                        participants={(participants ?? []).map((p) => ({ ...p, self: p.clientId === transport.clientId }))}
                        result={moderationResult}
                        role={role === "owner" ? "owner" : "moderator"}
                        roomName={activeRoom.label}
                        state={admin}
                      />
                    ) : mainView === "create" ? (
                      <CreateRoomForm error={formError} onCancel={() => selectRoom(activeRoomCode)} onSubmit={(v) => void createRoom(v)} pending={formPending} />
                    ) : mainView === "join" ? (
                      <JoinRoomForm error={formError} mode="code" onCancel={() => selectRoom(activeRoomCode)} onSubmit={(v) => void joinByCode(v)} pending={formPending} />
                    ) : locked ? (
                      <JoinRoomForm
                        error={
                          access === "password_rejected"
                            ? "That password isn't right."
                            : access === "password_changed"
                              ? "The password changed."
                              : access === "rate_limited"
                                ? "Too many wrong passwords. Try again in a few minutes."
                                : null
                        }
                        key={activeRoomCode}
                        mode="password"
                        onSubmit={unlock}
                        pending={unlockPending}
                        roomName={activeRoom.label}
                      />
                    ) : missing ? (
                      <RoomStatusNotice
                        action={
                          <Button onClick={() => selectRoom("01")} tone="quiet" type="button">
                            Go to Velvet Lobby
                          </Button>
                        }
                        kicker="Not found"
                        message={`No room has the code ${activeRoomCode}.`}
                      />
                    ) : halted ? (
                      <RoomStatusNotice
                        action={
                          access === "removed" || access === "key_rejected" ? (
                            <Button onClick={() => transport.retryAccess(activeRoomCode)} tone="quiet" type="button">
                              {access === "removed" ? "Join again" : "Join without a key"}
                            </Button>
                          ) : (
                            <>
                              <Button onClick={() => selectRoom("01")} tone="quiet" type="button">
                                Go to Velvet Lobby
                              </Button>
                              {access === "locked" ? (
                                <Button onClick={() => openForm("join")} tone="quiet" type="button">
                                  Join with a key
                                </Button>
                              ) : null}
                            </>
                          )
                        }
                        kicker={access === "banned" ? "Banned" : access === "locked" ? "Room locked" : access === "removed" ? "Removed" : "Key not accepted"}
                        message={
                          access === "banned"
                            ? "A moderator banned you from this room."
                            : access === "locked"
                              ? "Nobody new can join right now."
                              : access === "removed"
                                ? "A moderator removed you from this room."
                                : "That key isn't valid."
                        }
                      />
                    ) : activeRoom.locked ? (
                      <EmptyRoom restricted roomLabel={activeRoom.label} />
                    ) : (
                      <>
                        {loading ? (
                          <div className="luxe-app__loading">
                            <Skeleton label="Loading messages…" lines={3} />
                          </div>
                        ) : messageCount === 0 ? (
                          <EmptyRoom roomLabel={activeRoom.label} />
                        ) : (
                          <div aria-live="polite" className="luxe-app__thread">
                            {activeMessages.map((message, index) => (
                              <MessageRecord
                                author={message.authorLabel}
                                currentUser={message.currentUser}
                                emotion={message.view.emotion}
                                // A face only for an actual reading: none while analysis is off.
                                face={facesOn && analysisEnabled ? faceFor(message.view) : undefined}
                                handle={message.authorHandle}
                                inspected={message.id === selectedMessage?.id}
                                key={message.id}
                                label={message.view.label}
                                onInspect={analysisEnabled ? () => inspectMessage(message.id) : undefined}
                                // Display sequence is the message's position in this room (1-based), kept
                                // separate from its opaque `id`.
                                sequence={String(index + 1).padStart(2, "0")}
                                onDelete={manager && message.sequence !== undefined ? () => transport.moderate(activeRoomCode, { action: "delete_message", sequence: message.sequence! }) : undefined}
                                text={message.text}
                                time={formatTime(message.sentAt)}
                              />
                            ))}
                            {/* This browser's sends the room hasn't shown yet, oldest first. Each is replaced
                                by the real message, with its room position, once it arrives. */}
                            {pendingMessages.map((message) => (
                              <MessageRecord
                                author={displayName}
                                currentUser
                                delivery={status === "connected" ? "sending" : "waiting"}
                                emotion="neutral"
                                handle={transport.clientId?.slice(0, 8) ?? LOCAL_IDENTITY.handle}
                                key={message.id}
                                sequence="—"
                                text={message.text}
                                time={formatTime(message.queuedAt)}
                              />
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {body === "conversation" ? (
              <div className="luxe-app__composer">
                {isNetworked ? <TypingIndicator names={typingNames} /> : null}
                <TypelexGlance
                  analysisEnabled={analysisEnabled}
                  emotion={glanceView.emotion}
                  expanded={showInspector}
                  intensity={glanceView.intensity}
                  label={glanceView.label}
                  onToggleAnalysis={toggleAnalysis}
                  onToggleExpanded={() => setInspectorExpanded((open) => !open)}
                  targetLabel={inspectorTargetLabel}
                />
                <ChatComposer
                  analysisState={!analysisEnabled ? "off" : composing ? "paused" : "live"}
                  emotionLabel={draftView.label}
                  inputRef={composerRef}
                  onChange={(event) => updateDraft(event.target.value)}
                  onCompositionEnd={() => setComposing(false)}
                  onCompositionStart={startComposition}
                  onSubmit={sendMessage}
                  value={draft}
                />
              </div>
            ) : null}
          </div>
        </section>

        {/*
          This aside renders only when expanded — the Glance row's "Show analysis" button is the
          sole entry point, so there is no second, redundant, persistently-visible rail.
        */}
        {inspectorResult ? (
          <aside aria-label="Typelex analysis" className="luxe-app__inspector" ref={inspectorRef}>
            <TypelexInspector
              fullTraceOpen={fullTraceOpen}
              onResetToDraft={selectedMessage ? resetToDraft : undefined}
              onSelectEvidence={setSelectedEvidenceIndex}
              onToggleFullTrace={setFullTraceOpen}
              onToggleScores={setScoresOpen}
              result={inspectorResult}
              scoresOpen={scoresOpen}
              selectedEvidenceIndex={selectedEvidenceIndex}
              sourceText={inspectorSourceText}
              targetLabel={inspectorTargetLabel}
            />
            {selectedMessage ? (
              <TypelexOverride
                onChange={changeOverride}
                options={OVERRIDE_OPTIONS}
                originalLabel={describeDecision(inspectorResult.decision)}
                targetLabel={inspectorTargetLabel}
                value={selectedMessage.override ?? null}
              />
            ) : null}
            <Button onClick={() => setInspectorExpanded(false)} size="small" tone="quiet" type="button">
              Collapse analysis
            </Button>
          </aside>
        ) : null}
      </div>
    </main>
  );
}
