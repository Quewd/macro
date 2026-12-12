// list_brands: the brands (clients) on this account, as V2 CRM companies.
type Input = { includeArchived?: boolean };

const BRAND_PAGE = 100;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const companies = await collect(macro.crm.searchCompanies('', { maxItems: BRAND_PAGE }));
  const read = await mapLimit(companies, async (company) => {
    const [name, hidden] = await Promise.all([company.name(), company.hidden()]);
    return { id: company.id, name, archived: Boolean(hidden) };
  });
  const brands = read.filter((brand) => input.includeArchived || !brand.archived);
  return { data: { brands, ...truncation(companies.length, BRAND_PAGE, 'brands') } };
}
