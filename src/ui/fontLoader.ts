export interface LoadedCustomFont {
  readonly family: string;
  readonly label: string;
  readonly buffer: ArrayBuffer;
}

let sampleFontPromise: Promise<ArrayBuffer | null> | null = null;

export async function ensureSampleFontLoaded(): Promise<ArrayBuffer | null> {
  if (!sampleFontPromise) {
    sampleFontPromise = (async () => {
      try {
        const url = `${import.meta.env.BASE_URL}samplefont.ttf`;
        const response = await fetch(url);
        if (!response.ok) {
          return null;
        }
        const buffer = await response.arrayBuffer();
        const face = new FontFace("Text2VidSample", buffer.slice(0));
        await face.load();
        document.fonts.add(face);
        return buffer;
      } catch {
        return null;
      }
    })();
  }
  return sampleFontPromise;
}

export async function loadCustomFontFile(file: File): Promise<LoadedCustomFont> {
  const familyName = `UserFont_${Date.now()}`;
  const buffer = await file.arrayBuffer();
  const face = new FontFace(familyName, buffer.slice(0));
  await face.load();
  document.fonts.add(face);
  const label = file.name.replace(/\.[^.]+$/, "");
  return {
    family: `"${familyName}", sans-serif`,
    label: label.slice(0, 24),
    buffer,
  };
}
