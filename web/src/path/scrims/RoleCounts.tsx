import { countRoles, roles } from "./agents";

export function RoleCounts({ slots }: { slots: readonly (string | null)[] }) {
  const counts = countRoles(slots);
  return <div className="scrim-roles" aria-live="polite">
    {roles.map(role =>
      <span key={role}><b>{counts[role]}</b> {role}{counts[role] === 1 ? "" : "s"}</span>)}
    {counts.unknown > 0 && <span>{counts.unknown} unknown</span>}
  </div>;
}
