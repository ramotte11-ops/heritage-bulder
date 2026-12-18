import { scheduledCommerceReconcile } from "../../lib/commerce/stripe/runtime";

type ReconcileContext = { deploy: { context: string; published: boolean } };

export const config = { schedule: "*/5 * * * *" };

export default async function handler(_request: Request, context: ReconcileContext): Promise<Response> {
  if (context.deploy?.context !== "production" || !context.deploy.published) {
    return new Response(null, { status: 204 });
  }
  // 10-C : qualification exclusivement en mode test.
  if (process.env.HERITAGE_COMMERCE_ENVIRONMENT !== "test") {
    return new Response(null, { status: 204 });
  }

  try {
    const result = await scheduledCommerceReconcile();
    return new Response(null, { status: result.status === "recovery_locked" ? 503 : 204 });
  } catch {
    console.error("commerce_reconcile_failed");
    return new Response(null, { status: 500 });
  }
}
