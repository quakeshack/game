import type { ClientEngineAPI } from '../../../../engine/client/ClientEngineAPI.ts';
import type { ClientEdict, ClientEventValue, CvarOptions, PostProcessPulseDescriptor, PostProcessPulseOptions, PostProcessStack, PostProcessStackOptions, VoiceMicrophone } from '../../../../shared/GameInterfaces.ts';

import { voiceStatus } from '../../../../shared/Defs.ts';
import Vector from '../../../../shared/Vector.ts';

// Real widget/layout classes -- safe to use directly in this mock even though production game
// code can't import them: construction and activate()/deactivate() never touch the engine
// registry (only actually drawing/playing a sound would), so `Id1Menu.Init()` can register real
// pages against this mock without needing a full GL/audio stack.
import { Action, ColorPicker, Image, KeyBindItem, Label, MenuItem, NumberInput, SaveSlotItem, Slider, Spacer, Textbox, Toggle } from '../../../../engine/client/menu/MenuItem.ts';
import { DialogPage, GridLayout, ImageBasedLayout, ListLayout, ListPage, MenuPage, VerticalLayout } from '../../../../engine/client/menu/MenuPage.ts';
import { MenuViewport } from '../../../../engine/client/menu/MenuViewport.ts';

type CommandHandler = (...args: string[]) => void | Promise<void>;
type CvarInput = string | number | boolean;

interface MockSaveSlotInfo {
  readonly index: number;
  readonly label: string;
  readonly mapname: string | null;
  readonly hasData: boolean;
}

interface MockDiscoveredSession {
  readonly sessionId: string;
  readonly hostname: string;
  readonly map: string;
  readonly currentPlayers: number;
  readonly maxPlayers: number;
  readonly colo: string | null;
  readonly country: string | null;
  readonly settings: Readonly<Record<string, string | number | boolean>>;
  readonly ping: number | null;
  readonly pingUnreachable: boolean;
}

/** The voice chat as a test sets it: `speakers` are the slots that can be heard. */
interface MockVoice {
  status: voiceStatus;
  unavailableReason: string | null;
  inputLevel: number;
  speakers: number[];
  microphones: VoiceMicrophone[];
  /** What the player answers when the browser asks for the microphone. */
  isAllowed: boolean;
  IterateSpeakers(): Generator<number, void, void>;
  OpenMicrophone(): Promise<boolean>;
  GetMicrophones(): Promise<VoiceMicrophone[]>;
}

type MockSessionDiscoveryStatus = 'connecting' | 'live' | 'reconnecting' | 'unavailable';

interface MockMenuAPI {
  RegisterPage(name: string, page: MenuPage): void;
  UnregisterPage(name: string): void;
  SetRootPage(name: string): void;
  Open(name: string): void;
  Push(name: string): void;
  Pop(): void;
  PopTo(depth: number): void;
  PopToRoot(): void;
  Replace(name: string): void;
  Close(): void;
  Clear(): void;
  ForceClose(): void;
  ToggleConsole(): void;
  ForceQuit(): void;
  StartSingleplayerGame(): void;
  StartMultiplayerGame(mapname: string): void;
  IsOpen(name?: string): boolean;
  Depth(): number;
  IsEmpty(): boolean;
  GetPreviousPage(): MenuPage | null;
  AddItem(pageName: string, item: MenuItem, index?: number): void;
  RemoveItem(pageName: string, item: MenuItem): void;
  LoadTranslatablePic(lumpName: string): Promise<MockTexture>;
  readonly mouseX: number;
  readonly mouseY: number;
  ToScreenPosition(x: number, y: number): { x: number; y: number };
  readonly viewportScale: number;
  Print(cx: number, cy: number, str: string): void;
  PrintWhite(cx: number, cy: number, str: string): void;
  DrawCharacter(cx: number, cy: number, num: number): void;
  DrawPic(x: number, y: number, pic: MockTexture): void;
  DrawPicTranslate(x: number, y: number, pic: MockTexture, top: number, bottom: number): void;
  DrawTextBox(x: number, y: number, width: number, lines: number): void;
  DrawSlider(x: number, y: number, range: number): void;
  DrawBitmapString(cx: number, cy: number, str: string, font: MockBitmapFont, variant?: number): void;
  Action: typeof Action;
  Label: typeof Label;
  Slider: typeof Slider;
  Toggle: typeof Toggle;
  Textbox: typeof Textbox;
  Spacer: typeof Spacer;
  Image: typeof Image;
  ColorPicker: typeof ColorPicker;
  NumberInput: typeof NumberInput;
  SaveSlotItem: typeof SaveSlotItem;
  KeyBindItem: typeof KeyBindItem;
  MenuPage: typeof MenuPage;
  DialogPage: typeof DialogPage;
  ListPage: typeof ListPage;
  VerticalLayout: typeof VerticalLayout;
  ImageBasedLayout: typeof ImageBasedLayout;
  ListLayout: typeof ListLayout;
  GridLayout: typeof GridLayout;
  MenuViewport: typeof MenuViewport;
}

