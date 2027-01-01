export type PersonIdentity = { name: string | null; email: string | null };

const text = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 200) : null;
};

const nameFrom = (traits: Record<string, unknown>): string | null => {
  const direct = text(traits.name) ?? text(traits.full_name) ?? text(traits.fullName);

  if (direct) {
    return direct;
  }

  const parts = [
    text(traits.first_name) ?? text(traits.firstName),
    text(traits.last_name) ?? text(traits.lastName),
  ].filter((part): part is string => part !== null);

  return parts.length > 0 ? parts.join(" ") : null;
};

export const identityFromTraits = (
  traits: Record<string, unknown> | null | undefined,
): PersonIdentity => {
  if (!traits) {
    return { name: null, email: null };
  }

  const email = text(traits.email);

  return { name: nameFrom(traits), email: email?.includes("@") ? email : null };
};

export const shortVisitorId = (visitorId: string): string =>
  visitorId.length > 12 ? `${visitorId.slice(0, 8)}…${visitorId.slice(-4)}` : visitorId;
