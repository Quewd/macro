import { CODEX_BOT_NAME, isCodexBotId } from '@core/constant/codexAgent';
import { CURSOR_BOT_NAME, isCursorBotId } from '@core/constant/cursorAgent';
import { isQuewdAgentId, MACRO_AGENT_NAME } from '@core/constant/quewdAgent';
import { isQuewdCoderId, QUEWD_CODER_NAME } from '@core/constant/quewdCoder';
import { isQuewdNewId } from '@core/constant/quewdNew';
import { isQuewdSystemId, QUEWD_SYSTEM_NAME } from '@core/constant/quewdSystem';

/**
 * Display name for a first-party bot (bare UUID or `bot|<uuid>`), resolved
 * from constants so it never waits on the bots list. Undefined for team bots.
 */
export function firstPartyBotName(id: string): string | undefined {
  // Both Quewd bots present as "Quewd": the chat reply and the agent session
  // are the same persona to a reader, only a different id on the wire.
  if (isQuewdAgentId(id) || isQuewdNewId(id)) return MACRO_AGENT_NAME;
  if (isQuewdCoderId(id)) return QUEWD_CODER_NAME;
  if (isCodexBotId(id)) return CODEX_BOT_NAME;
  if (isCursorBotId(id)) return CURSOR_BOT_NAME;
  if (isQuewdSystemId(id)) return QUEWD_SYSTEM_NAME;
  return undefined;
}
