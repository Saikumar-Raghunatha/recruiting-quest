// Verifies Step 9 response validation and rule-based fallback.

import { OpenAICompatibleProvider } from '@/ai/openaiCompatible';
import { parsePersonalizeOutput } from '@/ai/parse';
import { getMissionCopy } from '@/game/missionCopy';
import { getMissionTemplate } from '@/game/catalog';
import { recommend } from '@/game/engine';
import type { UserStats } from '@/game/stats';

const mission = { id: 'm_91', title: 'Résumé Rebuild', tip: 'Lead with a metric.' };

it('T10 removes surrounding prose and Markdown fences', () => {
  expect(parsePersonalizeOutput(
    `Sure! \`\`\`json\n${JSON.stringify({ missions: [mission] })}\n\`\`\``,
    [mission.id],
  )).toEqual({ missions: [mission] });
});

it('T11 rejects a reply with only an unknown mission ID', () => {
  expect(() => parsePersonalizeOutput(JSON.stringify({ missions: [mission] }), ['other'])).toThrow();
});

it('accepts valid entries, trims text, and allows missing IDs', () => {
  const raw = JSON.stringify({ missions: [{ id: mission.id, title: 'x'.repeat(61), tip: 'y'.repeat(161) }] });
  expect(parsePersonalizeOutput(raw, [mission.id, 'missing'])).toEqual({
    missions: [{ id: mission.id, title: 'x'.repeat(60), tip: 'y'.repeat(160) }],
  });
});

it('rejects garbage and blank copy', () => {
  expect(() => parsePersonalizeOutput('not JSON', [mission.id])).toThrow();
  expect(() => parsePersonalizeOutput(JSON.stringify({ missions: [{ ...mission, tip: ' ' }] }), [mission.id])).toThrow();
});

it('rejects a mixed reply and keeps every selected recommendation on its built-in copy', async () => {
  const stats: UserStats = {
    targetRole: 'Data Analyst', currentStage: 3, daysToTarget: 47, weeklyHours: 8,
    totalApplications: 18, responses: 1, responseRate: 1 / 18,
    applicationsThisWeek: 5, interviews: 0, offers: 0, coffeeChats: 4,
  };
  const now = new Date('2026-06-15T12:00:00');
  const selected = recommend(stats, [], now);
  const missions = selected.map(({ templateKey, reason }, index) => {
    const template = getMissionTemplate(templateKey)!;
    return {
      id: `rec-${index}`, templateKey, reason, title: template.title,
      description: template.description, aiTitle: null, aiTip: null,
    };
  });
  const provider = new OpenAICompatibleProvider('gemini', 'https://example.test/v1', 'test-model', 'test-key', 8000);
  const mixedReply = JSON.stringify({
    missions: [...missions.map(({ id }) => ({ ...mission, id })), { ...mission, id: 'unknown' }],
  });
  const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({ choices: [{ message: { content: mixedReply } }] }),
  } as Response);
  try {
    await expect(provider.personalize({
      targetRole: stats.targetRole, currentStage: stats.currentStage,
      daysToTarget: stats.daysToTarget, weeklyHours: stats.weeklyHours,
      stats: { totalApplications: 18, responseRatePct: 6, interviews: 0, offers: 0, coffeeChats: 4 },
      missions: missions.map(({ id, templateKey, reason, title, description }) => ({
        id, templateKey, reason, title, description,
      })),
    })).rejects.toThrow(/unknown mission ID/i);
    expect(missions.map(({ templateKey }) => templateKey)).toEqual(['REC_REWORK_RESUME', 'REC_GET_REFERRALS']);
    expect(recommend(stats, [], now)).toEqual(selected);
    const copies = missions.map((item) => getMissionCopy(item, true, stats.targetRole));
    expect(copies.map(({ title }) => title)).toEqual(missions.map(({ title }) => title));
    expect(copies[0].tip).toMatch(/dashboard/);
    expect(copies[1].tip).toBe(getMissionTemplate('REC_GET_REFERRALS')!.builtInTip);
  } finally {
    fetchSpy.mockRestore();
  }
});

it('reports a rejected API key even when the provider uses HTTP 400', async () => {
  const provider = new OpenAICompatibleProvider('gemini', 'https://example.test/v1', 'test-model', 'test-key', 8000);
  const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: false,
    status: 400,
    text: async () => JSON.stringify({ error: { details: [{ reason: 'API_KEY_INVALID' }] } }),
  } as Response);
  try {
    await expect(provider.personalize({
      targetRole: 'Data Analyst', currentStage: 1, daysToTarget: 47, weeklyHours: 8,
      stats: { totalApplications: 0, responseRatePct: 0, interviews: 0, offers: 0, coffeeChats: 0 },
      missions: [{ id: mission.id, templateKey: 'S1_RESUME', title: 'Share your résumé', description: 'Share a link.' }],
    })).rejects.toMatchObject({ status: 400, keyRejected: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  } finally {
    fetchSpy.mockRestore();
  }
});