interface MockClientScore {
  isActive: boolean;
  frags: number;
  name: string;
  ping: number;
  colors: number;
}

interface MockCvar {
  name: string;
  string: string;
  value: number;
  /** Lower end of the declared range (`RegisterCvar`'s options), `null` when there is none. */
  min: number | null;
  /** Upper end of the declared range, `null` when there is none. */
  max: number | null;
  /** The value waiting for the next map; the mock never latches, a test sets it. */
  pending: string | null;
  set(value: CvarInput): MockCvar;
  free(): void;
}

export interface MockTexture {
  name: string;
  width: number;
  height: number;
  freed: boolean;
  lockedTextureMode: string | null;
  free(): void;
  lockTextureMode(mode: string): MockTexture;
  wrapClamped(): MockTexture;
}

export interface MockBitmapFontConfig {
  charset: string;
  glyphWidth: number;
  glyphHeight: number;
  cellWidth: number;
  cellHeight: number;
  variants?: number;
}

export interface MockBitmapFont {
  charset: string;
  glyphWidth: number;
  glyphHeight: number;
  cellWidth: number;
  cellHeight: number;
  variants: number;
  measure(str: string): number;
}

export interface MockSound {
  name: string;
  playCount: number;
  play(): void;
}

/** One call of a `ClientEngineAPI.Effects` primitive, by its name, with what it was given. */
export interface MockEffectCall {
  readonly name: string;
  readonly args: readonly ClientEventValue[];
}

export interface MockEventBus {
  subscribe(eventName: string, handler: (...args: readonly ClientEventValue[]) => void): () => void;
  publish(eventName: string, ...args: readonly ClientEventValue[]): void;
  unsubscribeAll(): void;
}

interface MockViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface MockTimeState {
  local: number;
  game: number;
  frame: number;
}

interface MockViewState {
  angles: Vector;
  origin: Vector;
  contents: number;
  entityNum: number;
  size: number;
  rect: MockViewRect;
  CalculateDefault(input: unknown, result: unknown): void;
}

interface MockSessionState {
  connected: boolean;
  paused: boolean;
  hosting: boolean;
  maxClients: number;
  levelName: string;
  /** An `intermissionMode`, written by `SetIntermission` like the engine's. */
  intermission: number;
  SetIntermission(mode: number): void;
  GetScore(slot: number): MockClientScore;
}

interface MockScreenState {
  width: number;
  height: number;
}

/**
 * Stand-in for the client-only entity `ClientEngineAPI.SpawnClientEntity()` returns: exposes the
 * handful of fields and methods game code touches while setting a client-only entity up.
 */
export interface MockSpawnedClientEntity {
  readonly classname: string;
  readonly options: { readonly persistent?: boolean };
  model: { name: string } | null;
  readonly angles: Vector;
  readonly velocity: Vector;
  origin: Vector | null;
  spawned: boolean;
  setOrigin(origin: Vector): void;
  spawn(): void;
}

interface MockClientEngineOverrides extends Partial<Omit<MockClientEngine, 'Screen' | 'View' | 'Time' | 'Session' | 'Multiplayer' | 'PostProcess' | 'Effects'>> {
  Multiplayer?: Partial<MockClientEngine['Multiplayer']>;
  PostProcess?: Partial<MockClientEngine['PostProcess']>;
  Screen?: Partial<MockScreenState>;
  View?: Partial<Omit<MockViewState, 'rect'>> & { rect?: Partial<MockViewRect> };
  Time?: Partial<MockTimeState>;
  Session?: Partial<MockSessionState>;
}

interface MockClientEngineOptions {
  cvars?: Record<string, CvarInput>;
  visibleEntities?: readonly ClientEdict[];
}

