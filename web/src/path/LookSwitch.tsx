// The switch between the white and the black look: one button, sun and moon, the one that is on is filled.
import { useEffect, useState } from "react";
import { LOOK_KEY, applyLook, browserStorage, chooseLook, deviceDark, isLook, settleLook, type Look } from "./look";

/** A choice made in this visit, only when the browser does not let us store it. */
let held: Look | null = null;

/** The look on screen and the way to change it. `follow`: a page without the bar that only follows the device. */
export function useLook(follow = false): [Look, (look: Look) => void] {
  const [look, setLook] = useState<Look>(() => {
    const now = document.documentElement.dataset.look;
    if (!follow && isLook(now)) return now;
    return settleLook(browserStorage(), held, deviceDark(), follow);
  });

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const show = (next: Look) => {
      applyLook(next);
      setLook(next);
    };
    // The page of a link follows the device, whatever was chosen elsewhere.
    const settle = () => show(settleLook(browserStorage(), held, media.matches, follow));
    settle();
    // A choice or removal in another tab; or the device changes while nothing was chosen.
    const onStorage = (e: StorageEvent) => {
      if (!follow && (e.key === LOOK_KEY || e.key === null)) {
        held = null;
        settle();
      }
    };
    window.addEventListener("storage", onStorage);
    media.addEventListener("change", settle);
    return () => {
      window.removeEventListener("storage", onStorage);
      media.removeEventListener("change", settle);
    };
  }, [follow]);

  const choose = (next: Look) => {
    const chosen = chooseLook(browserStorage(), next);
    held = chosen.held;
    applyLook(chosen.look);
    setLook(chosen.look);
  };
  return [look, choose];
}

export function LookSwitch() {
  const [look, choose] = useLook();
  const black = look === "black";
  return (
    <button type="button" className="look" aria-pressed={black} aria-label="Black mode" onClick={() => choose(black ? "white" : "black")}>
      <svg viewBox="0 0 24 24" className={black ? "look__sun" : "look__sun look__on"} aria-hidden="true">
        <circle cx="12" cy="12" r="4.5" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" />
      </svg>
      <svg viewBox="0 0 24 24" className={black ? "look__moon look__on" : "look__moon"} aria-hidden="true">
        <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" />
      </svg>
    </button>
  );
}

/** On a page without the bar: nothing to press, the look is the device's. */
export function FollowDevice() {
  useLook(true);
  return null;
}
