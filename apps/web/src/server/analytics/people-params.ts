import { z } from "zod";

export const peopleViews = ["identified", "anonymous"] as const;
export type PeopleView = (typeof peopleViews)[number];

export const peopleSorts = ["last_seen", "first_seen", "events"] as const;
export type PeopleSort = (typeof peopleSorts)[number];

export const DEFAULT_PEOPLE_SORT: PeopleSort = "last_seen";
export const PEOPLE_PAGE_SIZE = 50;
export const PEOPLE_SEARCH_MAX_LENGTH = 200;

export const slugSchema = z.string().min(1).max(128);
export const distinctIdSchema = z.string().trim().min(1).max(200);
export const visitorIdSchema = z.string().trim().min(1).max(128);
export const searchTermSchema = z.string().max(PEOPLE_SEARCH_MAX_LENGTH);
export const cursorSchema = z.string().min(1).max(1024);

export const peopleListInputSchema = z.object({
  slug: slugSchema,
  view: z.enum(peopleViews),
  sort: z.enum(peopleSorts),
  search: searchTermSchema.optional(),
  cursor: cursorSchema.optional(),
});

export type PeopleListInput = z.infer<typeof peopleListInputSchema>;

export const subjectSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("person"), distinctId: distinctIdSchema }),
  z.object({ kind: z.literal("visitor"), visitorId: visitorIdSchema }),
]);

export type ProfileSubject = z.infer<typeof subjectSchema>;

export const normalizeSearch = (value: string | undefined): string | null => {
  const trimmed = value?.trim().toLowerCase() ?? "";
  return trimmed.length > 0 ? trimmed : null;
};
