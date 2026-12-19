/** Names of the skills iQ can use, for the Assist prompt. Empty when unavailable. */
export async function loadSkillNames(): Promise<string[]> {
  try {
    const [{ queryClient }, { systemSkillsQueryOptions }] = await Promise.all([
      import('@queries/client'),
      import('@queries/storage/system-skills'),
    ]);
    const skills = await queryClient.fetchQuery(systemSkillsQueryOptions());
    return skills.map((skill) => skill.name);
  } catch {
    return [];
  }
}
