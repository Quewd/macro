import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Eric (12-19): "Yap on every chat I was on with people ... it'd have to be
// an option everywhere". A composer that builds dictation without
// `allowTouch: true` loses the mic and the Yap wave on phones, as DMs and
// channels once did. Every composer in this list must offer both.
const SRC = join(__dirname, '../..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === 'node_modules' ? [] : sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

// A call and its options: up to the statement's end.
const CALL = /(?<!function )createComposerDictation\(([\s\S]*?)\);/g;

describe('every composer offers the mic and Yap on phones', () => {
  const calls = sources(SRC).flatMap((path) =>
    [...readFileSync(path, 'utf8').matchAll(CALL)].map((m) => ({
      file: relative(SRC, path),
      options: m[1] ?? '',
    }))
  );

  it('finds the composers (DMs and channels, iQ, agents, AI chat)', () => {
    expect(calls.map((call) => call.file).sort()).toEqual([
      'features/agents-view/components/ChatComposer.tsx',
      'features/block-agent/ui/AgentInput.tsx',
      'features/channel/Input/ChannelInput.tsx',
      'lib/core/component/AI/component/input/ChatInput.tsx',
    ]);
  });

  it.each(calls)('$file allows touch', ({ options }) => {
    expect(options).toMatch(/allowTouch:\s*true/);
  });
});
