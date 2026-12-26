// Loading, slow and failed screens for path.html.
import type { LoadView } from "../prep/loadState";
import { Frame } from "./Frame";
import { Title } from "./parts";

export function State({ view, retry, entryId }: { view: LoadView; retry: () => void; entryId: string }) {
  if (view.role === "alert") {
    return (
      <Frame title="Opponent Scout" kind="state" entry={entryId}>
        <div className="state" role="alert">
          <Title>{view.text}</Title>
          {view.detail ? <p className="lead">{view.detail}</p> : null}
          {view.retry ? (
            <button type="button" className="btn" onClick={retry}>
              Try again
            </button>
          ) : null}
        </div>
      </Frame>
    );
  }
  return (
    <Frame title="Opponent Scout" kind="state" entry={null}>
      <div className="state" role="status">
        <p className="quiet">{view.text}</p>
        {view.retry ? (
          <button type="button" className="btn" onClick={retry}>
            Try again
          </button>
        ) : null}
      </div>
    </Frame>
  );
}
