import { createFileRoute } from "@tanstack/react-router";

import { PersonProfileView } from "~/components/people/person-profile";

export const Route = createFileRoute("/_dashboard/project/$projectSlug/people/visitors/$visitorId")(
  {
    component: VisitorProfilePage,
  },
);

function VisitorProfilePage() {
  const { projectSlug, visitorId } = Route.useParams();

  return (
    <PersonProfileView
      key={visitorId}
      slug={projectSlug}
      subject={{ kind: "visitor", visitorId }}
    />
  );
}
