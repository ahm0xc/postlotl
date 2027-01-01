import { createFileRoute } from "@tanstack/react-router";

import { PersonProfileView } from "~/components/people/person-profile";

export const Route = createFileRoute("/_dashboard/project/$projectSlug/people/$distinctId")({
  component: PersonProfilePage,
});

function PersonProfilePage() {
  const { projectSlug, distinctId } = Route.useParams();

  return (
    <PersonProfileView
      key={distinctId}
      slug={projectSlug}
      subject={{ kind: "person", distinctId }}
    />
  );
}
