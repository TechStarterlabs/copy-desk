// Brand knowledge: what the team already knows about a brand, carried over from past work (e.g. "Brand Knowledge
// Files" exported from the writers' ChatGPT or Claude chats).
//   brands.knowledge          the condensed version (markdown). The chat AI reads it before every reply.
//   brand_knowledge_sources   the full files it was condensed from, kept for reference (never sent to the AI whole).
// Anyone who can see the brand can read both; only admins change them.
import { requireAdmin } from '@/server/auth/roles.js';
import { prisma } from '@/server/db/prisma.js';
import { HttpError } from '@/server/http/errors.js';
import { getBrand } from '@/server/services/brands.js';
import { parseId } from '@/server/utils/ids.js';

/** Upper limit of the condensed knowledge: about 5,000 tokens, a few paise per chat reply. */
export const KNOWLEDGE_MAX_CHARS = 20000;

const sourceSummary = { id: true, title: true, author: true, sourceUrl: true, createdAt: true };

/** The condensed knowledge and the list of source files (without their text). */
export async function getKnowledge(user, brandId) {
  const brand = await getBrand(user, brandId);
  const [b, sources, sizes] = await Promise.all([
    prisma.brand.findUnique({ where: { id: brand.id }, select: { knowledge: true, knowledgeUpdatedAt: true } }),
    prisma.brandKnowledgeSource.findMany({ where: { brandId: brand.id }, select: sourceSummary, orderBy: { id: 'asc' } }),
    // Sizes in the database, so the files themselves aren't loaded just to count them.
    prisma.$queryRaw`SELECT id, length(content)::int AS chars FROM brand_knowledge_sources WHERE brand_id = ${brand.id}`,
  ]);
  const chars = new Map(sizes.map((r) => [r.id, r.chars]));
  return {
    knowledge: b.knowledge,
    updatedAt: b.knowledgeUpdatedAt,
    maxChars: KNOWLEDGE_MAX_CHARS,
    sources: sources.map((s) => ({ ...s, chars: chars.get(s.id) || 0 })),
  };
}

/** One source file in full, for reading. */
export async function getKnowledgeSource(user, brandId, sourceId) {
  const brand = await getBrand(user, brandId);
  const id = parseId(sourceId, 'File not found.');
  const s = await prisma.brandKnowledgeSource.findFirst({ where: { id, brandId: brand.id }, select: { ...sourceSummary, content: true } });
  if (!s) throw new HttpError(404, 'File not found.');
  return { source: s };
}

/** Replace the condensed knowledge (admins edit it on the brand page). */
export async function updateKnowledge(user, brandId, text) {
  requireAdmin(user);
  const brand = await getBrand(user, brandId);
  const knowledge = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (knowledge.length > KNOWLEDGE_MAX_CHARS) {
    throw new HttpError(400, `Keep the brand knowledge under ${KNOWLEDGE_MAX_CHARS.toLocaleString('en-IN')} characters (it is ${knowledge.length.toLocaleString('en-IN')}).`, { field: 'knowledge' });
  }
  await prisma.brand.update({ where: { id: brand.id }, data: { knowledge, knowledgeUpdatedAt: new Date(), updatedById: user.id } });
  return getKnowledge(user, brand.id);
}

/** Delete one source file. The condensed knowledge stays as it is. */
export async function removeKnowledgeSource(user, brandId, sourceId) {
  requireAdmin(user);
  const brand = await getBrand(user, brandId);
  const id = parseId(sourceId, 'File not found.');
  const { count } = await prisma.brandKnowledgeSource.deleteMany({ where: { id, brandId: brand.id } });
  if (!count) throw new HttpError(404, 'File not found.');
  return getKnowledge(user, brand.id);
}

/** What the chat AI is given (no access check: the caller has already loaded the brand for this user). */
export async function knowledgeContext(brandId) {
  const b = await prisma.brand.findUnique({ where: { id: brandId }, select: { knowledge: true } });
  return b?.knowledge || '';
}
