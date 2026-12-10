import { createRoot } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import {
  registerHomeNewChat,
  runHomeNewChat,
} from '../home/primitives/home-new-chat';
import { groupRecentCreateMenuItems } from './core/create-menu-details';
import { createNewChatCommand } from './create-new-chat-command';
import type { CreatableBlock } from './types';

const item = (label: string): CreatableBlock => ({
  id: label,
  label,
  blockName: 'md',
  description: label,
  keyDownHandler: () => true,
});

const newChat = () => createNewChatCommand({ open: vi.fn(), close: vi.fn() });

describe('the create panel’s New chat', () => {
  it('is the first option, with or without recent choices', () => {
    const chat = newChat();
    const items = [item('Document'), item('Email'), chat, item('Task')];
    for (const recent of [[], [items[1]]]) {
      const [first] = groupRecentCreateMenuItems(items, recent);
      expect(first?.items[0]).toBe(chat);
    }
    expect(
      groupRecentCreateMenuItems(items, [])
        .flatMap((section) => section.items)
        .filter((entry) => entry === chat)
    ).toHaveLength(1);
  });

  it('closes the panel and starts a new chat thread here', () => {
    const calls: string[] = [];
    const command = createNewChatCommand({
      open: (newSplit) => calls.push(`open:${newSplit}`),
      close: () => calls.push('close'),
    });
    expect(command.keyDownHandler?.(new KeyboardEvent('keydown'))).toBe(true);
    expect(calls).toEqual(['close', 'open:false']);
  });

  it('starts it in Home when Home is the active split', () => {
    const startNewChat = vi.fn();
    createRoot((dispose) => {
      registerHomeNewChat('home-split', startNewChat);
      expect(runHomeNewChat('other-split')).toBe(false);
      expect(runHomeNewChat('home-split')).toBe(true);
      expect(startNewChat).toHaveBeenCalledOnce();
      dispose();
    });
    expect(runHomeNewChat('home-split')).toBe(false);
  });
});
