import { prisma } from '../../db.js';

/**
 * Lightweight preference system (spec §16). Preferences inform the AI's
 * default assumptions; they NEVER override explicit instructions in the
 * current request (enforced by prompt contract + deterministic budget logic).
 */

export interface Preferences {
  preferredBrands: string[];
  defaultBudget: number | null;
  currency: string;
  categories: string[];
  notes: string | null;
}

const DEFAULT_ID = 'default';

function fromRow(row: {
  preferredBrands: string | null;
  defaultBudget: number | null;
  currency: string;
  categories: string | null;
  notes: string | null;
}): Preferences {
  const parse = (raw: string | null): string[] => {
    if (!raw) return [];
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  };
  return {
    preferredBrands: parse(row.preferredBrands),
    defaultBudget: row.defaultBudget,
    currency: row.currency,
    categories: parse(row.categories),
    notes: row.notes,
  };
}

export async function getPreferences(): Promise<Preferences> {
  const row = await prisma.preference.findUnique({ where: { id: DEFAULT_ID } });
  if (row) return fromRow(row);
  const created = await prisma.preference.create({ data: { id: DEFAULT_ID } });
  return fromRow(created);
}

export async function updatePreferences(input: Partial<Preferences>): Promise<Preferences> {
  await getPreferences(); // ensure row exists
  const row = await prisma.preference.update({
    where: { id: DEFAULT_ID },
    data: {
      ...(input.preferredBrands !== undefined ? { preferredBrands: JSON.stringify(input.preferredBrands) } : {}),
      ...(input.defaultBudget !== undefined ? { defaultBudget: input.defaultBudget } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.categories !== undefined ? { categories: JSON.stringify(input.categories) } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    },
  });
  return fromRow(row);
}

/** Context handed to intent extraction — background only, request wins. */
export function toPreferencesContext(prefs: Preferences) {
  return {
    preferredBrands: prefs.preferredBrands,
    defaultBudget:
      prefs.defaultBudget != null ? { amount: prefs.defaultBudget, currency: prefs.currency } : null,
    categories: prefs.categories,
  };
}
