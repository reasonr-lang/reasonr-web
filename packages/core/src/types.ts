// Screen descriptions and manifests (compiler/internal/uiview, format version 1) and
// screen data (adapters/http/appapi): the runtime's contract with the engine (RFC §22).

/** A value in canonical JSON (RFC §31.3). */
export type Value = unknown;

export interface Param {
  name: string;
  type: string;
}

/** The source of an argument value (RFC §22.4). */
export type From =
  | "expr" | "param" | "me" | "new" | "data" | "row" | "form" | "event" | "provided" | "primitive" | "input";

export interface Expr {
  func?: string;
  args?: Arg[];
  value?: Value;
}

export interface Arg {
  name: string;
  type: string;
  from: From;
  node?: number;
  field?: string;
  expr?: Expr;
  input?: boolean;
  default?: boolean;
  value?: Value;
  /** The input chooses the query's order among its @sorts: a table's column headers set it. */
  sort?: boolean;
}

export interface Bind {
  type: string;
  method: string;
  command?: boolean;
  result?: string;
  target?: Arg;
  args?: Arg[];
}

export interface Transition {
  screen: string;
  args?: Arg[];
}

export interface PrimValue {
  name: string;
  value?: Expr;
  query?: Bind;
  /** A command the primitive calls for a row of its data with the values provided names, in order. */
  command?: Bind;
  provided?: string[];
  /** An external system's stream (plan 0065): the primitive subscribes with the key its args give. */
  stream?: Bind;
  field?: string;
  screen?: string;
}

export type NodeKind = "primitive" | "part" | "screen" | "field" | "on";

export interface Node {
  id: number;
  kind: NodeKind;
  primitive?: string;
  part?: string;
  field?: string;
  fieldType?: string;
  input?: boolean;
  /** The input shows its value and is not edited: an extension's readonly (compiler plan 0068). */
  readOnly?: boolean;
  key?: string;
  text?: string;
  label?: string;
  auto?: boolean;
  rows?: boolean;
  types?: Record<string, string>;
  params?: PrimValue[];
  bind?: Bind;
  to?: Transition;
  event?: string;
  back?: boolean;
  if?: Expr;
  place?: string;
  /** What the help mode tells of the node (@hint, compiler plan 0059). */
  hint?: string;
  /** The section of a frame (frame) or of a menu item or a link that opens it (compiler plan 0066). */
  section?: Section;
  frame?: boolean;
  children?: Node[];
}

/** A section: its title ({field} of the frame's data) and its members in order (compiler plan 0066). */
export interface Section {
  name: string;
  title?: string;
  icon?: string;
  members: SectionMemberView[];
}

/** A member of a section: its screen, title, icon and the link's parameters. */
export interface SectionMemberView {
  screen: string;
  title?: string;
  icon?: string;
  args?: Arg[];
}

/** A tour of the app (compiler plan 0059): steps over its screens. */
export interface Tour {
  name: string;
  title?: string;
  app: string;
  roles?: string[];
  /** It starts on the person's first visit of the app. */
  first?: boolean;
  /** It starts when this flag is on for the person: what is new. */
  feature?: string;
  demo?: string;
  steps: TourStep[];
}

/** A step: its screen, the node it points at (a place or a field), its text. */
export interface TourStep {
  screen: string;
  node?: number;
  place?: string;
  field?: string;
  text: string;
  /** It waits for the person to call the place's command, then says then. */
  do?: boolean;
  then?: string;
}

export interface TypeView {
  values?: string[];
  labels?: Record<string, string>;
  fields?: { name: string; type: string; label: string }[];
}

export interface Message {
  text: string;
}

export interface Screen {
  version: number;
  app: string;
  screen: string;
  lang: string;
  platform: string;
  title: string;
  params?: Param[];
  nodes: Node[];
  types?: Record<string, TypeView>;
  messages?: Record<string, Message>;
}

export interface Place {
  name: string;
  screen?: string;
  node: number;
  type: string;
  method: string;
  command?: boolean;
  /** The command parameter of the node's primitive the place calls (compiler plan 0067). */
  param?: string;
}

