import { Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { surfaceClasses } from "@/lib/surface-classes";

const identifySnippet = `postlotl.identify("user_123", {
  name: "Ada Lovelace",
  email: "ada@example.com",
});`;

type PeopleEmptyStateProps = {
  slug: string;
  hasEvents: boolean;
};

export function PeopleEmptyState({ slug, hasEvents }: PeopleEmptyStateProps) {
  return (
    <Card className={surfaceClasses(2, 1)}>
      <CardHeader>
        <CardTitle>No identified people yet</CardTitle>
        <CardDescription>
          {hasEvents
            ? "Visitors are being tracked, but none has been identified. Call identify() after a user signs in to link the visitor to them."
            : "Add the tracking script to your site, then call identify() after a user signs in to link the visitor to them."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <pre className="bg-hover text-caption overflow-x-auto rounded-md px-3 py-2.5 font-mono">
          <code>{identifySnippet}</code>
        </pre>
        <p className="text-caption text-muted-foreground">
          Events sent before identify() are attributed to the person too, and the traits you pass
          show up on their profile. A name or email trait is used as the display name.
        </p>
        <div>
          <Button asChild variant="secondary" size="compact">
            <Link
              to="/project/$projectSlug/settings"
              params={{ projectSlug: slug }}
              search={{ tab: "tracking" }}
            >
              Tracking setup
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
