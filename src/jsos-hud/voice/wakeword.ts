/**
 * Wake-word entry used by the original JSOS HUD.
 * The openWakeWord ONNX models are CC-BY-NC-SA-4.0 and are not redistributed here.
 * The HUD still boots; turning the wake word on reports that the models are unavailable.
 */
export interface WakeListener {
  stop(): void;
}

export async function listenForWakeWord(
  _onWake: () => void,
  _onScore?: (score: number) => void,
  _onLevel?: (level: number) => void,
  _signal?: AbortSignal,
): Promise<WakeListener> {
  throw new Error('Wake-word models are not bundled');
}
