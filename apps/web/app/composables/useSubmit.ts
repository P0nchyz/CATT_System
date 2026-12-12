import type { ApiRequestError } from "~/utils/api-error";

/**
 * Pending/error state for one form or action. `run` swallows `ApiRequestError`s (they end
 * up in `error`, `message` and `fieldErrors`) and returns `undefined` on failure.
 */
export function useSubmit() {
  const { t, te } = useI18n();
  const pending = ref(false);
  const error = ref<ApiRequestError | null>(null);

  const message = computed(() => {
    const e = error.value;
    if (!e) return null;
    const detailKey = `errors.detail.${e.problem.detail}`;
    if (e.problem.detail && te(detailKey)) return t(detailKey);
    const key = `errors.${e.code}`;
    return te(key) ? t(key, { seconds: e.problem.retryAfterSeconds ?? 0 }) : e.problem.title;
  });
  const fieldErrors = computed(() => error.value?.fieldErrors ?? {});

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    pending.value = true;
    error.value = null;
    try {
      return await fn();
    } catch (e) {
      if (!isApiRequestError(e)) throw e;
      error.value = e;
    } finally {
      pending.value = false;
    }
  }

  return { pending, error, message, fieldErrors, run };
}
