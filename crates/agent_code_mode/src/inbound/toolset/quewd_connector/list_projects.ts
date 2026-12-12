// list_projects: the projects you can see, newest activity first.
type Input = { brandId?: string; includeArchived?: boolean };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const projects = [];
  for await (const item of macro.workspace.list({ includeTypes: ['project'], maxItems: 200 })) {
    if (item.type !== 'project') continue;
    projects.push({ id: item.id, name: item.name, url: item.entity.webUrl() });
  }
  return {
    data: {
      projects,
      ...(input.brandId ? { note: 'Projects are not filed by brand in Quewd V2; every project you can see is listed.' } : {}),
    },
  };
}
