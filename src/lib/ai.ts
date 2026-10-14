// Takeoff automático com IA: envia a planta ao Claude (visão) e recebe ambientes,
// contagens de símbolos e uma cota para calibrar a escala.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { normalizeImage } from './importPlans';
import type { Point, Settings } from './types';

export const DEFAULT_MODEL = 'claude-opus-5-5';

/** Lado máximo enviado à IA: imagens maiores seriam reduzidas pela API e as coordenadas não bateriam. */
const AI_MAX_SIDE = 1568;

const PointSchema = z.object({ x: z.number(), y: z.number() });

const TakeoffSchema = z.object({
  scale: z
    .object({
      p1: PointSchema,
      p2: PointSchema,
      meters: z.number(),
      evidence: z.string(),
    })
    .nullable(),
  rooms: z.array(
    z.object({
      name: z.string(),
      polygon: z.array(PointSchema),
    }),
  ),
  counts: z.array(
    z.object({
      category: z.string(),
      points: z.array(PointSchema),
    }),
  ),
  notes: z.string(),
});

export type AiTakeoff = z.infer<typeof TakeoffSchema>;

const SYSTEM = `Você é um orçamentista de obras especialista em levantamento de quantitativos (takeoff) a partir de plantas baixas.
Você recebe a imagem de uma planta e devolve geometria em coordenadas de PIXEL dessa imagem (origem no canto superior esquerdo, x para a direita, y para baixo).

Tarefas:
1. scale: encontre uma cota legível (ex.: "3,50" ou "350") e devolva os dois pontos extremos da linha de cota (p1, p2) e o comprimento real em METROS. Prefira a cota mais longa e nítida. Se não houver cota confiável, devolva null.
2. rooms: para cada ambiente fechado (sala, quarto, cozinha, banheiro, varanda...), devolva o nome e o polígono pela face INTERNA das paredes, em ordem horária. Use quantos vértices forem necessários para seguir os cantos.
3. counts: conte símbolos e devolva um ponto no centro de cada ocorrência, agrupando por categoria (ex.: "Portas", "Janelas", "Tomadas", "Pontos de luz", "Vasos sanitários"). Inclua só categorias realmente visíveis.
4. notes: observações curtas em português (incertezas, partes ilegíveis).

Seja preciso nas coordenadas; o usuário vai revisar o resultado sobre a planta.`;

async function call<T>(settings: Settings, fn: (client: Anthropic) => Promise<T>): Promise<T> {
  const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true });
  try {
    return await fn(client);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error('Chave da API inválida.');
    if (err instanceof Anthropic.RateLimitError) throw new Error('Limite de uso da API atingido. Tente de novo em instantes.');
    if (err instanceof Anthropic.APIConnectionError) throw new Error('Sem conexão com a API da Anthropic.');
    if (err instanceof Anthropic.APIError) throw new Error(`Erro da API (${err.status}): ${err.message}`);
    throw err;
  }
}

export async function runAiTakeoff(imageUri: string, settings: Settings) {
  if (!settings.apiKey) throw new Error('Configure sua chave da API da Anthropic em Configurações.');
  const img = await normalizeImage(imageUri, AI_MAX_SIDE, 0.9);

  const response = await call(settings, (client) =>
    client.beta.messages.parse({
      model: settings.model || DEFAULT_MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high', format: betaZodOutputFormat(TakeoffSchema) },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.base64 } },
            {
              type: 'text',
              text: `A imagem tem ${img.width} x ${img.height} pixels. Faça o takeoff desta planta.`,
            },
          ],
        },
      ],
    }),
  );

  if (response.stop_reason === 'refusal') throw new Error('A IA recusou analisar esta imagem.');
  if (response.stop_reason === 'max_tokens') throw new Error('Resposta da IA incompleta. Tente uma planta menor ou recortada.');
  const result = response.parsed_output;
  if (!result) throw new Error('A IA não devolveu um resultado válido.');

  return { result, aiWidth: img.width, aiHeight: img.height };
}

/** Converte as coordenadas da imagem enviada à IA para as da planta salva. */
export function rescale(p: Point, factor: number): Point {
  return { x: p.x * factor, y: p.y * factor };
}

// ---------------------------------------------------------------------------
// Rotas de cabos: localizar equipamentos e eletrocalhas existentes na planta.

const LocateSchema = z.object({
  equipment: z.array(z.object({ tag: z.string(), x: z.number(), y: z.number() })),
  trays: z.array(z.object({ points: z.array(PointSchema) })),
  notes: z.string(),
});

const LOCATE_SYSTEM = `Você é um projetista elétrico/instrumentação que lê plantas (layouts) de instalações industriais e prediais.
Você recebe a imagem de uma planta e devolve posições em coordenadas de PIXEL dessa imagem (origem no canto superior esquerdo, x para a direita, y para baixo).

Tarefas:
1. equipment: para cada TAG da lista fornecida que aparecer na planta, devolva o TAG exatamente como na lista e o ponto no centro do símbolo do equipamento ao qual ele se refere (não o centro do texto, quando o símbolo estiver claro). Não invente posições para TAGs que não estão visíveis.
2. trays: se a planta mostrar eletrocalhas, leitos, perfilados ou bandejas de cabos (containment), devolva cada um como polilinha pelo eixo, só com trechos horizontais e verticais. Se não houver, devolva lista vazia.
3. notes: observações curtas em português.`;

export type AiLocate = z.infer<typeof LocateSchema>;

export async function runAiLocate(imageUri: string, settings: Settings, tags: string[]) {
  if (!settings.apiKey) throw new Error('Configure sua chave da API da Anthropic em Ajustes.');
  const img = await normalizeImage(imageUri, AI_MAX_SIDE, 0.9);
  const list = tags.slice(0, 300).join(', ');
  const response = await call(settings, (client) =>
    client.beta.messages.parse({
      model: settings.model || DEFAULT_MODEL,
      max_tokens: 16000,
      system: LOCATE_SYSTEM,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high', format: betaZodOutputFormat(LocateSchema) },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.base64 } },
            {
              type: 'text',
              text: `A imagem tem ${img.width} x ${img.height} pixels.\nTAGs procurados: ${list || '(nenhum: só detecte as eletrocalhas)'}`,
            },
          ],
        },
      ],
    }),
  );
  if (response.stop_reason === 'refusal') throw new Error('A IA recusou analisar esta imagem.');
  if (response.stop_reason === 'max_tokens') throw new Error('Resposta da IA incompleta.');
  const result = response.parsed_output;
  if (!result) throw new Error('A IA não devolveu um resultado válido.');
  return { result, aiWidth: img.width };
}
