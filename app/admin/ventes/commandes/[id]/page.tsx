import { renderSales } from "../../consultation";

export const dynamic = "force-dynamic";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  return renderSales("commandes", undefined, params);
}
