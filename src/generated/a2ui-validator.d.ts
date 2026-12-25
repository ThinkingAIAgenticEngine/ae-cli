export declare function parseInteractiveView(input: unknown): { ok: true; view: { schemaVersion: number }; warnings?: string[] } | { ok: false; reason: string; issues?: { path: string; code: string; message: string }[] };
export declare function conflictingLocalFilterId(controls: unknown, bindings?: readonly { controlId: string }[]): string | undefined;
export declare function getInteractiveViewMaxBytes(): number;
export declare function getInteractiveViewMaxRows(): number;
export declare function getInteractiveFilterMaxOptions(): number;
export declare function reduceUiStreamLines(jsonlBody: string, options?: { closed?: boolean }): { hasOps: boolean; invalidLineCount: number; viewId: string; revision: number; done: boolean; rawDefinition: Record<string, unknown>; expectedSlots: Record<string, number> };
export declare function finalizeStreamedDefinition(jsonlBody: string): { ok: true; viewId: string; revision: number; done: boolean; definition: Record<string, unknown> } | { ok: false; reason: string };
export declare function extractLatestUiStreamFence(text: string, isRunning?: boolean): { body: string; closed: boolean; safeText: string } | null;
