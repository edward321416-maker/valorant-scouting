// Form for writing or changing one line for one of our players on a habit's screen (show=tell).
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Habit } from "../prep/habit";
import { MAX_LINE } from "../prep/link";
import { C9_PLAYERS } from "../prep/names";
import { inPage, leaveFor } from "../prep/nav";
import { habitId } from "../prep/noteSync";
import { clipLine, type Clip } from "./habits";
import { oneLine, problemWith } from "./lineWords";
import { clipFor, clipIdOf, sceneOf } from "./lines";
import type { Lines } from "./useLines";

const flatBreaks = (s: string) => s.replace(/[\r\n]+/g, " ");

export function Tell({
  habit,
  map,
  clips,
  clipId,
  lines,
  habitHref,
}: {
  habit: Habit;
  map: string;
  clips: readonly Clip[];
  clipId: string | null;
  lines: Lines;
  habitHref: string;
}) {
  const id = habitId(habit);
  const own = lines.own(id);
  const told = lines.told(id);
  const state: "new" | "live" | "off" =
    told && !told.example && !told.doubt ? "live" : told?.doubt ? "off" : "new";

  const initPlayer = own?.forPlayer || null;
  const initText = own?.reminderText ?? "";
  const initDrill = own?.scrimDrill ?? null;

  const [player, setPlayer] = useState<string | null>(initPlayer);
  const [text, setText] = useState<string>(initText);
  const [drill, setDrill] = useState<string | null>(initDrill);
  const [wrong, setWrong] = useState<string | null>(null);
  const [focusDrill, setFocusDrill] = useState(false);

  const firstPlayerRef = useRef<HTMLInputElement>(null);
  const lineRef = useRef<HTMLTextAreaElement>(null);
  const drillRef = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);

  const dirty = player !== initPlayer || text !== initText || drill !== initDrill;
  const wantedClip = clipId ?? (own?.scene ? clipIdOf(own.scene) : null);
  const clip = clipFor(clips, wantedClip);

  useEffect(() => {
    if (!focusDrill) return;
    drillRef.current?.focus();
    setFocusDrill(false);
  }, [focusDrill]);

  // Escape leaves the form only while nothing has been changed, nothing is being composed and "Data and notices" is closed.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (dirty || e.isComposing || composingRef.current) return;
      if (document.querySelector("#about:popover-open")) return;
      e.preventDefault();
      leaveFor(habitHref);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, habitHref]);

  const submit = () => {
    const problem = problemWith(player, text, player ? lines.others(player, map, id) : 0, map);
    if (problem) {
      setWrong(problem);
      if (!player) firstPlayerRef.current?.focus();
      else if (!oneLine(text)) lineRef.current?.focus();
      return;
    }
    const cleanText = oneLine(text);
    const cleanDrill = drill === null ? null : oneLine(drill) || null;
    const err = lines.add(habit, {
      player: player!,
      text: cleanText,
      drill: cleanDrill,
      scene: clip ? sceneOf(habit, clip) : null,
    });
    if (err) {
      setWrong(err);
      return;
    }
    leaveFor(habitHref);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit();
  };

  const onFieldKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing && !composingRef.current && e.keyCode !== 229) {
      e.preventDefault();
      submit();
    }
  };

  const onCancel = inPage(() => leaveFor(habitHref));

  const onRemove = () => {
    if (state === "live") lines.takeOff(id);
    else lines.remove(id);
    leaveFor(habitHref);
  };

  return (
    <form className="tell" noValidate onSubmit={onSubmit}>
      <fieldset>
        <legend>Who needs to know?</legend>
        <div className="chips">
          {C9_PLAYERS.map((p, i) => (
            <label key={p}>
              <input
                ref={i === 0 ? firstPlayerRef : undefined}
                type="radio"
                name="player"
                value={p}
                checked={player === p}
                onChange={() => {
                  setPlayer(p);
                  setWrong(null);
                }}
              />
              {p}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="tell__q" htmlFor="tell-line">
        What should they do?
      </label>
      <textarea
        ref={lineRef}
        id="tell-line"
        rows={1}
        maxLength={MAX_LINE}
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setText(flatBreaks(e.target.value));
          setWrong(null);
        }}
        onKeyDown={onFieldKey}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
        }}
      />
      {drill !== null ? (
        <>
          <label className="tell__q" htmlFor="tell-drill">
            How can they practice it?
          </label>
          <textarea
            ref={drillRef}
            id="tell-drill"
            rows={1}
            maxLength={MAX_LINE}
            autoComplete="off"
            value={drill}
            onChange={(e) => {
              setDrill(flatBreaks(e.target.value));
              setWrong(null);
            }}
            onKeyDown={onFieldKey}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
          />
        </>
      ) : null}
      {clip ? <p className="quiet">The clip goes along: {clipLine(clip)}.</p> : null}
      {lines.isExample ? <p className="quiet">Your first own line replaces the examples.</p> : null}
      {wrong ? (
        <p className="tell__wrong" role="alert">
          {wrong}
        </p>
      ) : null}
      <div className="tell__do">
        <button type="submit" className="btn btn--us">
          {state === "live" ? "Save" : "Add to the sheet"}
        </button>
        <a className="why" href={habitHref} onClick={onCancel}>
          Cancel
        </a>
        {drill === null ? (
          <button
            type="button"
            className="why tell__add"
            onClick={() => {
              setDrill("");
              setFocusDrill(true);
            }}
          >
            Add a drill
          </button>
        ) : null}
      </div>
      {state !== "new" ? (
        <button type="button" className="why" onClick={onRemove}>
          {state === "live" ? "Take it off the sheet" : "Remove this line"}
        </button>
      ) : null}
    </form>
  );
}
