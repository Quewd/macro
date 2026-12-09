/**
 * Product introductions, based on the founder's README and product guides.
 * [[Quewd Routines]] renders as that product's linked mention, and *asterisks*
 * italicize a word.
 */
export const productIntroductions: Partial<Record<string, readonly string[]>> =
  {
    Workspace: [
      'Most startups end up paying for Slack, Linear, Notion, HubSpot, Superhuman, and Calendly and still spend half their week copying links between them.',
      'We built Quewd to replace those subscriptions with [[Quewd Mail]], [[Quewd Chat]], [[Quewd Docs]], [[Quewd Tasks]], [[Quewd CRM]], and [[Quewd Agents]] in one workspace so your software bill drops and your work actually stays connected.',
    ],
    'Company graph': [
      'A task almost never makes sense on its own because the real story is usually sitting in a customer email, a chat thread where someone debated the fix, or a spec doc.',
      'In Quewd every @mention links both ways across [[Quewd Mail]], [[Quewd Chat]], [[Quewd Docs]], and [[Quewd Tasks]]. When you open a task you can jump right back to the email or pull request that started it without tracking anyone down for background.',
    ],
    'AI tagging': [
      'Most tools make you maintain separate folders and labels everywhere: Gmail labels in one tab, Linear labels in another, and Google Drive folders in a third. Nobody has time to keep them matching.',
      'Quewd shares one set of tags across [[Quewd Mail]], [[Quewd Tasks]], [[Quewd Docs]], and [[Quewd Drive]]. Your [[Quewd Agents]] and [[Quewd Routines]] can tag incoming work by customer, topic, or urgency so one click pulls up everything related.',
    ],
    'Automatic permissions': [
      'You’ve probably run into this: you share a Google Doc link in Slack only to get a ping back saying “Hey, I can’t open it.” The problem is that permissions live outside your channels. What if permissions were granted the moment you shared something just like attaching a file to an email?',
      'Access in Quewd follows [[Quewd Chat]] membership. Share a doc, email, or task in a channel and everyone in it can open it. New teammates get the history on day one and people who leave lose access automatically.',
    ],
    'Workspace events': [
      'We want agents to be able to help when something happens at our company... but how do you know “when something happens”?',
      'If your company is spread across a bunch of software tools, there is no event system. Your agents have to constantly poll every business system to see what’s been updated and many tools don’t even expose MCPs for events!',
      'In Quewd there are events for everything (customer email arriving in [[Quewd Mail]], an @mention in [[Quewd Chat]], or status changes in [[Quewd Tasks]]) on one *unified* event bus so your agents only subscribe to one feed and [[Quewd Routines]] can kick off when things happen.',
    ],
    'Unified search': [
      'You usually remember what a customer asked for rather than whether they said it in an email, a Slack thread, or on last Tuesday’s call.',
      'Quewd indexes [[Quewd Mail]], [[Quewd Chat]], [[Quewd Docs]], [[Quewd Tasks]], [[Quewd Drive]], and [[Quewd Calls]] together in one search index. Both your team and [[Quewd Agents]] search the same workspace and get linked sources back right away.',
    ],
    Email: [
      'There have been a million email clients that each did something well but none that had everything we wanted: superhuman speed, all our accounts in one inbox, auto-organization, and [[Quewd Agents]] with frontier intelligence.',
      'Quewd Mail does all of that. It makes email collaborative inside [[Quewd Chat]], links threads straight to [[Quewd Tasks]], and updates your [[Quewd CRM]] automatically.',
    ],
    Tasks: [
      'Task trackers go stale fast when they live separately from [[Quewd GitHub]] and your customer conversations because updating tickets by hand is too much friction.',
      'We designed [[Quewd Tasks]] so you can create tasks right from [[Quewd Chat]] or [[Quewd Mail]] or let [[Quewd Agents]] spin them up for you. Assign a task to a teammate or hand it to an agent to write the code or draft the deliverable.',
    ],
    Chat: [
      'Moving from Slack to a separate chatbot means re-explaining the whole thread and then pasting the answer back for everyone else. We built [[Quewd Chat]] so your team and [[Quewd Agents]] can work in the same conversation from the start.',
      'You can share threads from [[Quewd Mail]], link [[Quewd Docs]], and turn any message into [[Quewd Tasks]] right inside a channel. Inline threads and Signal/Noise triage keep conversations readable so bringing agents into chat cuts down on noise instead of adding to it.',
    ],
    Docs: [
      'We really liked how Obsidian keeps everything in plain markdown that our agents can easily read and edit, and we liked how Notion handles @mentions and live team collaboration. We just didn’t want to pick one or get locked into a proprietary format and a single vendor’s AI.',
      '[[Quewd Docs]] puts people and [[Quewd Agents]] in the same live markdown editor and routes edits through a nearby server so typing together feels instant. You can @mention [[Quewd Tasks]], [[Quewd Mail]], and [[Quewd Calls]] right in the page, keep writing offline, and export plain markdown whenever you want.',
    ],
    Calls: [
      `A lot of the important context in a company is spoken and until we have robots in the room with us it doesn't make it to our agents. Quewd Calls fix this by injecting everything your team says into team-level memory. Your coding agents know about what was said at standup. Your marketing agents know about the idea kicked around on a call. All of this "just works" without sharing calls and worrying about permissions.`,
    ],
    CRM: [
      'The problem we had with standalone CRM was that the important conversations about a deal always happened outside it in Slack.',
      'We could open the record in HubSpot or Salesforce and still have to message the person working on it to find out what was actually going on.',
      'At first we blamed ourselves for not keeping everything updated. Then we realized the problem was the tool itself.',
      'Quewd CRM connects customer records directly to [[Quewd Mail]] and [[Quewd Chat]]. It’s so easy to @mention a record that you actually will. Those conversations stay linked to the customer and [[Quewd Agents]] keep the records up to date so you don’t have to.',
    ],
    Agents: [
      'It gets old re-explaining your company every time you open a new chat window and you don’t want to switch work tools every time a better model comes out.',
      '[[Quewd Agents]] share one team memory built from your [[Quewd Mail]], [[Quewd Chat]], [[Quewd Docs]], [[Quewd Tasks]], and [[Quewd Calls]]. You can switch models right inside Quewd or connect Claude Code, Codex, and Cursor over MCP while keeping your memory portable in plain markdown.',
    ],
    Calendar: [
      'Coordinating across work, personal, and teammate calendars on Google and Microsoft usually turns a simple meeting into five back-and-forth messages.',
      '[[Quewd Calendar]] puts all your accounts into one fast view right beside [[Quewd Chat]]. You can ask [[Quewd Agents]] in a channel to find an open slot and send the invite while everyone still chooses what teammates can see.',
    ],
    Drive: [
      'Half the time the file you’re looking for is already somewhere in your company, you just can’t remember if it came in an email, a Slack upload, or a Google Drive folder.',
      '[[Quewd Drive]] gathers attachments from [[Quewd Mail]] and [[Quewd Chat]] alongside your [[Quewd Docs]] and [[Quewd Spreadsheets]] in one searchable place. You can organize things into folders whenever you want without relying on manual filing to find anything later.',
    ],
    GitHub: [
      'A GitHub diff shows you *what* changed in the code, not *why* you made the change. That part usually lives in a customer email or a chat thread, and meanwhile the PR merged yesterday while the ticket still says “In progress.”',
      'Quewd brings [[Quewd GitHub]] pull requests right next to [[Quewd Chat]], [[Quewd Mail]], and [[Quewd Tasks]]. You can read diffs in split screen, merge straight from the channel, and let PR updates move your task statuses automatically.',
    ],
    Spreadsheets: [
      'Getting help from AI on a spreadsheet usually means exporting a CSV, uploading it to a chat window, and copying cells back in by hand.',
      'With [[Quewd Spreadsheets]] your team and [[Quewd Agents]] edit the exact same sheet together. Pull live context from [[Quewd Mail]], [[Quewd Docs]], and [[Quewd CRM]] alongside normal formulas, charts, and Excel or CSV imports.',
    ],
    Databases: [
      'We liked how easy Notion makes it to put information in a table. We also wanted the structure of a real database without building an internal app just to track applicants, vendors, or projects.',
      'Quewd Databases are good when you want to track and sort things by their properties. Use typed fields, formulas, and related tables. Link each record straight to [[Quewd Docs]], [[Quewd Tasks]], and [[Quewd Mail]].',
    ],
    Forms: [
      'Collecting answers with a form is easy enough. The annoying part is wiring up scripts to push responses into a tracker, check qualification rules, and send out a scheduling link afterward.',
      '[[Quewd Forms]] sends every submission straight into [[Quewd Databases]], filters leads with your rules, and hands qualified guests directly to [[Quewd Booking Links]]. You can also ask [[Quewd Agents]] to create and update the form for you.',
    ],
    Canvas: [
      'Whiteboards are great when you’re first sketching out a plan until the diagram goes stale a week later because nobody updates it alongside the real project.',
      '[[Quewd Canvas]] lets you drop live @mentions of [[Quewd Tasks]], [[Quewd Docs]], [[Quewd Mail]], and [[Quewd Calls]] straight onto the board. Task cards keep showing their current status and open the real work in one click.',
    ],
    Snippets: [
      'We kept copying and pasting the same support replies, onboarding checklists, and agent prompts across the team and old versions kept floating around for months.',
      '[[Quewd Snippets]] are shared markdown blocks stored in [[Quewd Drive]]. Type ; inside [[Quewd Docs]], [[Quewd Chat]], [[Quewd Tasks]], or an agent prompt to drop one in. Whenever you update the snippet once, everyone automatically gets the latest version.',
    ],
    'Booking links': [
      'Using a standalone scheduler like Calendly means another subscription to pay for and booking notes that sit disconnected from the rest of your customer history.',
      '[[Quewd Booking Links]] lives right beside [[Quewd Calendar]], [[Quewd Mail]], and [[Quewd CRM]]. You can book solo, collective, or round-robin meetings, put [[Quewd Forms]] in front to qualify requests, and see every guest’s answers on their company record.',
    ],
    Routines: [
      'Hooking Zapier up across five different SaaS tools usually ends up as a pile of fragile automations, polling delays, and broken fields whenever something changes.',
      '[[Quewd Routines]] runs [[Quewd Agents]] directly on Quewd’s event system. You can kick off work whenever [[Quewd Mail]] arrives, [[Quewd Tasks]] change status, or [[Quewd Calls]] wrap up, or run any routine on a plain-English schedule.',
    ],
    Skills: [
      'Getting consistent results from an agent gets frustrating when everyone on the team is pasting their own slightly different prompt into every new chat.',
      '[[Quewd Skills]] are reusable markdown guides stored right in [[Quewd Drive]]. Write your code-review checklist or release-notes format once, refine it in one place, and either attach it with / or let [[Quewd Agents]] pick it up on their own.',
    ],
  };
