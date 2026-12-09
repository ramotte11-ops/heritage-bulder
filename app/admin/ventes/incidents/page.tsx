import { renderSales } from "../consultation";
import type { SearchParameters } from "../query";

export const dynamic = "force-dynamic";

export default async function SalesPage({ searchParams }: { searchParams: Promise<SearchParameters> }) {
  return renderSales("incidents", searchParams);
}
