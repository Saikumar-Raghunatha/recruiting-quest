// Calls an OpenAI-compatible chat-completions endpoint and validates its mission copy.

import { parsePersonalizeOutput } from './parse';
import type { AIProvider, PersonalizeInput, PersonalizeOutput } from './types';

const SYSTEM_MESSAGE = `You are a supportive recruiting coach inside a gamified job-search app for graduate students.
You rewrite mission titles and give one practical tip per mission.
Rules:
- Keep each mission's meaning and target number exactly the same.
- title: max 60 characters, energetic, game-like, no emojis.
- tip: max 160 characters, specific and actionable for the user's target role.
- Use the role from targetRole. Only suggest tools when they are relevant to the mission and that role.
- If targetRole is "Other" or empty, use the job description as the user's guide and keep advice applicable across roles.
- Use the user's numbers when helpful (e.g. response rate).
- Reply with ONLY valid JSON matching the schema. No markdown, no extra text.
Schema: {"missions":[{"id":"string","title":"string","tip":"string"}]}
Return exactly one entry for every input mission id, using the same ids.`;

export class AIRequestError extends Error {
  constructor(public readonly status: number, public readonly keyRejected: boolean) {
    super(`AI request failed (HTTP ${status}).`);
  }
}

export class OpenAICompatibleProvider implements AIProvider {
  constructor(
    public readonly name: Exclude<AIProvider['name'], 'none'>,
    private readonly baseUrl: string,
    private readonly model: string,
    private readonly apiKey: string,
    private readonly timeoutMs: number,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async personalize(input: PersonalizeInput): Promise<PersonalizeOutput> {
    if (!this.isConfigured() || !this.baseUrl || !this.model) {
      throw new Error('AI provider configuration is incomplete.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const body = {
      model: this.model,
      messages: [
        { role: 'system', content: SYSTEM_MESSAGE },
        { role: 'user', content: JSON.stringify(input) },
      ],
      temperature: 0.7,
      max_tokens: 600,
    };

    const send = (jsonMode: boolean) => fetch(`${this.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(jsonMode ? { ...body, response_format: { type: 'json_object' } } : body),
      signal: controller.signal,
    });

    try {
      let response = await send(true);
      let badRequest = response.status === 400 ? await response.text() : '';
      if (/response[_\s]?format|\bjson[_\s-]?mode\b|\bjson_object\b/i.test(badRequest)) {
        response = await send(false);
        badRequest = response.status === 400 ? await response.text() : '';
      }
      if (!response.ok) {
        const keyRejected = response.status === 401 || response.status === 403
          || /\b(?:api_key_invalid|invalid_api_key)\b/i.test(badRequest);
        throw new AIRequestError(response.status, keyRejected);
      }

      const reply: { choices?: { message?: { content?: unknown } }[] } | null = await response.json();
      const content = reply?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new Error('AI response did not contain text.');
      return parsePersonalizeOutput(content, input.missions.map(({ id }) => id));
    } finally {
      clearTimeout(timer);
    }
  }
}
