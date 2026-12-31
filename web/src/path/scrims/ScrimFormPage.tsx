// Add a scrim (?scrims=add) / Edit this scrim (?scrims=edit&id=<id>) form screen.
import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { PrepAssets } from "../../prep/assets";
import { Frame } from "../Frame";
import { MapThumb } from "../MapPicture";
import { agentName, mapName } from "../names";
import { Crumb, Title } from "../parts";
import { hrefOf } from "../route";
import {
  buildScrimInput, chooseFormMap, emptyScrimForm, nextVersionConflict, pickFormAgent, resetFormForAnother,
  scrimFormFromScrim, selectFormSlot, type FormField, type FormProblems, type ScrimFormState,
} from "./form";
import { MEMO_LIMIT, SCRIM_MAPS, type OwnScrims, type Scrim, type ScrimInput, type ScrimMap } from "./model";
import type { SaveResult, UndoScrim } from "./store";
import { knownOpponents } from "./view";
import { EXAMPLE_FORM_HINT, fiveSourceLine, formatScrimDate, reasonTextFor } from "./words";
import { RoleCounts } from "./RoleCounts";
import { FivePicker } from "./FivePicker";

type ScrimConflict =
  | { readonly kind: "changed"; readonly stored: Scrim; readonly again: boolean }
  | { readonly kind: "deleted" };

