// Picker screen for "The five we want on <Map>" (?scrims=five&map=<map>).
import { useRef, useState } from "react";
import type { PrepAssets } from "../../prep/assets";
import { Frame } from "../Frame";
import { mapName } from "../names";
import { Crumb, Title } from "../parts";
import { hrefOf } from "../route";
import { createFivePicker, pickFiveAgent, selectFiveSlot, toFive, type FivePickerState } from "./form";
import type { Five, ScrimMap } from "./model";
import type { SaveResult } from "./store";
import { fiveSourceLine, reasonText, wantedFiveHeading } from "./words";
import { FivePicker } from "./FivePicker";

export function WantedFivePage({
  map,
  current,
  onSave,
  onSavedBack,
  onCancel,
  assets,
  entryId,
}: {
  map: ScrimMap;
  current: Five | null;
  onSave: (five: Five | null) => SaveResult<null>;
  onSavedBack: () => void;
  onCancel: () => void;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const [picker, setPicker] = useState<FivePickerState>(() => createFivePicker(current));
  const [error, setError] = useState<string | null>(null);
  const firstSlotRef = useRef<HTMLButtonElement>(null);

  const handleSave = () => {
    const five = toFive(picker.slots);
    if (!five) {
      setError("Choose five agents.");
      firstSlotRef.current?.focus();
      return;
    }
    const res = onSave(five);
    if (!res.saved) {
      setError(res.reason === "invalid" ? res.problem.message : reasonText(res.reason));
      return;
    }
    onSavedBack();
  };

  const handleClear = () => {
    const res = onSave(null);
    if (!res.saved) {
      setError(res.reason === "invalid" ? res.problem.message : reasonText(res.reason));
      return;
    }
    onSavedBack();
  };

  const heading = wantedFiveHeading(map);
  const title = mapName(map);
  const hasEmptySlot = picker.slots.some((s) => s === null);

  return (
    <Frame title={`${heading} — Our scrims — Opponent Scout`} kind="scrims" entry={entryId}>
      <Crumb items={[
        ["Our scrims", hrefOf({ scrims: { view: "maps" } })],
        [title, hrefOf({ scrims: { view: "map", map } })],
        ["The five we want", null],
      ]} />
      <Title>{heading}</Title>
      <p className="lead">{fiveSourceLine(null, "manual", hasEmptySlot)}</p>

      {error ? <div className="scrim-banner scrim-banner--error" role="alert">{error}</div> : null}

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
