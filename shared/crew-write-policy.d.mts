export const crewWriteFamilies: Record<string, { menu: string; table: string; key: string; attachment?: string }>;
export const crewWriteMenus: string[];
export const crewSingletons: Record<string, string>;
export function vesselClassified(roleType: unknown, masterType: unknown): boolean;
export function crewReadOnlyRequest(method: string, path: string): boolean;
