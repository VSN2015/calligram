export const MASK_CHAR = '*';

const PLACEHOLDER = /^(?:your[-_]?|example|sample|dummy|fake|changeme|placeholder|redacted|x{3,})/i;
const hasLetterAndDigit = (v) => /[A-Za-z]/.test(v) && /\d/.test(v);

function valueLooksSecret(v) {
  return hasLetterAndDigit(v) && !PLACEHOLDER.test(v)
    && !/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$/.test(v)
    && !/^[/.~]/.test(v) && !/^[A-Za-z]:[\\/]/.test(v);
}

// A pattern with `group: true` masks capture group 1 (always the last thing in the match); else the whole match.
const PATTERNS = [
  { re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { re: /\bsk-[A-Za-z0-9_-]{32,}/g, accept: (v) => /\d/.test(v) },
  { re: /\bgh[pousr]_[A-Za-z0-9]{36,}/g },
  { re: /\bgithub_pat_[A-Za-z0-9_]{22,}/g },
  { re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { re: /\bxapp-\d-[A-Za-z0-9-]{10,}/g },
  { re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g },
  { re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g },
  { re: /\bhf_[A-Za-z0-9]{30,}/g },
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  { re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----(?:[\s\S]*?-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|\s*(?:[A-Za-z0-9+/=]{40,}\s*)+)/g },
  { re: /\bBearer\s+([A-Za-z0-9._~+/-]{20,}=*)/g, group: true, accept: hasLetterAndDigit },
  { re: /(?<=:\/\/[^\s/:@]{1,64}:)([^\s/@]{4,})(?=@)/g, group: true, accept: (v) => !PLACEHOLDER.test(v) && /[^*]/.test(v) },
  {
    re: /(?<![A-Za-z0-9_.-])[A-Za-z0-9_.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?key|private[_-]?key|encryption[_-]?key|signing[_-]?key|master[_-]?key|auth[_-]?key|client[_-]?secret)["']?[ \t]*[:=][ \t]*["'`]?(?![=$])(?=([A-Za-z0-9_\-+/=.~!@#%^*$]{8,4096}))\1(?=[\s"'`,;)\]}&]|$)/gi,
    group: true,
    accept: valueLooksSecret,
  },
];

const stars = (s) => s.replace(/[^\r\n]/g, MASK_CHAR);

export function maskSecrets(text) {
  let count = 0;
  for (const { re, group, accept } of PATTERNS) {
    text = text.replace(re, (...a) => {
      const m = a[0];
      const g = group ? a[1] : m;
      if (accept && !accept(g)) return m;
      count++;
      return m.slice(0, m.length - g.length) + stars(g);
    });
  }
  return { text, count };
}