export function ScrimFormPage({
  mode,
  presetMap,
  scrim,
  readStoredScrim,
  own,
  example,
  onSave,
  onSaveAgain,
  onDelete,
  onSavedBack,
  onDeletedBack,
  onCancel,
  onAnnounce,
  assets,
  entryId,
}: {
  mode: "add" | "edit";
  presetMap: ScrimMap | null;
  scrim: Scrim | null;
  readStoredScrim: (id: string) => Scrim | null;
  own: OwnScrims;
  example: boolean;
  onSave: (input: ScrimInput, seenChangedAt: string) => SaveResult<Scrim>;
  onSaveAgain?: (input: ScrimInput) => SaveResult<Scrim>;
  onDelete?: (id: string) => SaveResult<UndoScrim>;
  onSavedBack: () => void;
  onDeletedBack: (undo: UndoScrim) => void;
  onCancel: () => void;
  onAnnounce?: (text: string) => void;
  assets: PrepAssets | null;
  entryId: string;
}) {
  // Never read example scrims for opponent suggestions or five auto-fill: only `own`.
  const opponents = useMemo(() => knownOpponents(own.scrims), [own.scrims]);
  const [seenChangedAt, setSeenChangedAt] = useState(() => scrim?.changedAt ?? "");
  const [form, setForm] = useState<ScrimFormState>(() =>
    mode === "edit" && scrim ? scrimFormFromScrim(scrim) : emptyScrimForm(new Date(), presetMap, own),
  );
  const [problems, setProblems] = useState<FormProblems>({});
  const [status, setStatus] = useState<{ kind: "saved" | "error"; text: string } | null>(null);
  const [conflict, setConflict] = useState<ScrimConflict | null>(null);
  const leavingRef = useRef(false);
  const addCooldownRef = useRef(0);
  const clearProblem = (...fields: FormField[]) =>
    setProblems((p) => {
      if (!fields.some((f) => p[f] !== undefined)) return p;
      const next = { ...p };
      for (const f of fields) delete next[f];
      return next;
    });

  const dateRef = useRef<HTMLInputElement>(null);
  const oppRef = useRef<HTMLInputElement>(null);
  const firstMapRef = useRef<HTMLButtonElement>(null);
  const oursRef = useRef<HTMLInputElement>(null);
  const theirsRef = useRef<HTMLInputElement>(null);
  const atkRef = useRef<HTMLInputElement>(null);
  const defRef = useRef<HTMLInputElement>(null);
  const memoRef = useRef<HTMLTextAreaElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const firstSlotRef = useRef<HTMLButtonElement>(null);

  // Focus the reset map selection before paint, even in a throttled tab.
  useLayoutEffect(() => {
    if (status?.kind === "saved") firstMapRef.current?.focus();
  }, [status]);

  const focusField = (field: FormField) => {
    const map: Record<FormField, HTMLElement | null> = {
      date: dateRef.current,
      opponent: oppRef.current,
      map: firstMapRef.current,
      ours: oursRef.current,
      theirs: theirsRef.current,
      attack: atkRef.current,
      defense: defRef.current,
      sides: atkRef.current,
      memo: memoRef.current,
      video: videoRef.current,
      five: firstSlotRef.current,
    };
    map[field]?.focus();
  };

  const submit = (stayAndAddAnother: boolean, overrideChangedAt?: string) => {
    if (leavingRef.current) return;
    if (stayAndAddAnother && Date.now() < addCooldownRef.current) return;
    const built = buildScrimInput(form);
    if (!built.ok) {
      setProblems(built.problems);
      setStatus(null);
      setConflict(null);
      focusField(built.firstField);
      return;
    }
    setProblems({});
    const res = onSave(built.value, overrideChangedAt ?? seenChangedAt);
    if (!res.saved) {
      if (res.reason === "invalid") {
        const f = res.problem.field as FormField;
        setProblems({ [f]: res.problem.message });
        focusField(f);
      } else if (mode === "edit" && scrim && res.reason === "changed-elsewhere") {
        const fresh = readStoredScrim(scrim.id);
        if (fresh) {
          const prev = conflict?.kind === "changed" ? conflict : null;
          const next = nextVersionConflict(prev, fresh, (a, b) => a.changedAt === b.changedAt);
          setConflict({ kind: "changed", stored: next.stored, again: next.again });
        } else {
          setConflict({ kind: "deleted" });
        }
        setStatus(null);
      } else if (mode === "edit" && res.reason === "deleted-elsewhere") {
        setConflict({ kind: "deleted" });
        setStatus(null);
      } else {
        setConflict(null);
        setStatus({ kind: "error", text: reasonTextFor(res.reason, mode === "edit" ? "update" : "add") });
      }
      return;
    }
    setConflict(null);
    if (stayAndAddAnother) {
      addCooldownRef.current = Date.now() + 500;
      setForm((prev) => resetFormForAnother(prev));
      setProblems({});
      setStatus({ kind: "saved", text: "Saved." });
      onAnnounce?.("Saved.");
    } else {
      leavingRef.current = true;
      onSavedBack();
    }
  };

  const handleSaveMine = () => {
    if (leavingRef.current || conflict?.kind !== "changed") return;
    // Write over the exact version shown in the conflict panel; if another tab changed it again, updateScrim refuses.
    setSeenChangedAt(conflict.stored.changedAt);
    submit(false, conflict.stored.changedAt);
  };

  const handleSaveAgain = () => {
    if (leavingRef.current || !onSaveAgain || !scrim) return;
    const built = buildScrimInput(form);
    if (!built.ok) {
      setProblems(built.problems);
      setConflict(null);
      focusField(built.firstField);
      return;
    }
    // Check fresh storage first: if another tab brought the scrim back, switch to the changed-scrim conflict instead of duplicating.
    const fresh = readStoredScrim(scrim.id);
    if (fresh) {
      setConflict({ kind: "changed", stored: fresh, again: false });
      setStatus(null);
      return;
    }
    const res = onSaveAgain(built.value);
    if (!res.saved) {
      setConflict(null);
      setStatus({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "add") });
      return;
    }
    setConflict(null);
    leavingRef.current = true;
    onSavedBack();
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(false);
  };

  const handleDelete = () => {
    if (leavingRef.current || !scrim || !onDelete) return;
    const res = onDelete(scrim.id);
    if (!res.saved) {
      setStatus({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "delete") });
      return;
    }
    leavingRef.current = true;
    onDeletedBack(res.value);
  };

  const hasEmptySlot = form.five.slots.some((s) => s === null);
  const sourceLine = fiveSourceLine(form.map, form.fiveSource, hasEmptySlot);
  const heading = mode === "edit" ? "Edit this scrim" : "Add a scrim";
  const statusCls = status?.kind === "error" ? "scrim-banner scrim-banner--error" : "scrim-banner";

  return (
    <Frame title={`${heading} · Our scrims · Opponent Scout`} kind="scrims" entry={entryId}>
      <Crumb items={[["Our scrims", hrefOf({ scrims: { view: "maps" } })], [heading, null]]} />
      <form className="scrim-form" onSubmit={onSubmit} noValidate>
        <div className="scrim-form__left">
          <div className="scrim-form__top">
            <Title>{heading}</Title>
            {example && mode === "add" ? <p className="lead">{own.started ? "Saving returns to your own scrims." : EXAMPLE_FORM_HINT}</p> : null}
            {status ? (
              <div className={statusCls} role={status.kind === "error" ? "alert" : undefined}>
                {status.text}
              </div>
            ) : null}
            {conflict?.kind === "changed" ? (
              <div className="scrim-conflict" role="alert">
                <p><strong>{conflict.again ? "This scrim was changed once more in another tab." : reasonTextFor("changed-elsewhere", "update")}</strong></p>
                <p className="quiet">
                  What is saved now: {formatScrimDate(conflict.stored.date)} · {conflict.stored.opponent} · {mapName(conflict.stored.map)} · {conflict.stored.ours}–{conflict.stored.theirs} ({conflict.stored.five.map(agentName).join(", ")})
                </p>
                <div className="scrim-conflict__actions">
                  <button type="button" className="btn btn--light" onClick={handleSaveMine}>Save mine</button>
                  <button type="button" className="why" onClick={onCancel}>Keep that one</button>
                </div>
              </div>
            ) : null}
            {conflict?.kind === "deleted" ? (
              <div className="scrim-conflict" role="alert">
                <p><strong>{reasonTextFor("deleted-elsewhere", "update")}</strong></p>
                <div className="scrim-conflict__actions">
                  <button type="button" className="btn btn--light" onClick={handleSaveAgain}>Save it again</button>
                  <button type="button" className="why" onClick={onCancel}>Leave it deleted</button>
                </div>
              </div>
            ) : null}
          </div>
          <div className="scrim-form__pair">
            <div className="scrim-field">
              <label htmlFor="scrim-date">When?</label>
              <input
                ref={dateRef}
                id="scrim-date"
                type="date"
                value={form.date}
                aria-invalid={problems.date ? "true" : undefined}
                aria-describedby={problems.date ? "scrim-err-date" : undefined}
                onChange={(e) => { clearProblem("date"); setForm((f) => ({ ...f, date: e.target.value })); }}
              />
              {problems.date ? <p id="scrim-err-date" className="scrim-err" role="alert">{problems.date}</p> : null}
            </div>

            <div className="scrim-field">
              <label htmlFor="scrim-opponent">Against?</label>
              <input
                ref={oppRef}
                id="scrim-opponent"
                type="text"
                list="scrim-opponents"
                placeholder="Team name"
                value={form.opponent}
                aria-invalid={problems.opponent ? "true" : undefined}
                aria-describedby={problems.opponent ? "scrim-err-opponent" : undefined}
                onChange={(e) => { clearProblem("opponent"); setForm((f) => ({ ...f, opponent: e.target.value })); }}
              />
              <datalist id="scrim-opponents">
                {opponents.map((name) => <option key={name} value={name} />)}
              </datalist>
              {problems.opponent ? <p id="scrim-err-opponent" className="scrim-err" role="alert">{problems.opponent}</p> : null}
            </div>
          </div>

          <fieldset
            className="scrim-fieldset"
            aria-describedby={problems.map ? "scrim-err-map" : undefined}
          >
            <legend>Which map?</legend>
            <div className="scrim-map-grid">
              {SCRIM_MAPS.map((map, idx) => {
                const chosen = form.map === map;
                const cls = chosen ? "scrim-map-btn scrim-map-btn--chosen" : "scrim-map-btn";
                return (
                  <button
                    key={map}
                    ref={idx === 0 ? firstMapRef : undefined}
                    type="button"
                    className={cls}
                    aria-pressed={chosen}
                    onClick={() => { clearProblem("map", "five"); setForm((f) => chooseFormMap(f, map, own)); }}
                  >
                    <span className="scrim-map-btn__pic">
                      <MapThumb map={map} kind="board" assets={assets} local={false} />
                    </span>
                    <span className="scrim-map-btn__name">{mapName(map)}</span>
                  </button>
                );
              })}
            </div>
            {problems.map ? <p id="scrim-err-map" className="scrim-err" role="alert">{problems.map}</p> : null}
          </fieldset>

          <fieldset className="scrim-fieldset">
            <legend>What was the score?</legend>
            <div className="scrim-scores">
              <div className="scrim-score-pair">
                <input
                  ref={oursRef}
                  type="text"
                  inputMode="numeric"
                  className="scrim-num scrim-num--main"
                  aria-label="Our rounds"
                  value={form.ours}
                  aria-invalid={problems.ours ? "true" : undefined}
                  aria-describedby={problems.ours ? "scrim-err-ours" : undefined}
                  onChange={(e) => { clearProblem("ours", "attack", "defense", "sides"); setForm((f) => ({ ...f, ours: e.target.value })); }}
                />
                <span className="scrim-dash" aria-hidden="true">–</span>
                <input
                  ref={theirsRef}
                  type="text"
                  inputMode="numeric"
                  className="scrim-num scrim-num--main"
                  aria-label="Their rounds"
                  value={form.theirs}
                  aria-invalid={problems.theirs || (problems.ours === "Enter the score.") ? "true" : undefined}
                  aria-describedby={problems.theirs ? "scrim-err-theirs" : problems.ours === "Enter the score." ? "scrim-err-ours" : undefined}
                  onChange={(e) => { clearProblem("theirs", "ours", "attack", "defense", "sides"); setForm((f) => ({ ...f, theirs: e.target.value })); }}
                />
              </div>

              <div className="scrim-side-pair">
                <span className="scrim-side-label">Attack</span>
                <input
                  ref={atkRef}
                  type="text"
                  inputMode="numeric"
                  className="scrim-num"
                  aria-label="Attack rounds won"
                  value={form.attackWon}
                  aria-invalid={problems.attack || problems.sides ? "true" : undefined}
                  aria-describedby={[problems.attack ? "scrim-err-attack" : null, problems.sides ? "scrim-err-sides" : null].filter(Boolean).join(" ") || undefined}
                  onChange={(e) => { clearProblem("attack", "sides"); setForm((f) => ({ ...f, attackWon: e.target.value })); }}
                />
                <span className="scrim-dash" aria-hidden="true">–</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="scrim-num"
                  aria-label="Attack rounds lost"
                  value={form.attackLost}
                  aria-invalid={problems.attack || problems.sides ? "true" : undefined}
                  aria-describedby={[problems.attack ? "scrim-err-attack" : null, problems.sides ? "scrim-err-sides" : null].filter(Boolean).join(" ") || undefined}
                  onChange={(e) => { clearProblem("attack", "sides"); setForm((f) => ({ ...f, attackLost: e.target.value })); }}
                />
              </div>

              <div className="scrim-side-pair">
                <span className="scrim-side-label">Defense</span>
                <input
                  ref={defRef}
                  type="text"
                  inputMode="numeric"
                  className="scrim-num"
                  aria-label="Defense rounds won"
                  value={form.defenseWon}
                  aria-invalid={problems.defense || problems.sides ? "true" : undefined}
                  aria-describedby={[problems.defense ? "scrim-err-defense" : null, problems.sides ? "scrim-err-sides" : null].filter(Boolean).join(" ") || undefined}
                  onChange={(e) => { clearProblem("defense", "sides"); setForm((f) => ({ ...f, defenseWon: e.target.value })); }}
                />
                <span className="scrim-dash" aria-hidden="true">–</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="scrim-num"
                  aria-label="Defense rounds lost"
                  value={form.defenseLost}
                  aria-invalid={problems.defense || problems.sides ? "true" : undefined}
                  aria-describedby={[problems.defense ? "scrim-err-defense" : null, problems.sides ? "scrim-err-sides" : null].filter(Boolean).join(" ") || undefined}
                  onChange={(e) => { clearProblem("defense", "sides"); setForm((f) => ({ ...f, defenseLost: e.target.value })); }}
                />
              </div>
            </div>
            <p className="quiet scrim-hint">Attack and defense can stay empty.</p>
            {problems.ours ? <p id="scrim-err-ours" className="scrim-err" role="alert">{problems.ours}</p> : null}
            {problems.theirs ? <p id="scrim-err-theirs" className="scrim-err" role="alert">{problems.theirs}</p> : null}
            {problems.attack ? <p id="scrim-err-attack" className="scrim-err" role="alert">{problems.attack}</p> : null}
            {problems.defense ? <p id="scrim-err-defense" className="scrim-err" role="alert">{problems.defense}</p> : null}
            {problems.sides ? <p id="scrim-err-sides" className="scrim-err" role="alert">{problems.sides}</p> : null}
          </fieldset>
        </div>

        <div className="scrim-form__right">
          <div className="scrim-form__five-head">
            <h2>Who did we play?</h2>
            <p className="quiet">{sourceLine}</p>
          </div>
          <FivePicker
            state={form.five}
            onSelectSlot={(slot) => setForm((f) => selectFormSlot(f, slot))}
            onPickAgent={(agent) => { clearProblem("five"); setForm((f) => pickFormAgent(f, agent)); }}
            assets={assets}
            firstSlotRef={firstSlotRef}
            describedBy={problems.five ? "scrim-err-five" : undefined}
          />
          <RoleCounts slots={form.five.slots} />
          {problems.five ? <p id="scrim-err-five" className="scrim-err" role="alert">{problems.five}</p> : null}
        </div>

        <div className="scrim-actions">
          <button type="submit" className="btn">Save</button>
          {mode === "add" ? (
            <button type="button" className="btn btn--light" onClick={() => submit(true)}>
              Save and add another
            </button>
          ) : null}
          <button type="button" className="why" onClick={onCancel}>Cancel</button>
          {mode === "edit" ? (
            <button type="button" className="why scrim-delete-link" onClick={handleDelete}>
              Delete this scrim
            </button>
          ) : null}
        </div>
        {/* Keep the original keyboard path to both save actions. CSS puts these just below the score. */}
        <div className="scrim-form__pair scrim-form__extra">
          <div className="scrim-field">
            <label htmlFor="scrim-memo">Memo <span className="quiet">· optional</span></label>
            <textarea ref={memoRef} id="scrim-memo" rows={1} maxLength={MEMO_LIMIT}
              value={form.memo ?? ""} placeholder="Add a note"
              aria-invalid={problems.memo ? true : undefined} aria-describedby={problems.memo ? "scrim-err-memo" : undefined}
              onChange={(e) => { clearProblem("memo"); setForm((f) => ({ ...f, memo: e.target.value })); }} />
            {problems.memo && <p id="scrim-err-memo" className="scrim-err" role="alert">{problems.memo}</p>}
          </div>
          <div className="scrim-field">
            <label htmlFor="scrim-video">Video link <span className="quiet">· optional</span></label>
            <input ref={videoRef} id="scrim-video" type="text" inputMode="url" placeholder="https://"
              value={form.video ?? ""} aria-invalid={problems.video ? true : undefined}
              aria-describedby={problems.video ? "scrim-err-video" : undefined}
              onChange={(e) => { clearProblem("video"); setForm((f) => ({ ...f, video: e.target.value })); }} />
            {problems.video && <p id="scrim-err-video" className="scrim-err" role="alert">{problems.video}</p>}
          </div>
        </div>
      </form>
    </Frame>
  );
}