export interface MockClientEngine {
  eventBus: MockEventBus;
  moduleEventBus: MockEventBus;
  sounds: MockSound[];
  commands: Map<string, CommandHandler>;
  consolePrints: Array<{ message: string; color: Vector }>;
  drawPics: Array<{ x: number; y: number; pic: MockTexture; scale: number }>;
  drawRects: Array<{ x: number; y: number; width: number; height: number; color: Vector; alpha: number }>;
  drawStrings: Array<{ x: number; y: number; text: string; scale: number; color: Vector }>;
  postProcessStacks: Array<{ stack: PostProcessStack; options: PostProcessStackOptions | undefined }>;
  postProcessPulses: Array<{ descriptor: PostProcessPulseDescriptor; options: PostProcessPulseOptions | undefined }>;
  rocketTrails: Array<{ start: Vector; end: Vector; type: number }>;
  effectCalls: MockEffectCall[];
  soundsAt: Array<{ sound: MockSound; origin: Vector; volume: number; attenuation: number }>;
  spawnedClientEntities: MockSpawnedClientEntity[];
  cvarSets: Array<[string, CvarInput]>;
  appendedConsoleText: string[];
  DrawPic(x: number, y: number, pic: MockTexture, scale?: number): void;
  DrawRect(x: number, y: number, width: number, height: number, color: Vector, alpha?: number): void;
  DrawString(x: number, y: number, text: string, scale?: number, color?: Vector): void;
  LoadPicFromWad(name: string): MockTexture;
  LoadPicFromLump(name: string): MockTexture;
  LoadPicFromFile(name: string): Promise<MockTexture>;
  LoadBitmapFont(filename: string, config: MockBitmapFontConfig): Promise<MockBitmapFont>;
  LoadSound(name: string): MockSound;
  PlaySound(sound: MockSound): void;
  PlaySoundAt(sound: MockSound, origin: Vector, volume?: number, attenuation?: number): void;
  RegisterCommand(name: string, handler: CommandHandler): void;
  UnregisterCommand(name: string): void;
  RegisterCvar(name: string, value: string, flags?: number, description?: string | null, options?: CvarOptions): MockCvar;
  GetCvar(name: string): MockCvar;
  SetCvar(name: string, value: string): MockCvar;
  ConsoleDebug(message: string): void;
  ConsoleError(message: string): void;
  ConsolePrint(message: string, color?: Vector): void;
  ConsoleWarning(message: string): void;
  IndexToRGB(index: number): [number, number, number];
  PlaceDecal(origin: Vector, normal: Vector, texture: MockTexture): void;
  GetModel(name: string): { name: string };
  SpawnClientEntity(classname: string, options?: { readonly persistent?: boolean }): MockSpawnedClientEntity;
  AllocateDynamicLight(entityId: number): Record<string, ClientEventValue>;
  WorldToScreen(origin: Vector): Vector | null;
  GetViewmodelEntity(): ClientEdict | null;
  GetMuzzleFlashOrigin(entity: ClientEdict, outOrigin: Vector): boolean;
  IterateVisibleEntities(filter?: ((entity: ClientEdict) => boolean) | null): Generator<ClientEdict, void, void>;
  RocketTrail(start: Vector, end: Vector, type: number): void;
  AppendConsoleText(text: string): void;
  Screen: MockScreenState;
  View: MockViewState;
  Time: MockTimeState;
  Session: MockSessionState;
  Voice: MockVoice;
  Effects: {
    ParticleBurst(origin: Vector, color: number, count: number): void;
    Explosion(origin: Vector): void;
    ColorExplosion(origin: Vector, colorStart: number, colorLength: number): void;
    BlobExplosion(origin: Vector): void;
    LavaSplash(origin: Vector): void;
    TeleportSplash(origin: Vector): void;
    Beam(entityNum: number, model: { name: string }, start: Vector, end: Vector): void;
  };
  PostProcess: {
    SetStack(stack: PostProcessStack, options?: PostProcessStackOptions): void;
    ClearStack(channel?: string): void;
    HasStack(channel?: string): boolean;
    Pulse(descriptor: PostProcessPulseDescriptor, options?: PostProcessPulseOptions): void;
  };
  Menu: MockMenuAPI;
  SaveSlots: {
    List(maxSlots: number): MockSaveSlotInfo[];
    Delete(index: number): void;
  };
  Multiplayer: {
    ListSessions(): Promise<MockDiscoveredSession[]>;
    SubscribeSessions(
      onSessions: (sessions: MockDiscoveredSession[]) => void,
      onStatus?: (status: MockSessionDiscoveryStatus) => void,
    ): () => void;
    RequestSessionsRefresh(): void;
  };
}

/**
 * A stand-in for the engine as the engine API the game code takes.
 * @param engine The mock engine of {@link createMockClientEngine}, or a smaller stand-in with just the members the code under test calls.
 * @returns The same object, typed as the real API.
 */
export function asClientEngineAPI(engine: object): ClientEngineAPI {
  // The stand-ins implement the members game code calls, with stand-ins for the engine's GL and audio classes.
  return engine as unknown as ClientEngineAPI;
}

