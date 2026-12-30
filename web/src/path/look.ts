// The two looks of the site, white and black (plan 2026-12-28, section 5.1). Pure where it can be, so it can be tested.
// The head script of path.html does the same first part before the first paint (tests/pathLook.test.ts keeps both equal).
export type Look = "white" | "black";

/** localStorage key of the look a person chose with the switch. */
export const LOOK_KEY = "opponent-scout:look";

export const isLook = (v: unknown): v is Look => v === "white" || v === "black";

/** What was chosen, or null: nothing stored, something else stored, or no storage that can be read. */
export function readStored(storage: Pick<Storage, "getItem"> | null): Look | null {
  try {
    const v = storage?.getItem(LOOK_KEY);
    return isLook(v) ? v : null;
  } catch {
    return null;
  }
}

/** The look on screen: the choice if there is one, else the device's. */
export const resolveLook = (stored: Look | null, deviceDark: boolean): Look => stored ?? (deviceDark ? "black" : "white");

/** Remember a choice; false if the browser does not let us (the choice then holds for this visit only). */
export function writeStored(storage: Pick<Storage, "setItem"> | null, look: Look): boolean {
  try {
    if (!storage) return false;
    storage.setItem(LOOK_KEY, look);
    return true;
  } catch {
    return false;
  }
}

export interface LookChoice {
  look: Look;
  /** Non-null only when browser storage refused the write and the choice must be held in memory for this visit. */
  held: Look | null;
}

/** Store a chosen look; hold it in memory only if storage cannot be written so later cross-tab storage changes still win. */
export function chooseLook(storage: Pick<Storage, "setItem"> | null, next: Look): LookChoice {
  return { look: next, held: writeStored(storage, next) ? null : next };
}

/** Settle the look on screen from storage, an in-memory fallback (when storage is blocked), or the device setting. */
export function settleLook(
  storage: Pick<Storage, "getItem"> | null,
  held: Look | null,
  dark: boolean,
  follow = false,
): Look {
  if (follow) return resolveLook(null, dark);
  return resolveLook(readStored(storage) ?? held, dark);
}

/** The storage of this browser, or null if even asking for it fails. */
export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export const deviceDark = (): boolean => window.matchMedia("(prefers-color-scheme: dark)").matches;

/** Put a look on the page: the attribute path.css reads, the browser's own widgets and the colour of its bar. */
export function applyLook(look: Look, doc: Document = document): void {
  const root = doc.documentElement;
  root.dataset.look = look;
  root.style.colorScheme = look === "black" ? "dark" : "light";
  let meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = doc.createElement("meta");
    meta.name = "theme-color";
    doc.head.appendChild(meta);
  }
  meta.content = getComputedStyle(root).getPropertyValue("--page").trim(); // the page colour of path.css
}
