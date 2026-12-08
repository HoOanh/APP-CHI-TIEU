export const DEFAULT_GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite' },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
] as const;

export interface AiPreferences {
  fallbackToSystem: boolean;
  systemModels: string[];
}

export const DEFAULT_AI_PREFERENCES: AiPreferences = {
  fallbackToSystem: true,
  systemModels: DEFAULT_GEMINI_MODELS.map((model) => model.id),
};