/**
 * Create an event bus with subscribe and publish support.
 * @returns Mock event bus.
 */
export function createEventBus(): MockEventBus {
  const listeners = new Map<string, Array<(...args: readonly ClientEventValue[]) => void>>();

  return {
    subscribe(eventName: string, handler: (...args: readonly ClientEventValue[]) => void): () => void {
      const handlers = listeners.get(eventName) ?? [];
      handlers.push(handler);
      listeners.set(eventName, handlers);

      return (): void => {
        const currentHandlers = listeners.get(eventName) ?? [];
        listeners.set(eventName, currentHandlers.filter((currentHandler) => currentHandler !== handler));
      };
    },

    publish(eventName: string, ...args: readonly ClientEventValue[]): void {
      for (const handler of listeners.get(eventName) ?? []) {
        handler(...args);
      }
    },

    unsubscribeAll(): void {
      listeners.clear();
    },
  };
}

/**
 * Create a mock texture with the surface expected by the client HUD and API tests.
 * @returns Mock texture.
 */
export function createMockTexture(name: string, width = 24, height = 24): MockTexture {
  return {
    name,
    width,
    height,
    freed: false,
    lockedTextureMode: null,
    free(): void {
      this.freed = true;
    },
    lockTextureMode(mode: string): MockTexture {
      this.lockedTextureMode = mode;
      return this;
    },
    wrapClamped(): MockTexture {
      return this;
    },
  };
}

/**
 * Create a mock bitmap font atlas, mirroring the shape of a real `BitmapFont` closely enough for
 * tests that only need to verify a font gets attached/passed around, not actually drawn.
 * @returns Mock bitmap font.
 */
export function createMockBitmapFont(config: MockBitmapFontConfig): MockBitmapFont {
  return {
    charset: config.charset,
    glyphWidth: config.glyphWidth,
    glyphHeight: config.glyphHeight,
    cellWidth: config.cellWidth,
    cellHeight: config.cellHeight,
    variants: config.variants ?? 1,
    measure(str: string): number {
      return str.length * config.cellWidth;
    },
  };
}

/**
 * Create a mock sound object.
 * @returns Mock sound.
 */
export function createMockSound(name: string): MockSound {
  return {
    name,
    playCount: 0,
    play(): void {
      this.playCount += 1;
    },
  };
}

/**
 * Wrap `engine.Menu.RegisterPage` to capture every registered page by name, so tests can
 * inspect a page's actual items/handlers instead of only observing it through Push/IsOpen.
 * @param engine Mock client engine.
 * @returns Registered pages by name.
 */
export function captureRegisteredPages(engine: MockClientEngine): Map<string, MenuPage> {
  const registered = new Map<string, MenuPage>();
  const originalRegisterPage = engine.Menu.RegisterPage.bind(engine.Menu);

  engine.Menu.RegisterPage = (name: string, page: MenuPage): void => {
    registered.set(name, page);
    originalRegisterPage(name, page);
  };

  return registered;
}

/** The members of a discovered session a test must say; the rest are filled in as a session without a measured ping and a known location. */
type MockSessionRequired = Pick<MockDiscoveredSession, 'sessionId' | 'hostname' | 'map' | 'currentPlayers' | 'maxPlayers'>;

/**
 * A discovered game session, as the lobby lists it.
 * @param session What the test says about the session.
 * @returns The session, without a ping and without a location unless the test gave them.
 */
export function createMockSession(session: MockSessionRequired & Partial<MockDiscoveredSession>): MockDiscoveredSession {
  return { colo: null, country: null, settings: {}, ping: null, pingUnreachable: false, ...session };
}

export interface MockSessionDiscoveryChannel {
  /** Pass as `Multiplayer.SubscribeSessions` in a `createMockClientEngine`/rig override. */
  SubscribeSessions: (
    onSessions: (sessions: MockDiscoveredSession[]) => void,
    onStatus?: (status: MockSessionDiscoveryStatus) => void,
  ) => () => void;
  /** Pushes a fresh session list to every currently-subscribed listener (simulates a live diff). */
  push(sessions: MockDiscoveredSession[]): void;
  /** Pushes a status update to every currently-subscribed listener. */
  setStatus(status: MockSessionDiscoveryStatus): void;
  /** How many times `SubscribeSessions` has been called in total (e.g. how many times a page was entered). */
  readonly subscribeCount: number;
  /** How many subscribers are currently active (not yet unsubscribed). */
  readonly activeSubscriberCount: number;
}

