// draft_email: an email draft for you to review and send yourself. Never sends.
type Input = { to: string[]; cc: string[]; subject: string; body: string };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const draft = await macro.email.createDraft({
    to: input.to.map((email) => ({ email })),
    cc: input.cc.map((email) => ({ email })),
    subject: input.subject,
    bodyText: input.body,
  });
  return { data: { id: draft.id, subject: input.subject, sent: false } };
}
