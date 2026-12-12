// list_projects: the projects you can see, newest activity first.
type Input = { brandId?: string; includeArchived?: boolean };

const PROJECT_PAGE = 200;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const items = await collect(macro.workspace.list({ includeTypes: ['project'], maxItems: PROJECT_PAGE }));
  const projects = items.flatMap((item) =>
    item.type === 'project' ? [{ id: item.id, name: item.name, url: item.entity.webUrl() }] : [],
  );
  const page = truncation(items.length, PROJECT_PAGE, 'projects');
  const notes = [
    page.truncated ? page.note : null,
    input.brandId ? 'Projects are not filed by brand in Quewd V2; every project you can see is listed.' : null,
  ].filter(Boolean);
  return { data: { projects, truncated: page.truncated, ...(notes.length ? { note: notes.join(' ') } : {}) } };
}
