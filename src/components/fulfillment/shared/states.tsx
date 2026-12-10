import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/** The same loading, error and empty cards the Buyer Question Map and the Work panel use. */

export function LoadingCard({ label }: { label: string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-2 pt-6 text-sm text-muted-foreground" aria-busy="true">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {label}
      </CardContent>
    </Card>
  );
}

export function ErrorCard({ title, onRetry, retrying }: { title: string; onRetry: () => void; retrying?: boolean }) {
  return (
    <Card>
      <CardContent className="space-y-3 pt-6 text-sm" role="alert">
        <p className="flex items-center gap-2 font-medium">
          <AlertTriangle className="h-4 w-4 text-destructive" aria-hidden="true" />
          {title}
        </p>
        <p className="text-muted-foreground">Nothing is shown because the data did not load. Try again.</p>
        <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
          Try again
        </Button>
      </CardContent>
    </Card>
  );
}

export function EmptyCard({ children }: { children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="pt-6 text-sm text-muted-foreground">{children}</CardContent>
    </Card>
  );
}
