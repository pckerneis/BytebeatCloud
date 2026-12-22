import { beforeEach, describe, expect, it, vi } from 'vitest';
import { convertMentionsToIds } from '../../src/utils/mentions';
import { validateUsername } from '../../src/utils/username-validator';

const { profiles } = vi.hoisted(() => ({ profiles: new Map<string, string>() }));

vi.mock('../../src/lib/supabaseClient', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: async (_column: string, usernames: string[]) => ({
          data: usernames
            .filter((username) => profiles.has(username))
            .map((username) => ({ id: profiles.get(username), username })),
        }),
      }),
    }),
  },
}));

const ID = '3f2b8c1e-0000-4000-8000-1234567890ab';
const OTHER_ID = '3f2b8c1e-0000-4000-8000-1234567890ac';

describe('convertMentionsToIds', () => {
  beforeEach(() => profiles.clear());

  it.each([
    'bob',
    'Bob42',
    'first.last',
    'a..b',
    '.bob',
    'first-last',
    '-bob-',
    '_first_last_',
    'A.b-c_9',
    'x'.repeat(32),
  ])('converts a mention of %s', async (username) => {
    expect(validateUsername(username)).toBe('');
    profiles.set(username, ID);

    expect(await convertMentionsToIds(`@${username}`)).toBe(`@[${ID}]`);
    expect(await convertMentionsToIds(`Hi @${username}, (@${username})!`)).toBe(
      `Hi @[${ID}], (@[${ID}])!`,
    );
    expect(await convertMentionsToIds(`By @${username}. Thanks @${username}...`)).toBe(
      `By @[${ID}]. Thanks @[${ID}]...`,
    );
  });

  it('does not mention the user whose name is the part before the dot', async () => {
    profiles.set('first', OTHER_ID);
    expect(await convertMentionsToIds('Hi @first.last')).toBe('Hi @first.last');

    profiles.set('first.last', ID);
    expect(await convertMentionsToIds('Hi @first.last and @first.')).toBe(
      `Hi @[${ID}] and @[${OTHER_ID}].`,
    );
  });

  it('leaves email addresses, unknown users and lone signs as they are', async () => {
    profiles.set('example.com', ID);
    const text = 'me@example.com, @nobody.here. @ @...';
    expect(await convertMentionsToIds(text)).toBe(text);
  });
});
