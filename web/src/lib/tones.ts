export type ToneStyle = {
  background: string;
  border: string;
  text: string;
};

const TONES: ToneStyle[] = [
  { background: "#fde68a", border: "#d99a1f", text: "#5b3d05" },
  { background: "#bfdbfe", border: "#3b82f6", text: "#123a6b" },
  { background: "#bbf7d0", border: "#22a05a", text: "#064e2a" },
  { background: "#fbcfe8", border: "#db2777", text: "#5e1136" },
  { background: "#ddd6fe", border: "#7c3aed", text: "#341a78" },
  { background: "#fed7aa", border: "#ea7317", text: "#5e2a04" },
];

export function highlightTone(index: number): ToneStyle {
  return TONES[index % TONES.length];
}
