/** Serial requests with an optional latest pending request; closing suppresses late results. */
export interface RequestQueue<Input> {
  request: (input: Input, queueIfBusy?: boolean) => void;
  close: () => void;
  busy: () => boolean;
}
export function createRequestQueue<Input, Output>(
  run: (input: Input, signal: AbortSignal) => Promise<Output>,
  handlers: {
    value: (result: Output) => void;
    error: (error: Error) => void;
    start?: () => void;
    idle?: () => void;
  },
): RequestQueue<Input> {
  let closed = false;
  let controller: AbortController | undefined;
  let pending: { input: Input } | undefined;
  const request = (input: Input, queueIfBusy = true) => {
    if (closed) return;
    if (controller) {
      if (queueIfBusy) pending = { input };
      return;
    }
    const own = new AbortController();
    controller = own;
    handlers.start?.();
    void Promise.resolve().then(() => { own.signal.throwIfAborted(); return run(input, own.signal); }).then(
      (result) => { if (!closed && !own.signal.aborted) handlers.value(result); },
      (error: unknown) => {
        if (!closed && !own.signal.aborted) handlers.error(error instanceof Error ? error : new Error(String(error)));
      },
    ).finally(() => {
      if (controller === own) controller = undefined;
      if (closed) return;
      const next = pending;
      pending = undefined;
      if (next) request(next.input);
      else handlers.idle?.();
    });
  };
  return {
    request,
    close: () => {
      closed = true;
      pending = undefined;
      controller?.abort();
    },
    busy: () => controller !== undefined,
  };
}
