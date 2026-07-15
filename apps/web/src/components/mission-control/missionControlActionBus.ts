"use client";

/**
 * Typed window-event bus for opening Mission Control from app chrome outside
 * ChatView without coupling the sidebar to thread-scoped panel state.
 */
export type MissionControlAction = "open" | "toggle";

const EVENT_NAME = "t3code:mission-control-action";

export function dispatchMissionControlAction(action: MissionControlAction): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<MissionControlAction>(EVENT_NAME, { detail: action }));
}

export function subscribeMissionControlAction(
  listener: (action: MissionControlAction) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (detail === "open" || detail === "toggle") {
      listener(detail);
    }
  };
  window.addEventListener(EVENT_NAME, handler);
  return () => window.removeEventListener(EVENT_NAME, handler);
}
