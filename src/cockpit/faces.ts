/** Pictures of the people on the radio, cut from the drawings in images/characters by scripts/make-faces.py. */
const files = import.meta.glob<string>('../assets/faces/*.webp', { eager: true, query: '?url', import: 'default' });
const faces = new Map<string, HTMLImageElement>();

/** Start loading them, so that a face is there when its owner first calls. */
export function loadFaces(): void {
  for (const [path, url] of Object.entries(files)) {
    const image = new Image();
    image.src = url;
    faces.set(path.replace(/^.*\/|\.webp$/g, ''), image);
  }
}

/** The picture, or null until it has loaded. */
export function faceOf(name: string): HTMLImageElement | null {
  const image = faces.get(name);
  return image?.complete && image.naturalWidth ? image : null;
}
