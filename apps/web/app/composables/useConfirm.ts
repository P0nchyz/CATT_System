export interface ConfirmOptions {
  title: string;
  /** The question or what will happen. */
  body?: string;
  confirmLabel: string;
  /** Delete, disable, leave: the button is red and Cancel has the initial focus. */
  destructive?: boolean;
  /** Things the person should know before saying yes (shown as a list). */
  consequences?: string[];
}

let answer: ((yes: boolean) => void) | null = null;

/**
 * Asks the person to confirm an action in a dialog (`ConfirmHost`, mounted in the layouts):
 * `if (!(await ask({ ... }))) return;`. Resolves `false` when cancelled or closed.
 */
export function useConfirm() {
  const current = useState<ConfirmOptions | null>("confirm", () => null);

  function ask(options: ConfirmOptions) {
    return new Promise<boolean>((resolve) => {
      answer?.(false);
      answer = resolve;
      current.value = options;
    });
  }
  function settle(yes: boolean) {
    const resolve = answer;
    answer = null;
    current.value = null;
    resolve?.(yes);
  }
  return { current, ask, settle };
}
