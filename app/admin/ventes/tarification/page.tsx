import { renderSales } from "../consultation";

export const dynamic = "force-dynamic";

export default async function PricingPage() {
  return renderSales("tarification");
}
