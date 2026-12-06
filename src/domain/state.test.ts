import { describe, expect, it } from "vitest";
import { createInitialState, reduceAppState } from "./state.ts";

describe("reduceAppState", () => {
  it("prevents playing when script is empty and resets playback on empty edit", () => {
    const empty = reduceAppState(createInitialState(""), { type: "PLAY" });
    expect(empty.playback.kind).toBe("idle");

    let state = reduceAppState(createInitialState("Hello world"), { type: "PLAY" });
    expect(state.playback.kind).toBe("playing");

    state = reduceAppState(state, { type: "SET_SCRIPT", script: "   " });
    expect(state.cues).toHaveLength(0);
    expect(state.playback.kind).toBe("idle");
  });

  it("wraps TICK across cues and pauses on SEEK", () => {
    let state = createInitialState("One two");
    state = reduceAppState(state, { type: "PLAY" });
    state = reduceAppState(state, { type: "TICK" });
    expect(state.currentCueIndex).toBe(1);
    state = reduceAppState(state, { type: "TICK" });
    expect(state.currentCueIndex).toBe(0);

    state = reduceAppState(state, { type: "SEEK", cueIndex: 1 });
    expect(state.currentCueIndex).toBe(1);
    expect(state.playback.kind).toBe("paused");
  });

  it("blocks playback while encoding and ignores duplicate EXPORT_START", () => {
    let state = reduceAppState(createInitialState("One two"), { type: "PLAY" });
    state = reduceAppState(state, {
      type: "EXPORT_START",
      format: "gif",
      totalCues: 2,
    });
    expect(state.playback.kind).toBe("paused");
    expect(state.exportState.kind).toBe("encoding");

    const blockedPlay = reduceAppState(state, { type: "PLAY" });
    expect(blockedPlay.playback.kind).toBe("paused");

    const ignoredStart = reduceAppState(state, {
      type: "EXPORT_START",
      format: "mp4",
      totalCues: 2,
    });
    expect(ignoredStart.exportState).toEqual(state.exportState);
  });

  it("clamps WPM updates at the boundary", () => {
    const low = reduceAppState(createInitialState("One"), {
      type: "UPDATE_SETTINGS",
      patch: { wpm: 10 },
    });
    expect(low.settings.wpm).toBe(60);

    const high = reduceAppState(createInitialState("One"), {
      type: "UPDATE_SETTINGS",
      patch: { wpm: 2000 },
    });
    expect(high.settings.wpm).toBe(900);
  });

  it("defaults focal highlight off, Ink palette, Georgia serif, and updates/resets cadenceConfig", () => {
    let state = createInitialState("Wait, now.");
    expect(state.settings.orpEnabled).toBe(false);
    expect(state.settings.themePreset).toBe("ink");
    expect(state.settings.fontId).toBe("serif");
    expect(state.settings.cadenceConfig.sentenceHold).toBe(1.55);
    expect(state.cues).toHaveLength(4); // Wait, + clause pause + now. + sentence pause

    state = reduceAppState(state, {
      type: "UPDATE_CADENCE_CONFIG",
      patch: { clauseGap: 0 },
    });
    expect(state.cues).toHaveLength(3); // omits clause pause cue when clauseGap is 0

    state = reduceAppState(state, { type: "RESET_CADENCE_CONFIG" });
    expect(state.cues).toHaveLength(4);
    expect(state.settings.cadenceConfig.clauseGap).toBe(0.4);
    expect(state.settings.cadenceConfig.paragraphGap).toBe(1.6);
  });
});
