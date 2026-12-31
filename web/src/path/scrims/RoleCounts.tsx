import { countRoles } from "./agents";

export function RoleCounts({ slots }: { slots: readonly (string | null)[] }) {
  const counts = countRoles(slots);
  return <p className="scrim-roles" aria-live="polite">
    {(["Duelist", "Initiator", "Controller", "Sentinel"] as const).map(role =>
      <span key={role}><b>{counts[role]}</b> {role}{counts[role] === 1 ? "" : "s"}</span>)}
    {counts.unknown > 0 && <span>{counts.unknown} unknown</span>}
  </p>;
}
