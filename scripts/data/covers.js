// Keys are persisted. Order matches the six panels in book-jackets.svg.
export const coverPresets = [
  { id: "orbit", name: "วงโคจร" },
  { id: "tide", name: "เกลียวคลื่น" },
  { id: "bloom", name: "ผลิบาน" },
  { id: "ridge", name: "ทิวเขา" },
  { id: "sprig", name: "กิ่งใบ" },
  { id: "moon", name: "จันทร์เสี้ยว" },
];

export function isPresetCover(value) {
  return coverPresets.some(preset => preset.id === value);
}

export function coverIndex(cover, position) {
  const index = coverPresets.findIndex(preset => preset.id === cover);
  return index < 0 ? Math.max(0, position) % coverPresets.length : index;
}

// Only accept the raster format emitted by the cropper, including in backups.
// In particular, don't resolve URLs or record IDs supplied in imported projects.
export function isCoverPhoto(value) {
  return typeof value === "string" && value.length <= 330000 &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value);
}
