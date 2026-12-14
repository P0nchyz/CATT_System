import type { Tone } from "~/components/ui/UiStatusBadge.vue";

/**
 * How each state looks: the tone (see docs/design/components/status-badge.md). One map per
 * vocabulary; labels come from i18n (`<ns>.states.<state>`). Tone follows what the reader should
 * feel: neutral = inactive or closed, info = in progress or waiting, success = done or active,
 * warning = needs attention, danger = rejected or blocked.
 */
export const STATE_VOCABULARIES = {
  protocolo: {
    ns: "protocolo",
    tones: {
      draft: "neutral",
      format_check: "info",
      academy_approved: "info",
      sinodal_selection: "info",
      in_evaluation: "info",
      awaiting_dictamen: "info",
      restructuring: "warning",
      awaiting_start: "info",
      group_assigned: "info",
      tt_i: "success",
      tt_ii: "success",
      tt_r: "warning",
      closed: "neutral",
      canceled: "danger",
    },
  },
  grupo: { ns: "grupos", tones: { draft: "neutral", published: "success" } },
  periodo: { ns: "calendar", tones: { past: "neutral", current: "success", future: "info" } },
  propuesta: {
    ns: "propuesta",
    tones: { open: "success", in_development: "info", closed: "neutral", archived: "neutral" },
  },
  conversacion: { ns: "messages", tones: { open: "success", closed: "neutral" } },
} as const satisfies Record<string, { ns: string; tones: Record<string, Tone> }>;

export type StateVocabulary = keyof typeof STATE_VOCABULARIES;

export function stateTone(vocab: StateVocabulary, state: string): Tone {
  const tones: Record<string, Tone> = STATE_VOCABULARIES[vocab].tones;
  return tones[state] ?? "neutral";
}
