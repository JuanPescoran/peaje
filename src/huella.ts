import { createHash } from 'node:crypto';

/** De lo secreto solo se guarda y se compara esto. */
export const huellaDe = (secreto: string): Buffer => createHash('sha256').update(secreto).digest();
