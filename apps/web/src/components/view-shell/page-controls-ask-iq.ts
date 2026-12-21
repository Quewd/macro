/**
 * What iQ is told, privately, when Ask iQ is picked from a page's view-options
 * menu (as Assets' menu tells it about the folder). Sent to the agent, so
 * English, not translated.
 */
export const ASK_IQ_INSTRUCTIONS = {
  tasks:
    'The user opened this agent session from their Quew task list. Help them find, summarize, plan or organize their tasks.',
  projects:
    'The user opened this agent session from their projects list. Help them find, summarize, plan or organize their projects.',
  routines:
    'The user opened this agent session from their routines list. Help them find, explain, plan or organize their routines.',
  companies:
    'The user opened this agent session from their companies and people list. Help them find, summarize or organize companies and contacts.',
  passwords:
    'The user opened this agent session from their password vault. Help them organize their vault items. Never ask for or repeat a password.',
  bookings:
    'The user opened this agent session from their bookings and scheduling. Help them find, summarize or plan their bookings.',
  calls:
    'The user opened this agent session from their Qonnect calls list. Help them find, summarize or follow up on calls.',
  reviews:
    'The user opened this agent session from their reviews list. Help them find, summarize or prioritize reviews.',
  email:
    'The user opened this agent session from their mail. Help them find, summarize, triage or reply to email.',
  time:
    'The user opened this agent session from their time tracking. Help them summarize or plan their time.',
  activity:
    'The user opened this agent session from their sales activity list. Help them find, summarize or plan activities.',
  assets:
    'The user opened this agent session from Quewd Drive. Help them discuss, search, summarize, or organize the files and folders in the area they were viewing.',
} as const;
