// list_brands: the brands (clients) on this account, as V2 CRM companies.
type Input = { includeArchived?: boolean };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const brands = [];
  for await (const company of macro.crm.searchCompanies('', { maxItems: 100 })) {
    const hidden = Boolean(await company.hidden());
    if (hidden && !input.includeArchived) continue;
    brands.push({ id: company.id, name: await company.name(), archived: hidden });
  }
  return { data: { brands } };
}
