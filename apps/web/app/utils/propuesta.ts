import type { Tone } from "~/components/ui/UiStatusBadge.vue";

/** Tone of a consulta's state (labels come from `propuesta.consultaStates.*`). */
export const consultaTone = (state: string): Tone =>
  (
    ({
      pending: "warning",
      accepted: "info",
      selected: "success",
      denied: "danger",
      withdrawn: "neutral",
      closed: "neutral",
    }) as Record<string, Tone>
  )[state] ?? "neutral";
