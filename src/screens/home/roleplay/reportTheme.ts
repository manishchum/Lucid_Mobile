import { rp } from "./theme";

export const PASS_MARK = 60;

export type Tone = {
  color: string; // text / stroke on white (>= 4.5:1)
  tint: string; // soft background
  glow: string; // radial glow behind charts
  label: string;
};

/**
 * Score-adaptive colour: green when strong, indigo when good, amber when fair, red when weak.
 * The number is always printed next to the colour, so colour is never the only signal.
 */
export const scoreTone = (score: number): Tone => {
  if (score >= 80) return { color: "#047857", tint: "#ECFDF5", glow: "#34D399", label: "Strong" };
  if (score >= PASS_MARK) return { color: rp.color.primary, tint: rp.color.primaryTint, glow: "#818CF8", label: "Good" };
  if (score >= 40) return { color: "#B45309", tint: "#FFFBEB", glow: "#FBBF24", label: "Fair" };
  return { color: "#B91C1C", tint: "#FEF2F2", glow: "#F87171", label: "Needs work" };
};

export const formatDuration = (sec?: number | null): string | null => {
  const s = Math.round(sec || 0);
  if (s <= 0) return null;
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

export const formatDate = (iso?: string | null, withTime = false): string => {
  if (!iso) return "Recent";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "Recent";
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  if (!withTime) return date;
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${date} · ${time}`;
};

export type ParamScore = { name: string; score: number; feedback: string };

export const parseParams = (raw: any): ParamScore[] => {
  const out: ParamScore[] = [];
  if (Array.isArray(raw)) {
    raw.forEach((p) => out.push({ name: p?.name || "Skill", score: Number(p?.score) || 0, feedback: p?.feedback || "" }));
  } else if (raw && typeof raw === "object") {
    Object.keys(raw).forEach((k) => {
      const item = raw[k] || {};
      out.push({ name: item.name || k, score: Number(item.score) || 0, feedback: item.feedback || "" });
    });
  }
  return out;
};
