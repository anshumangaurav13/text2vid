import { describe, expect, it } from "vitest";
import { createInitialState, reduceAppState } from "./state.ts";

describe("reduceAppState", () => {
  it("prevents playing when script is empty and resets playback on empty edit", () => {
    const empty = reduceAppState(createInitialState(""), { type: "PLAY" });
    expect(empty.playback.kind).toBe("idle");

    let state = reduceAppState(createInitialState("Hello world"), { type: "PLAY" });
    expect(state.playback.kind).toBe("playing");

    state = reduceAppState(state, { type: "SET_SCRIPT", script: "   " });
    expect(state.totalFrames).toBe(0);
    expect(state.playback.kind).toBe("idle");
  });

  it("wraps TICK across frames and pauses on SEEK", () => {
    let state = createInitialState("One two");
    state = reduceAppState(state, { type: "PLAY" });
    state = reduceAppState(state, { type: "TICK" });
    expect(state.currentFrame).toBe(1);
    state = reduceAppState(state, { type: "TICK" });
    expect(state.currentFrame).toBe(0);

    state = reduceAppState(state, { type: "SEEK", frame: 1 });
    expect(state.currentFrame).toBe(1);
    expect(state.playback.kind).toBe("paused");
  });

  it("blocks playback while encoding and ignores duplicate EXPORT_START", () => {
    let state = reduceAppState(createInitialState("One two"), { type: "PLAY" });
    state = reduceAppState(state, {
      type: "EXPORT_START",
      format: "gif",
      totalFrames: 2,
    });
    expect(state.playback.kind).toBe("paused");
    expect(state.exportState.kind).toBe("encoding");

    const blockedPlay = reduceAppState(state, { type: "PLAY" });
    expect(blockedPlay.playback.kind).toBe("paused");

    const ignoredStart = reduceAppState(state, {
      type: "EXPORT_START",
      format: "mp4",
      totalFrames: 2,
    });
    expect(ignoredStart.exportState).toEqual(state.exportState);
  });

  it("clamps FPS updates at the boundary", () => {
    const low = reduceAppState(createInitialState("One"), {
      type: "UPDATE_SETTINGS",
      patch: { fps: -5 },
    });
    expect(low.settings.fps).toBe(1);

    const high = reduceAppState(createInitialState("One"), {
      type: "UPDATE_SETTINGS",
      patch: { fps: 99 },
    });
    expect(high.settings.fps).toBe(30);
  });
});