/**
 * Create a controllable stand-in for `SessionDiscovery`'s real-time `/browser` channel --
 * `SubscribeSessions` delivers `initialSessions` (and a `'live'` status) synchronously to whoever
 * subscribes, and the returned controller lets a test simulate later diffs (`push`) or connection
 * status changes (`setStatus`) without needing a real WebSocket.
 * @returns Controller plus the `SubscribeSessions` mock to pass as a `Multiplayer` override.
 */
export function createMockSessionsChannel(initialSessions: MockDiscoveredSession[] = []): MockSessionDiscoveryChannel {
  interface Listener {
    readonly onSessions: (sessions: MockDiscoveredSession[]) => void;
    readonly onStatus?: (status: MockSessionDiscoveryStatus) => void;
  }

  const listeners = new Set<Listener>();
  let subscribeCount = 0;

  return {
    SubscribeSessions(
      onSessions: (sessions: MockDiscoveredSession[]) => void,
      onStatus?: (status: MockSessionDiscoveryStatus) => void,
    ): () => void {
      subscribeCount += 1;
      const listener: Listener = { onSessions, onStatus };
      listeners.add(listener);
      onStatus?.('live');
      onSessions(initialSessions);

      return () => { listeners.delete(listener); };
    },
    push(sessions: MockDiscoveredSession[]): void {
      for (const listener of listeners) {
        listener.onSessions(sessions);
      }
    },
    setStatus(status: MockSessionDiscoveryStatus): void {
      for (const listener of listeners) {
        listener.onStatus?.(status);
      }
    },
    get subscribeCount(): number {
      return subscribeCount;
    },
    get activeSubscriberCount(): number {
      return listeners.size;
    },
  };
}

/**
 * Create a self-contained `ClientEngineAPI.Menu` mock: real widget/layout classes (see the
 * import comment above for why that's safe) plus a from-scratch page-registry/navigation-stack
 * implementation mirroring `MenuStack`'s push/pop/clear semantics, without depending on the
 * real `MenuStack` -- which touches `M.entersound`/`IN.ReleasePointerLock()` on every
 * push/pop, and this fixture deliberately never touches the engine registry at all.
 * @returns Mock Menu API.
 */
export function createMockMenuAPI(): MockMenuAPI {
  const pages = new Map<string, MenuPage>();
  const stack: MenuPage[] = [];

  const current = (): MenuPage | null => (stack.length > 0 ? stack[stack.length - 1] : null);

  const push = (pageOrName: MenuPage | string): void => {
    current()?.deactivate();
    const page = typeof pageOrName === 'string' ? pages.get(pageOrName) ?? null : pageOrName;
    if (!page) {
      return;
    }
    stack.push(page);
    page.activate();
  };

  const pop = (): MenuPage | null => {
    if (stack.length === 0) {
      return null;
    }
    const page = stack.pop()!;
    page.deactivate();
    current()?.activate();
    return page;
  };

  const clear = (): void => {
    while (stack.length > 0) {
      pop();
    }
  };

  const popTo = (depth: number): void => {
    while (stack.length > depth && stack.length > 0) {
      pop();
    }
  };

  return {
    RegisterPage(name: string, page: MenuPage): void {
      pages.set(name, page);
    },
    UnregisterPage(name: string): void {
      pages.delete(name);
    },
    SetRootPage(): void {
      // Not consumed elsewhere in this mock -- nothing needs to know which page is root,
      // since `ToggleMenu_f`/`Menu_Main_f`-style root navigation is engine-internal and never
      // exercised through `ClientEngineAPI.Menu` directly.
    },
    Open(name: string): void { push(name); },
    Push(name: string): void { push(name); },
    Pop(): void { pop(); },
    PopTo(depth: number): void { popTo(depth); },
    PopToRoot(): void { popTo(1); },
    Replace(name: string): void {
      if (stack.length > 0) {
        pop();
      }
      push(name);
    },
    Close(): void { clear(); },
    Clear(): void { clear(); },
    ForceClose(): void { clear(); },
    ToggleConsole(): void {},
    ForceQuit(): void {},
    StartSingleplayerGame(): void {},
    StartMultiplayerGame(_mapname: string): void {},
    IsOpen(name?: string): boolean {
      if (name === undefined) {
        return current() !== null;
      }
      return current() === (pages.get(name) ?? null);
    },
    Depth(): number { return stack.length; },
    IsEmpty(): boolean { return stack.length === 0; },
    GetPreviousPage(): MenuPage | null {
      return stack.length > 1 ? stack[stack.length - 2] : null;
    },
    AddItem(pageName: string, item: MenuItem, index?: number): void {
      const page = pages.get(pageName);
      if (!page) {
        return;
      }
      if (index === undefined) {
        page.items.push(item);
      } else {
        page.items.splice(index, 0, item);
      }
    },
    RemoveItem(pageName: string, item: MenuItem): void {
      const page = pages.get(pageName);
      if (!page) {
        return;
      }
      const index = page.items.indexOf(item);
      if (index !== -1) {
        page.items.splice(index, 1);
      }
    },
    LoadTranslatablePic(lumpName: string): Promise<MockTexture> {
      return Promise.resolve(createMockTexture(lumpName));
    },
    mouseX: 0,
    mouseY: 0,
    // Resolved against the mock engine's default screen size (320x200, see baseEngine.Screen below) --
    // reflects whichever page is current, the same way the real M does, so a page that sets its
    // own (e.g. wider) viewport gets a matching scale/position here too.
    ToScreenPosition(x: number, y: number): { x: number; y: number } {
      const viewport = current()?.viewport ?? MenuViewport.classic;
      return viewport.toScreen(viewport.resolve(320, 200), x, y);
    },
    get viewportScale(): number {
      const viewport = current()?.viewport ?? MenuViewport.classic;
      return viewport.resolve(320, 200).scale;
    },
    Print(): void {},
    PrintWhite(): void {},
    DrawCharacter(): void {},
    DrawPic(): void {},
    DrawPicTranslate(): void {},
    DrawTextBox(): void {},
    DrawSlider(): void {},
    DrawBitmapString(): void {},
    Action,
    Label,
    Slider,
    Toggle,
    Textbox,
    Spacer,
    Image,
    ColorPicker,
    NumberInput,
    SaveSlotItem,
    KeyBindItem,
    MenuPage,
    DialogPage,
    ListPage,
    VerticalLayout,
    ImageBasedLayout,
    ListLayout,
    GridLayout,
    MenuViewport,
  };
}

