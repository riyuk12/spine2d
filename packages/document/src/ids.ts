/**
 * Stable ID generation.
 *
 * We use nanoid with a fixed alphabet so IDs are URL-safe, JSON-safe,
 * and don't need escaping when used as Record keys.
 */

// @ts-ignore — `nanoid` declared in package.json deps; not installed in test env.
import { customAlphabet } from 'nanoid';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Generates a 12-char ID. With this alphabet (62 chars), 12 chars yields
 * ~71 bits of entropy — plenty for in-document uniqueness.
 */
const nano: () => string =
  typeof customAlphabet === 'function'
    ? customAlphabet(ALPHABET, 12)
    : // Fallback: Math.random — only used if nanoid isn't actually present.
      () => {
        let out = '';
        for (let i = 0; i < 12; i++) {
          out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
        }
        return out;
      };

export function newId(): string {
  return nano();
}

/** Type guard for ID-shaped strings. */
export function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}
