// Picker screen for "The five we want on <Map>" (?scrims=five&map=<map>).
import { useRef, useState } from "react";
import type { PrepAssets } from "../../prep/assets";
import { Frame } from "../Frame";
import { agentName, mapName } from "../names";
import { Crumb, Title } from "../parts";
import { hrefOf } from "../route";
import { sameWantedFive } from "./counts";
import {
  createFivePicker, nextVersionConflict, pickFiveAgent, selectFiveSlot, toFive,
  type FivePickerState, type VersionConflict,
} from "./form";
import type { Five, ScrimMap } from "./model";
import type { SaveResult } from "./store";
import { fiveSourceLine, reasonTextFor, wantedFiveHeading } from "./words";
import { FivePicker } from "./FivePicker";

export function WantedFivePage({
  map,
  current,
  readStoredFive,
  onSave,
  onSavedBack,
  onCancel,
  assets,
  entryId,
}: {
  map: ScrimMap;
  current: Five | null;
  readStoredFive: (map: ScrimMap) => Five | null;
  onSave: (five: Five | null, seen: Five | null) => SaveResult<null>;
  onSavedBack: () => void;
  onCancel: () => void;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const [seenFive, setSeenFive] = useState<Five | null>(() => current);
  const [picker, setPicker] = useState<FivePickerState>(() => createFivePicker(current));
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<VersionConflict<Five | null> | null>(null);
  const firstSlotRef = useRef<HTMLButtonElement>(null);
  const leavingRef = useRef(false);

  const saveWith = (seen: Five | null) => {
    if (leavingRef.current) return;
    const allEmpty = picker.slots.every((s) => s === null);
    const five = allEmpty ? null : toFive(picker.slots);
    if (!allEmpty && !five) {
      setError("Choose five agents, or none.");
      setConflict(null);
      firstSlotRef.current?.focus();
      return;
    }
    const res = onSave(five, seen);
    if (!res.saved) {
      if (res.reason === "changed-elsewhere") {
        const fresh = readStoredFive(map);
        setConflict((prev) => nextVersionConflict(prev, fresh, sameWantedFive));
        setError(null);
      } else {
        setConflict(null);
        setError(res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "wanted"));
      }
      return;
    }
    setConflict(null);
    leavingRef.current = true;
    onSavedBack();
  };

  const handleSave = () => saveWith(seenFive);

  const handleSaveMine = () => {
    if (!conflict) return;
    setSeenFive(conflict.stored);
    saveWith(conflict.stored);
  };

  const handleClear = () => {
    setError(null);
    setConflict(null);
    setPicker(createFivePicker(null));
  };

  const heading = wantedFiveHeading(map);
  const title = mapName(map);
  const hasEmptySlot = picker.slots.some((s) => s === null);

  return (
    <Frame title={`${heading} · Our scrims · Opponent Scout`} kind="scrims" entry={entryId}>
      <Crumb items={[
        ["Our scrims", hrefOf({ scrims: { view: "maps" } })],
        [title, hrefOf({ scrims: { view: "map", map } })],
        ["The five we want", null],
      ]} />
      <Title>{heading}</Title>
      <p className="lead">{fiveSourceLine(null, "manual", hasEmptySlot)}</p>

      {error ? <div className="scrim-banner scrim-banner--error" role="alert">{error}</div> : null}
      {conflict ? (
        <div className="scrim-conflict" role="alert">
          <p>
            <strong>
              {conflict.again
                ? `The five we want on ${title} was changed once more in another tab.`
                : `The five we want on ${title} was changed in another tab.`}
            </strong>
          </p>
          <p className="quiet">
            What is saved now: {conflict.stored ? conflict.stored.map(agentName).join(", ") : "none chosen"}.
          </p>
          <div className="scrim-conflict__actions">
            <button type="button" className="btn btn--light" onClick={handleSaveMine}>Save mine</button>
            <button type="button" className="why" onClick={onCancel}>Keep that one</button>
          </div>
        </div>
      ) : null}

      <div className="scrim-wanted-editor">
        <FivePicker
          state={picker}
          onSelectSlot={(slot) => setPicker((p) => selectFiveSlot(p, slot))}
          onPickAgent={(agent) => { setError(null); setPicker((p) => pickFiveAgent(p, agent)); }}
          assets={assets}
          firstSlotRef={firstSlotRef}
        />

        <div className="scrim-actions">
          <button type="button" className="btn" onClick={handleSave}>Save</button>
          <button type="button" className="btn btn--light" onClick={handleClear}>Clear</button>
          <button type="button" className="why" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </Frame>
  );
}