export interface Manifest {
  version: number;
  /** The app sends its UI receipts to the engine (pilot plan F16). */
  receipts?: boolean;
  app: string;
  lang: string;
  title: string;
  platforms: string[];
  me?: string;
  nodes?: Node[];
  screens: Record<string, string>;
  places?: Place[];
  types?: Record<string, TypeView>;
  messages?: Record<string, Message>;
  test?: boolean;
  /** The caller's actor type: a tab acting as a user names them by it. */
  actor?: string;
  /** The feature flags switched on for the user (RFC §23.4). */
  features?: string[];
  /** The visibility of the app's layout nodes for the user: access and if conditions. */
  states?: Record<string, NodeState>;
  /** The languages the model has texts in, its base language first (plan 0053, U1). */
  languages?: string[];
  /** The runtime's own texts in the manifest's language, by name. */
  texts?: Record<string, string>;
  /** The brand the engine gives the tenant's app (plan 0053, U3). */
  theme?: Theme;
  /** The VAPID public key the browser subscribes to Web Push with (U4). */
  pushKey?: string;
  /** The tile source of Map primitives (plan 0033); absent — the runtime's default. */
  map?: MapTiles;
  /** The model's permissions and groups, for PermissionTree (plan 0029). */
  permissions?: string[];
  permissionGroups?: { name: string; permissions: string[]; title?: string }[];
  /** The scopes a role may grant, for ScopeInput. */
  scopes?: string[];
  /** The app's tours (compiler plan 0059). */
  tours?: Tour[];
}

/** A raster tile source: a URL template with {z}, {x} and {y}, and its attribution. */
export interface MapTiles {
  /** Raster tiles: a URL with {z}, {x} and {y}. */
  tiles?: string;
  attribution?: string;
  /** A MapLibre style in place of the tiles, and the one for the dark theme. */
  style?: string;
  styleDark?: string;
}

/** The state of a node in the screen data. */
export interface NodeState {
  data?: Value;
  errors?: BusinessError[];
  hidden?: boolean;
  pending?: boolean;
  rows?: Record<string, boolean[]>;
  /** Which of a section's members the user sees, in order (compiler plan 0066). */
  members?: boolean[];
}

export interface ScreenData {
  position?: string;
  nodes: Record<string, NodeState>;
  /** The types the screen's live nodes read (plan 0027); absent — reread on any change. */
  reads?: string[];
  /**
   * The screen parameters as their types read them: a string id written
   * without quotes in the address (?dealId=2019) is the string "2019" here.
   */
  params?: Record<string, Value>;
}

export interface BusinessError {
  name: string;
  type?: string;
  args?: Record<string, Value>;
}

export interface Notification {
  name: string;
  type: string;
  args?: Record<string, Value>;
}

/** The response to a command: as in the model API. */
export interface CommandResult {
  /** failed: the engine could not run it (500, 503), with error and incident. */
  status: "accepted" | "rejected" | "failed";
  error?: string;
  incident?: string;
  position?: string;
  notifications?: Notification[];
  errors?: BusinessError[];
}

export interface Login {
  test?: boolean;
  oidc?: { issuer: string; clientId: string; scopes?: string[] };
  /** The sign-in portal is there (GET /app/_portal). */
  portal?: boolean;
  /** The engine signs people in and keeps their session (BFF): /auth/login, /auth/me, /auth/logout. */
  session?: boolean;
  /** The demo tenants: the test sign-in works in them on a production server. */
  demo?: string[];
  /** The apps' assistant answers at POST /assistant (compiler plan 0045, T4). */
  assistant?: boolean;
  /** A tour that acts plays in the person's training tenant: POST /app/{app}/_training (compiler plan 0059, R3). */
  training?: boolean;
}

/** A page of a query result. */
export interface Page<T> {
  items: T[];
  next: string | null;
  /** The count of rows by each value of an enumeration field: .totals(field) (plan 0026). */
  totals?: Record<string, number>;
  /** A numbered page: the count of the records found, at most 1,000. */
  total?: number;
}

export interface Session {
  /** The value of the Authorization header; "" — the engine's session cookie. */
  authorization: string;
  /**
   * The engine keeps the session (BFF, reasonr-auth plan 0035): the
   * browser has only its httpOnly cookie, and requests say they ride it.
   */
  cookie?: boolean;
  /** The actor identifier — the value of me; roles have none. */
  me?: string;
  /** Who signed in — for display. */
  label: string;
  /**
   * The person's training tenant a tour plays in (compiler plan 0059, R3):
   * named with every call (X-Reasonr-Tenant), the credentials their own.
   */
  tenant?: string;
}

/**
 * Acting as a user of an app (X-Reasonr-Act-As): an administrator works in
 * the app as that person. Each browser tab keeps its own for each app, so
 * tabs of one browser act as different people at once.
 */
export interface ActAs {
  /** The user's identifier: the app's actor. */
  id: string;
  /** Who it is — for display. */
  label: string;
  /** The actor type, once the manifest names it: the WebSocket needs it. */
  actor?: string;
}

/**
 * Theme is a brand (compiler plan 0053, U3): colour tokens (primary,
 * background, surface, text, muted, danger, success, warning, line),
 * font, radius and density (compact or comfortable); dark overrides the
 * colours in the dark theme; a logo; a map style.
 */
export interface Theme {
  name: string;
  tokens: Record<string, string>;
  dark?: Record<string, string>;
  logo?: string;
  mapStyle?: string;
  mapStyleDark?: string;
}
