import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASK_MESSAGES,
  askCommand,
  formatAskReply,
  handleAskInteraction,
  type AskInteraction,
} from '../../src/ask/command';
import type { AskResult } from '../../src/search/ask';

const GUILD = '1422593925658579036';
const CHANNEL = '1570721649538502686';
const OTHER_CHANNEL = '1572348309509644289';

class FakeAskInteraction implements AskInteraction {
  commandName = 'ask';

  readonly replies: string[] = [];

  readonly deferred: Array<{ ephemeral?: boolean } | undefined> = [];

  guildId: string | null;

  channelId: string | null;

  readonly user = { id: 'user-1' };

  readonly options: { getString(name: string, required?: boolean): string | null };

  constructor(
    question: string,
    guildId: string | null = GUILD,
    channelId: string | null = CHANNEL,
  ) {
    this.guildId = guildId;
    this.channelId = channelId;
    this.options = {
      getString: () => question,
    };
  }

  isChatInputCommand(): boolean {
    return true;
  }

  async deferReply(options?: { ephemeral?: boolean }): Promise<unknown> {
    this.deferred.push(options);
    return undefined;
  }

  async editReply(options: { content: string }): Promise<unknown> {
    this.replies.push(options.content);
    return undefined;
  }
}

test('/ask is guild-only with a required question option', () => {
  const json = askCommand.toJSON();
  assert.equal(json.name, 'ask');
  assert.equal((json as { dm_permission?: boolean }).dm_permission, false);
  assert.equal(json.options?.length, 1);
  assert.equal(json.options?.[0]?.name, 'question');
  assert.equal(json.options?.[0]?.required, true);
});

test('/ask refuses foreign guilds and wrong channels', async () => {
  const foreign = new FakeAskInteraction('hello', '999');
  const foreignResult = await handleAskInteraction(foreign, {
    guildId: GUILD,
    askService: { ask: async () => ({ ok: false, message: 'x', reason: 'no-evidence' }) },
  });
  assert.equal(foreignResult, 'wrong-guild');
  assert.equal(foreign.replies[0], ASK_MESSAGES.wrongGuild);

  const wrongChannel = new FakeAskInteraction('hello', GUILD, OTHER_CHANNEL);
  const wrongChannelResult = await handleAskInteraction(wrongChannel, {
    guildId: GUILD,
    allowedChannelId: CHANNEL,
    askService: { ask: async () => ({ ok: false, message: 'x', reason: 'no-evidence' }) },
  });
  assert.equal(wrongChannelResult, 'wrong-channel');
  assert.equal(wrongChannel.replies[0], ASK_MESSAGES.wrongChannel);
});

test('/ask renders a concise answer without a link preview', async () => {
  const interaction = new FakeAskInteraction('what is the stack?');
  const result: AskResult = {
    ok: true,
    answer: 'TypeScript and discord.js.',
    sources: [
      {
        label: 'Ajiet-DevNation/pluto',
        url: 'https://github.com/Ajiet-DevNation/pluto',
        references: [],
      },
    ],
    chunks: [],
  };

  const outcome = await handleAskInteraction(interaction, {
    guildId: GUILD,
    allowedChannelId: CHANNEL,
    askService: { ask: async () => result },
  });

  assert.equal(outcome, 'answered');
  assert.match(interaction.replies[0], /TypeScript and discord\.js\./);
  assert.doesNotMatch(interaction.replies[0], /Source:|https?:\/\//);
});

test('formatAskReply keeps the source link when truncating', () => {
  const reply = formatAskReply('a'.repeat(2_500), [
    { label: 'source', url: 'https://example.com', references: [] },
  ]);
  assert.ok(reply.length <= 2_000);
  assert.match(reply, /\[source\]\(https:\/\/example\.com\)/);
});
