import type { ComponentType } from "react";
import { Button } from "@/components/ui/button";

type FulfillmentPage = { default: ComponentType };

const importFailure = /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/i;

function ReloadPage() {
  return (
    <div role="alert" className="space-y-3 p-6">
      <h2 className="text-xl font-semibold">This Fulfillment page couldn’t load</h2>
      <p className="text-muted-foreground">Check your connection and reload this page to try again.</p>
      <Button onClick={() => window.location.reload()}>Reload page</Button>
    </div>
  );
}

// An open tab can reference a retired Vite file after deployment. React.lazy
// remembers rejected imports, so resetting the render alone cannot recover.
export async function loadFulfillmentPage(
  load: () => Promise<FulfillmentPage>,
  location: Pick<Location, "pathname" | "reload"> = window.location,
) {
  const path = location.pathname;
  const key = `fulfillment:reloaded:${path}`;
  let page: FulfillmentPage;
  try {
    page = await load();
  } catch (error) {
    if (!(error instanceof TypeError) || !importFailure.test(error.message)) throw error;

    // Do not interrupt someone who has navigated away or loop on a persistent failure.
    if (location.pathname === path && navigator.onLine) {
      try {
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, "1");
          location.reload();
        }
      } catch {
        // Without a durable guard, only offer manual recovery.
      }
    }
    return { default: ReloadPage };
  }

  try {
    sessionStorage.removeItem(key);
  } catch {
    // A working page does not require storage.
  }
  return page;
}
