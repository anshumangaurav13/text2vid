import type { RenderContext2D } from "../render/frameRenderer.ts";

export type CanvasLike = HTMLCanvasElement | OffscreenCanvas;
export type CanvasFactory = (width: number, height: number) => CanvasLike;

export const defaultDomCanvasFactory: CanvasFactory = (width, height) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

export const offscreenCanvasFactory: CanvasFactory = (width, height) =>
  new OffscreenCanvas(width, height);

export function acquireContext2D(
  canvas: CanvasLike,
  willReadFrequently = false,
): RenderContext2D {
  const ctx = canvas.getContext("2d", { willReadFrequently }) as RenderContext2D | null;
  if (!ctx) {
    throw new Error("Could not acquire 2D canvas context.");
  }
  return ctx;
}
