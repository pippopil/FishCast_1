import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type { AiTacticalBrief } from '../lib/types';

export const TacticalBriefPayloadSchema = z.object({
  water_body_name: z.string().min(1).max(160),
  water_body_type: z.string().min(1).max(40),
  species_id: z.string().min(1).max(60),
  species_name: z.string().min(1).max(80),
  target_depth_m: z.string().min(1).max(40),
  max_depth_m: z.number().min(0).max(200),
  avg_depth_m: z.number().min(0).max(200),
  thermocline_depth_m: z.number().min(0).max(100).nullable(),
  thermocline_note: z.string().min(1).max(320),
  windward_hint: z.string().min(1).max(320),
  prospective_zones: z.array(z.string().max(120)).max(6),
  air_temp_c: z.number().min(-60).max(60),
  water_temp_c: z.number().min(-5).max(45),
  pressure_mmhg: z.number().min(650).max(820),
  pressure_trend: z.string().max(30),
  wind_speed_ms: z.number().min(0).max(60),
  peak_f_index: z.number().min(0).max(100).nullable(),
  peak_hour: z.string().max(20).nullable(),
  regime: z.enum(['open_water', 'ice']),
  local_lure_advice: z.string().max(400),
});

export type TacticalBriefRequestPayload = z.infer<typeof TacticalBriefPayloadSchema>;

const GeminiTacticalBriefOutputSchema = z.object({
  summary: z.string().min(10).max(420),
  target_depth_m: z.string().min(2).max(50),
  thermocline_note: z.string().min(5).max(280),
  top_zones: z.array(z.string().min(3).max(160)).min(1).max(4),
  lure_tactic: z.string().min(8).max(340),
  weather_risk: z.string().min(8).max(280),
});

export function parseGeminiBriefJson(
  rawText: string,
  speciesId: string,
  speciesName: string
): AiTacticalBrief | null {
  try {
    const parsed = JSON.parse(rawText);
    const validated = GeminiTacticalBriefOutputSchema.safeParse(parsed);
    if (!validated.success) return null;
    return {
      source: 'gemini-ai',
      generated_at: new Date().toISOString(),
      species_id: speciesId,
      species_name: speciesName,
      ...validated.data,
    };
  } catch {
    return null;
  }
}

export async function generateTacticalBriefViaGemini(
  payload: TacticalBriefRequestPayload
): Promise<AiTacticalBrief | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length < 10) {
    return null;
  }

  const ai = new GoogleGenAI({ apiKey });
  const prompt = [
    'Ты — опытный гидролог и рыболов-тактик. Дай краткий, практичный разбор тактики ловли на русском языке строго на основе переданных данных без выдумок.',
    `Водоём: ${payload.water_body_name} (${payload.water_body_type}), макс. глубина ${payload.max_depth_m} м, средняя ${payload.avg_depth_m} м.`,
    `Целевая рыба: ${payload.species_name}. Режим: ${payload.regime === 'ice' ? 'подлёдная ловля' : 'открытая вода'}.`,
    `Целевой горизонт по батиметрии: ${payload.target_depth_m}. Термоклин: ${
      payload.thermocline_depth_m !== null ? `${payload.thermocline_depth_m} м` : 'отсутствует'
    } (${payload.thermocline_note}).`,
    `Перспективные точки дна: ${payload.prospective_zones.join('; ') || 'расчётные бровки'}.`,
    `Ветер: ${payload.wind_speed_ms} м/с (${payload.windward_hint}).`,
    `Погода: воздух ${payload.air_temp_c}°C, вода ${payload.water_temp_c}°C, давление ${payload.pressure_mmhg} мм рт. ст. (${payload.pressure_trend}).`,
    payload.peak_f_index !== null
      ? `Пик F-Индекса: ${payload.peak_f_index} в ${payload.peak_hour ?? 'ближайшее окно'}.`
      : '',
    `Базовая подсказка по снасти: ${payload.local_lure_advice}.`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create(
    {
      model: 'gemini-4-hydrogen',
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            target_depth_m: { type: 'string' },
            thermocline_note: { type: 'string' },
            top_zones: { type: 'array', items: { type: 'string' } },
            lure_tactic: { type: 'string' },
            weather_risk: { type: 'string' },
          },
          required: ['summary', 'target_depth_m', 'thermocline_note', 'top_zones', 'lure_tactic', 'weather_risk'],
        },
      },
    },
    {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    }
  );

  const outputs = (interaction as { outputs?: Array<{ type?: string; text?: string }> }).outputs ?? [];
  const textOutput = outputs.find((o) => o.type === 'text' || typeof o.text === 'string')?.text ?? '';
  if (!textOutput) return null;

  return parseGeminiBriefJson(textOutput, payload.species_id, payload.species_name);
}