/**
 * Create a minimal client engine API mock for client HUD and ClientGameAPI tests.
 * @returns Mock client engine plus test trackers.
 */
export function createMockClientEngine(
  overrides: MockClientEngineOverrides = {},
  options: MockClientEngineOptions = {},
): MockClientEngine {
  const eventBus = createEventBus();
  const moduleEventBus = createEventBus();
  const sounds: MockSound[] = [];
  const commands = new Map<string, CommandHandler>();
  const consolePrints: Array<{ message: string; color: Vector }> = [];
  const drawPics: Array<{ x: number; y: number; pic: MockTexture; scale: number }> = [];
  const drawRects: Array<{ x: number; y: number; width: number; height: number; color: Vector; alpha: number }> = [];
  const drawStrings: Array<{ x: number; y: number; text: string; scale: number; color: Vector }> = [];
  const postProcessStacks: Array<{ stack: PostProcessStack; options: PostProcessStackOptions | undefined }> = [];
  const postProcessPulses: Array<{ descriptor: PostProcessPulseDescriptor; options: PostProcessPulseOptions | undefined }> = [];
  const rocketTrails: Array<{ start: Vector; end: Vector; type: number }> = [];
  const effectCalls: MockEffectCall[] = [];
  const soundsAt: MockClientEngine['soundsAt'] = [];
  const spawnedClientEntities: MockSpawnedClientEntity[] = [];
  const cvarSets: Array<[string, CvarInput]> = [];
  const appendedConsoleText: string[] = [];
  const cvarValues = new Map<string, CvarInput>(Object.entries(options.cvars ?? {}));
  const cvars = new Map<string, MockCvar>();

  /**
   * Normalize a mock cvar value into its string form.
   * @returns String form of the mock cvar value.
   */
  function normalizeCvarString(value: CvarInput): string {
    return typeof value === 'string' ? value : String(value);
  }

  /**
   * Normalize a mock cvar value into its numeric form.
   * @returns Numeric form of the mock cvar value.
   */
  function normalizeCvarNumber(value: CvarInput): number {
    const numericValue = Number(value);
    return Number.isNaN(numericValue) ? 0 : numericValue;
  }

  /**
   * Return an existing mock cvar or create one with the supplied default.
   * @returns Existing or newly created mock cvar.
   */
  function getOrCreateCvar(name: string, defaultValue: CvarInput): MockCvar {
    const existingCvar = cvars.get(name);

    if (existingCvar !== undefined) {
      return existingCvar;
    }

    const initialValue = cvarValues.get(name) ?? defaultValue;
    const cvar: MockCvar = {
      name,
      string: normalizeCvarString(initialValue),
      value: normalizeCvarNumber(initialValue),
      min: null,
      max: null,
      pending: null,
      set(value: CvarInput): MockCvar {
        this.string = normalizeCvarString(value);
        this.value = normalizeCvarNumber(value);
        cvarValues.set(name, value);
        cvarSets.push([name, value]);
        return this;
      },
      free(): void {
      },
    };

    cvars.set(name, cvar);

    return cvar;
  }

  const baseEngine: MockClientEngine = {
    eventBus,
    moduleEventBus,
    sounds,
    commands,
    consolePrints,
    drawPics,
    drawRects,
    drawStrings,
    postProcessStacks,
    postProcessPulses,
    rocketTrails,
    effectCalls,
    soundsAt,
    spawnedClientEntities,
    cvarSets,
    appendedConsoleText,
    DrawPic(x: number, y: number, pic: MockTexture, scale = 1.0): void {
      drawPics.push({ x, y, pic, scale });
    },
    DrawRect(x: number, y: number, width: number, height: number, color: Vector, alpha = 1.0): void {
      drawRects.push({ x, y, width, height, color, alpha });
    },
    DrawString(x: number, y: number, text: string, scale = 1.0, color = new Vector(1.0, 1.0, 1.0)): void {
      drawStrings.push({ x, y, text, scale, color });
    },
    LoadPicFromWad(name: string): MockTexture {
      return createMockTexture(name);
    },
    LoadPicFromLump(name: string): MockTexture {
      return createMockTexture(name, 64, 16);
    },
    LoadPicFromFile(name: string): Promise<MockTexture> {
      return Promise.resolve(createMockTexture(name, 320, 200));
    },
    LoadBitmapFont(_filename: string, config: MockBitmapFontConfig): Promise<MockBitmapFont> {
      return Promise.resolve(createMockBitmapFont(config));
    },
    LoadSound(name: string): MockSound {
      const sound = createMockSound(name);
      sounds.push(sound);
      return sound;
    },
    PlaySound(sound: MockSound): void {
      sound.play();
    },
    PlaySoundAt(sound: MockSound, origin: Vector, volume = 1.0, attenuation = 1.0): void {
      soundsAt.push({ sound, origin: origin.copy(), volume, attenuation });
    },
    RegisterCommand(name: string, handler: CommandHandler): void {
      commands.set(name, handler);
    },
    UnregisterCommand(name: string): void {
      commands.delete(name);
    },
    RegisterCvar(name: string, value: string, _flags = 0, _description: string | null = null, options: CvarOptions = {}): MockCvar {
      const cvar = getOrCreateCvar(name, value);

      cvar.min = options.min ?? null;
      cvar.max = options.max ?? null;

      return cvar;
    },
    GetCvar(name: string): MockCvar {
      return getOrCreateCvar(name, '0');
    },
    SetCvar(name: string, value: string): MockCvar {
      return getOrCreateCvar(name, '0').set(value);
    },
    ConsoleDebug(_message: string): void {
    },
    ConsoleError(_message: string): void {
    },
    ConsolePrint(message: string, color = new Vector(1.0, 1.0, 1.0)): void {
      consolePrints.push({ message, color });
    },
    ConsoleWarning(_message: string): void {
    },
    IndexToRGB(_index: number): [number, number, number] {
      return [1.0, 1.0, 1.0];
    },
    PlaceDecal(_origin: Vector, _normal: Vector, _texture: MockTexture): void {
    },
    GetModel(name: string): { name: string } {
      return { name };
    },
    SpawnClientEntity(classname: string, options: { readonly persistent?: boolean } = {}): MockSpawnedClientEntity {
      const entity: MockSpawnedClientEntity = {
        classname,
        options,
        model: null,
        angles: new Vector(Infinity, Infinity, Infinity),
        velocity: new Vector(),
        origin: null,
        spawned: false,
        setOrigin(origin: Vector): void {
          entity.origin = origin.copy();
        },
        spawn(): void {
          entity.spawned = true;
        },
      };

      spawnedClientEntities.push(entity);

      return entity;
    },
    AllocateDynamicLight(entityId: number): Record<string, ClientEventValue> {
      return { entityId };
    },
    WorldToScreen(origin: Vector): Vector {
      return new Vector(origin[0], origin[1], 0.0);
    },
    GetViewmodelEntity(): ClientEdict | null {
      return null;
    },
    GetMuzzleFlashOrigin(): boolean {
      return false;
    },
    *IterateVisibleEntities(filter: ((entity: ClientEdict) => boolean) | null = null): Generator<ClientEdict, void, void> {
      const visibleEntities = options.visibleEntities ?? [];

      for (const entity of visibleEntities) {
        if (filter === null || filter(entity)) {
          yield entity;
        }
      }
    },
    RocketTrail(start: Vector, end: Vector, type: number): void {
      rocketTrails.push({ start, end, type });
    },
    AppendConsoleText(text: string): void {
      appendedConsoleText.push(text);
    },
    Effects: {
      ParticleBurst(origin: Vector, color: number, count: number): void {
        effectCalls.push({ name: 'ParticleBurst', args: [origin.copy(), color, count] });
      },
      Explosion(origin: Vector): void {
        effectCalls.push({ name: 'Explosion', args: [origin.copy()] });
      },
      ColorExplosion(origin: Vector, colorStart: number, colorLength: number): void {
        effectCalls.push({ name: 'ColorExplosion', args: [origin.copy(), colorStart, colorLength] });
      },
      BlobExplosion(origin: Vector): void {
        effectCalls.push({ name: 'BlobExplosion', args: [origin.copy()] });
      },
      LavaSplash(origin: Vector): void {
        effectCalls.push({ name: 'LavaSplash', args: [origin.copy()] });
      },
      TeleportSplash(origin: Vector): void {
        effectCalls.push({ name: 'TeleportSplash', args: [origin.copy()] });
      },
      Beam(entityNum: number, model: { name: string }, start: Vector, end: Vector): void {
        effectCalls.push({ name: 'Beam', args: [entityNum, model.name, start.copy(), end.copy()] });
      },
    },
    PostProcess: {
      SetStack(stack: PostProcessStack, options?: PostProcessStackOptions): void {
        postProcessStacks.push({ stack, options });
      },
      ClearStack(): void {},
      HasStack(): boolean { return false; },
      Pulse(descriptor: PostProcessPulseDescriptor, options?: PostProcessPulseOptions): void {
        postProcessPulses.push({ descriptor, options });
      },
    },
    Screen: {
      width: 320,
      height: 200,
    },
    View: {
      angles: new Vector(),
      origin: new Vector(),
      contents: -1,
      entityNum: 1,
      size: 100,
      rect: {
        x: 0,
        y: 0,
        width: 320,
        height: 200,
      },
      CalculateDefault(_input: unknown, result: unknown): void {
        (result as { defaulted?: boolean }).defaulted = true;
      },
    },
    Time: {
      local: 0,
      game: 0,
      frame: 0.1,
    },
    Session: {
      connected: false,
      paused: false,
      hosting: false,
      maxClients: 1,
      levelName: 'e1m1',
      intermission: 0,
      SetIntermission(this: MockSessionState, mode: number): void {
        this.intermission = mode;
      },
      GetScore(): MockClientScore {
        return {
          isActive: false,
          frags: 0,
          name: '',
          ping: 0,
          colors: 0,
        };
      },
    },
    Voice: {
      status: voiceStatus.closed,
      unavailableReason: null,
      inputLevel: 0,
      speakers: [],
      microphones: [],
      isAllowed: true,
      *IterateSpeakers(this: MockVoice): Generator<number, void, void> {
        yield* this.speakers;
      },
      OpenMicrophone(this: MockVoice): Promise<boolean> {
        return Promise.resolve(this.isAllowed);
      },
      GetMicrophones(this: MockVoice): Promise<VoiceMicrophone[]> {
        return Promise.resolve(this.microphones);
      },
    },
    Menu: createMockMenuAPI(),
    SaveSlots: {
      List(maxSlots: number): MockSaveSlotInfo[] {
        return Array.from({ length: maxSlots }, (_, index) => ({ index, label: 'Empty slot', mapname: null, hasData: false }));
      },
      Delete(_index: number): void {},
    },
    Multiplayer: {
      ListSessions(): Promise<MockDiscoveredSession[]> {
        return Promise.resolve([]);
      },
      SubscribeSessions(
        onSessions: (sessions: MockDiscoveredSession[]) => void,
        onStatus?: (status: MockSessionDiscoveryStatus) => void,
      ): () => void {
        onStatus?.('live');
        onSessions([]);
        return () => {};
      },
      RequestSessionsRefresh(): void {},
    },
  };

  return {
    ...baseEngine,
    ...overrides,
    Multiplayer: {
      ...baseEngine.Multiplayer,
      ...(overrides.Multiplayer ?? {}),
    },
    PostProcess: {
      ...baseEngine.PostProcess,
      ...(overrides.PostProcess ?? {}),
    },
    Screen: {
      ...baseEngine.Screen,
      ...(overrides.Screen ?? {}),
    },
    View: {
      ...baseEngine.View,
      ...(overrides.View ?? {}),
      rect: {
        ...baseEngine.View.rect,
        ...(overrides.View?.rect ?? {}),
      },
    },
    Time: {
      ...baseEngine.Time,
      ...(overrides.Time ?? {}),
    },
    Session: {
      ...baseEngine.Session,
      ...(overrides.Session ?? {}),
    },
  };
}
