// Add a scrim (?scrims=add) / Edit this scrim (?scrims=edit&id=<id>) form screen.
import { useMemo, useRef, useState, type FormEvent } from "react";
import type { PrepAssets } from "../../prep/assets";
import { Frame } from "../Frame";
import { MapThumb } from "../MapPicture";
import { agentName, mapName } from "../names";
import { Crumb, Title } from "../parts";
import { hrefOf } from "../route";
import {
  buildScrimInput, chooseFormMap, emptyScrimForm, pickFormAgent, resetFormForAnother,
  scrimFormFromScrim, selectFormSlot, type FormField, type FormProblems, type ScrimFormState,
} from "./form";
import { SCRIM_MAPS, type OwnScrims, type Scrim, type ScrimInput, type ScrimMap } from "./model";
import type { SaveResult, UndoScrim } from "./store";
import { knownOpponents } from "./view";
import { EXAMPLE_FORM_HINT, fiveSourceLine, formatScrimDate, reasonTextFor } from "./words";
import { FivePicker } from "./FivePicker";

export function ScrimFormPage({
  mode,
  presetMap,
  scrim,
  latestStored,
  own,
  example,
  onSave,
  onSaveAgain,
  onDelete,
  onSavedBack,
  onDeletedBack,
  onCancel,
  assets,
  entryId,
}: {
  mode: "add" | "edit";
  presetMap: ScrimMap | null;
  scrim: Scrim | null;
  latestStored: Scrim | null;
  own: OwnScrims;
  example: boolean;
  onSave: (input: ScrimInput, seenChangedAt: string) => SaveResult<Scrim>;
  onSaveAgain?: (input: ScrimInput) => SaveResult<Scrim>;
  onDelete?: (id: string) => SaveResult<UndoScrim>;
  onSavedBack: () => void;
  onDeletedBack: (undo: UndoScrim) => void;
  onCancel: () => void;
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
  const [conflict, setConflict] = useState<"changed-elsewhere" | "deleted-elsewhere" | null>(null);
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
  const firstSlotRef = useRef<HTMLButtonElement>(null);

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
      five: firstSlotRef.current,
    };
    map[field]?.focus();
  };

  const submit = (stayAndAddAnother: boolean, overrideChangedAt?: string) => {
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
      } else if (mode === "edit" && (res.reason === "changed-elsewhere" || res.reason === "deleted-elsewhere")) {
        setConflict(res.reason);
        setStatus(null);
      } else {
        setConflict(null);
        setStatus({ kind: "error", text: reasonTextFor(res.reason, mode === "edit" ? "update" : "add") });
      }
      return;
    }
    setConflict(null);
    if (stayAndAddAnother) {
      setForm((prev) => resetFormForAnother(prev));
      setProblems({});
      setStatus({ kind: "saved", text: "Saved." });
      requestAnimationFrame(() => firstMapRef.current?.focus());
    } else {
      onSavedBack();
    }
  };

  const handleSaveMine = () => {
    if (latestStored) {
      setSeenChangedAt(latestStored.changedAt);
      submit(false, latestStored.changedAt);
    } else {
      submit(false);
    }
  };

  const handleSaveAgain = () => {
    if (!onSaveAgain) return;
    const built = buildScrimInput(form);
    if (!built.ok) {
      setProblems(built.problems);
      setConflict(null);
      focusField(built.firstField);
      return;
    }
    const res = onSaveAgain(built.value);
    if (!res.saved) {
      setConflict(null);
      setStatus({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "add") });
      return;
    }
    setConflict(null);
    onSavedBack();
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(false);
  };

  const handleDelete = () => {
    if (!scrim || !onDelete) return;
    const res = onDelete(scrim.id);
    if (!res.saved) {
      setStatus({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "delete") });
      return;
    }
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
            {example && mode === "add" ? <p className="lead">{EXAMPLE_FORM_HINT}</p> : null}
            {status ? (
              <div className={statusCls} role="status" aria-live="polite">
                {status.text}
              </div>
            ) : null}
            {conflict === "changed-elsewhere" ? (
              <div className="scrim-conflict" role="alert">
                <p><strong>{reasonTextFor("changed-elsewhere", "update")}</strong></p>
                {latestStored ? (
                  <p className="quiet">
                    Stored now: {formatScrimDate(latestStored.date)} · {latestStored.opponent} · {mapName(latestStored.map)} · {latestStored.ours}–{latestStored.theirs} ({latestStored.five.map(agentName).join(", ")})
                  </p>
                ) : null}
                <div className="scrim-conflict__actions">
                  <button type="button" className="btn btn--light" onClick={handleSaveMine}>Save mine</button>
                  <button type="button" className="why" onClick={onCancel}>Keep that one</button>
                </div>
              </div>
            ) : null}
            {conflict === "deleted-elsewhere" ? (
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
                onChange={(e) => { clearProblem("date"); setForm((f) => ({ ...f, date: e.target.value })); }}
              />
              {problems.date ? <p className="scrim-err" role="alert">{problems.date}</p> : null}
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
                onChange={(e) => { clearProblem("opponent"); setForm((f) => ({ ...f, opponent: e.target.value })); }}
              />
              <datalist id="scrim-opponents">
                {opponents.map((name) => <option key={name} value={name} />)}
              </datalist>
              {problems.opponent ? <p className="scrim-err" role="alert">{problems.opponent}</p> : null}
            </div>
          </div>

          <fieldset className="scrim-fieldset">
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
            {problems.map ? <p className="scrim-err" role="alert">{problems.map}</p> : null}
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
                  aria-invalid={problems.theirs ? "true" : undefined}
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
                  onChange={(e) => { clearProblem("defense", "sides"); setForm((f) => ({ ...f, defenseLost: e.target.value })); }}
                />
              </div>
            </div>
            <p className="quiet scrim-hint">Attack and defense can stay empty.</p>
            {problems.ours ? <p className="scrim-err" role="alert">{problems.ours}</p> : null}
            {problems.theirs ? <p className="scrim-err" role="alert">{problems.theirs}</p> : null}
            {problems.attack ? <p className="scrim-err" role="alert">{problems.attack}</p> : null}
            {problems.defense ? <p className="scrim-err" role="alert">{problems.defense}</p> : null}
            {problems.sides ? <p className="scrim-err" role="alert">{problems.sides}</p> : null}
          </fieldset>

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
          />
          {problems.five ? <p className="scrim-err" role="alert">{problems.five}</p> : null}
        </div>
      </form>
    </Frame>
  );
}
