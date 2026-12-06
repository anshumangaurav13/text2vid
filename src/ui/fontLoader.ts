export interface LoadedCustomFont {
  readonly family: string;
  readonly label: string;
}

export async function loadCustomFontFile(file: File): Promise<LoadedCustomFont> {
  const familyName = `UserFont_${Date.now()}`;
  const buffer = await file.arrayBuffer();
  const face = new FontFace(familyName, buffer);
  await face.load();
  document.fonts.add(face);
  const label = file.name.replace(/\.[^.]+$/, "");
  return {
    family: `"${familyName}", sans-serif`,
    label: label.slice(0, 24),
  };
}
