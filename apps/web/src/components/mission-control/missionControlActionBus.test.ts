import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  dispatchMissionControlAction,
  subscribeMissionControlAction,
} from "./missionControlActionBus";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("missionControlActionBus", () => {
  it("dispatches typed actions and stops after unsubscribe", () => {
    vi.stubGlobal("window", new EventTarget());
    const listener = vi.fn();
    const unsubscribe = subscribeMissionControlAction(listener);

    dispatchMissionControlAction("open");
    dispatchMissionControlAction("toggle");

    expect(listener).toHaveBeenNthCalledWith(1, "open");
    expect(listener).toHaveBeenNthCalledWith(2, "toggle");

    unsubscribe();
    dispatchMissionControlAction("open");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("is safe when rendered without a window", () => {
    vi.stubGlobal("window", undefined);
    const listener = vi.fn();

    expect(() => dispatchMissionControlAction("open")).not.toThrow();
    expect(() => subscribeMissionControlAction(listener)()).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });
});
